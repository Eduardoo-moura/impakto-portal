#!/usr/bin/env node
/**
 * Migra o banco para um projeto Supabase novo - feito para trocar de regiao
 * (Oregon -> Sao Paulo), ja que o Supabase nao muda a regiao de um projeto.
 *
 * Sem pg_dump nem Docker na maquina, o caminho e:
 *   1. esquema: aplica supabase/APLICAR-TUDO.sql no projeto novo;
 *   2. dados: copia auth.users e auth.identities (a senha vai junto, e hash) e
 *      TODAS as tabelas de public, mantendo IDs e a posicao das sequencias;
 *   3. confere, antes de gravar: contagem de linhas e esquema inteiro (colunas,
 *      constraints, indices, policies, funcoes, gatilhos, grants, realtime,
 *      buckets) origem x destino;
 *   4. Storage: copia os arquivos, so depois do commit;
 *   5. compara as configuracoes publicas do Auth, que nao moram no banco.
 *
 * Uso (da raiz do repo):
 *   node scripts/migrar-projeto-supabase.mjs            ENSAIO: transacao no destino + rollback
 *   node scripts/migrar-projeto-supabase.mjs --commit   grava no destino e copia o Storage
 *
 * .env.local:
 *   origem  SUPABASE_DB_URL  NEXT_PUBLIC_SUPABASE_URL  NEXT_PUBLIC_SUPABASE_ANON_KEY  SUPABASE_SERVICE_ROLE_KEY
 *   destino NOVO_SUPABASE_DB_URL  NOVO_NEXT_PUBLIC_SUPABASE_URL  NOVO_NEXT_PUBLIC_SUPABASE_ANON_KEY
 *           NOVO_SUPABASE_SERVICE_ROLE_KEY
 *
 * A origem so e LIDA. Sessoes nao migram: todo mundo faz login de novo.
 */
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";

const COMMIT = process.argv.includes("--commit");
/** Grava mesmo com diferenca de esquema. So depois de ler a diferenca. */
const ACEITAR_DIFERENCAS = process.argv.includes("--aceitar-diferencas");
const LOTE = 200;

function lerEnv() {
  const arquivo = existsSync(".env.local") ? ".env.local" : ".env";
  return Object.fromEntries(
    readFileSync(arquivo, "utf8")
      .split(/\r?\n/)
      .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
      .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
  );
}

const env = lerEnv();
const faltando = [];
const exigir = (k) => env[k] || (faltando.push(k), "");
const origem = {
  db: exigir("SUPABASE_DB_URL"),
  url: exigir("NEXT_PUBLIC_SUPABASE_URL"),
  anon: exigir("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  service: exigir("SUPABASE_SERVICE_ROLE_KEY"),
};
const destino = {
  db: exigir("NOVO_SUPABASE_DB_URL"),
  url: exigir("NOVO_NEXT_PUBLIC_SUPABASE_URL"),
  anon: exigir("NOVO_NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  service: exigir("NOVO_SUPABASE_SERVICE_ROLE_KEY"),
};
if (faltando.length) {
  console.error(`Faltam no .env.local: ${faltando.join(", ")}`);
  process.exit(1);
}
if (new URL(origem.url).host === new URL(destino.url).host) {
  console.error("Origem e destino apontam para o MESMO projeto. Nada foi feito.");
  process.exit(1);
}

const q = (nome) => `"${nome.replace(/"/g, '""')}"`;
const conectar = (url) => new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

// ---------------------------------------------------------------------------
// Esquema: o que precisa sair igual dos dois lados
// ---------------------------------------------------------------------------
const CONSULTAS_ESQUEMA = {
  colunas:
    "select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public'",
  constraints:
    "select conrelid::regclass::text tabela, conname, pg_get_constraintdef(oid) def from pg_constraint where connamespace = 'public'::regnamespace",
  indices: "select tablename, indexname, indexdef from pg_indexes where schemaname = 'public'",
  policies:
    "select schemaname, tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname in ('public', 'storage')",
  funcoes:
    "select p.proname, pg_get_function_identity_arguments(p.oid) args, p.prosecdef, md5(pg_get_functiondef(p.oid)) hash from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'",
  gatilhos:
    "select event_object_schema esquema, event_object_table tabela, trigger_name, action_timing, event_manipulation from information_schema.triggers where event_object_schema in ('public', 'auth')",
  grants:
    "select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated')",
  grants_coluna:
    "select table_name, column_name, grantee, privilege_type from information_schema.column_privileges where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE')",
  realtime: "select tablename from pg_publication_tables where pubname = 'supabase_realtime'",
  buckets: "select id, public, file_size_limit, allowed_mime_types::text from storage.buckets",
  extensoes: "select extname from pg_extension",
};
/** Diferenca aqui avisa mas nao bloqueia: projeto novo pode vir com extensao a mais. */
const SO_AVISO = new Set(["extensoes"]);

async function fotografar(cliente) {
  const foto = {};
  for (const [nome, sql] of Object.entries(CONSULTAS_ESQUEMA)) {
    foto[nome] = new Set((await cliente.query(sql)).rows.map((r) => JSON.stringify(r)));
  }
  return foto;
}

function comparar(a, b) {
  const diferencas = [];
  for (const secao of Object.keys(a)) {
    for (const item of a[secao]) if (!b[secao].has(item)) diferencas.push({ secao, lado: "so na ORIGEM", item });
    for (const item of b[secao]) if (!a[secao].has(item)) diferencas.push({ secao, lado: "so no DESTINO", item });
  }
  return diferencas;
}

// ---------------------------------------------------------------------------
// Dados
// ---------------------------------------------------------------------------
/** Colunas gravaveis (gerada nao entra) com o tipo, para ir e voltar como texto. */
async function colunas(cliente, tabela) {
  const { rows } = await cliente.query(
    `select a.attname nome, format_type(a.atttypid, a.atttypmod) tipo, a.attidentity identidade
       from pg_attribute a
      where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
      order by a.attnum`,
    [tabela],
  );
  return rows;
}

/**
 * Copia uma tabela. Tudo sai como texto e volta com cast para o tipo do
 * destino: jsonb com array no topo, arrays e timestamps nao dependem da
 * conversao automatica do driver.
 */
async function copiarTabela(src, dst, tabela) {
  const doDestino = new Map((await colunas(dst, tabela)).map((c) => [c.nome, c]));
  const cols = (await colunas(src, tabela)).filter((c) => doDestino.has(c.nome));
  if (cols.length === 0) return 0;

  const { rows } = await src.query(
    `select ${cols.map((c) => `${q(c.nome)}::text as ${q(c.nome)}`).join(", ")} from ${tabela}`,
  );
  if (rows.length === 0) return 0;

  const overriding = cols.some((c) => doDestino.get(c.nome).identidade === "a")
    ? "overriding system value"
    : "";

  for (let i = 0; i < rows.length; i += LOTE) {
    const fatia = rows.slice(i, i + LOTE);
    let n = 0;
    const valores = fatia
      .map(() => `(${cols.map((c) => `$${++n}::${doDestino.get(c.nome).tipo}`).join(", ")})`)
      .join(", ");
    await dst.query(
      `insert into ${tabela} (${cols.map((c) => q(c.nome)).join(", ")}) ${overriding} values ${valores}`,
      fatia.flatMap((r) => cols.map((c) => r[c.nome])),
    );
  }
  return rows.length;
}

/** Ordem de insercao que respeita as chaves estrangeiras entre tabelas de public. */
async function ordemPorDependencia(cliente, tabelas) {
  const conjunto = new Set(tabelas);
  // Nomes sempre com o esquema: `regclass::text` omite o `public.` quando ele
  // esta no search_path, e ai nada casava com a lista - a copia saia em ordem
  // alfabetica e api_chave entrava antes de departments.
  const { rows } = await cliente.query(
    `select fn.nspname || '.' || fc.relname filho, pn.nspname || '.' || pc.relname pai
       from pg_constraint k
       join pg_class fc on fc.oid = k.conrelid
       join pg_namespace fn on fn.oid = fc.relnamespace
       join pg_class pc on pc.oid = k.confrelid
       join pg_namespace pn on pn.oid = pc.relnamespace
      where k.contype = 'f' and fn.nspname = 'public'`,
  );
  const pais = new Map(tabelas.map((t) => [t, new Set()]));
  for (const { filho, pai } of rows) {
    if (conjunto.has(filho) && conjunto.has(pai) && filho !== pai) pais.get(filho).add(pai);
  }
  const ordem = [];
  while (pais.size) {
    const prontas = [...pais].filter(([, p]) => [...p].every((x) => ordem.includes(x))).map(([t]) => t);
    if (prontas.length === 0) throw new Error(`dependencia circular entre: ${[...pais.keys()].join(", ")}`);
    for (const t of prontas.sort()) {
      ordem.push(t);
      pais.delete(t);
    }
  }
  return ordem;
}

const contar = async (cliente, tabela) =>
  (await cliente.query(`select count(*)::int n from ${tabela}`)).rows[0].n;

// ---------------------------------------------------------------------------
async function principal() {
  const src = conectar(origem.db);
  const dst = conectar(destino.db);
  await Promise.all([src.connect(), dst.connect()]);
  await src.query("set default_transaction_read_only = on");

  console.log(`\n=== MIGRACAO DE PROJETO SUPABASE - ${COMMIT ? "COMMIT (grava no destino)" : "ENSAIO (rollback no fim)"} ===`);
  console.log(`origem : ${new URL(origem.url).host}`);
  console.log(`destino: ${new URL(destino.url).host}\n`);

  const usuariosNoDestino = await contar(dst, "auth.users");
  if (usuariosNoDestino > 0) {
    throw new Error(
      `o destino ja tem ${usuariosNoDestino} usuario(s) no Auth. O projeto novo precisa estar vazio.`,
    );
  }

  const tabelas = (await src.query("select tablename from pg_tables where schemaname = 'public'")).rows.map(
    (r) => `public.${r.tablename}`,
  );

  let gravado = false;
  try {
    await dst.query("begin");
    await dst.query("set local statement_timeout = '180s'");

    // 1. esquema
    process.stdout.write("1. esquema (APLICAR-TUDO.sql)... ");
    await dst.query(readFileSync("supabase/APLICAR-TUDO.sql", "utf8"));
    console.log("ok");

    // 2. auth: o gatilho on_auth_user_created cria perfis-padrao aqui; eles
    //    saem no truncate abaixo e voltam copiados da origem
    process.stdout.write("2. auth.users e auth.identities... ");
    const usuarios = await copiarTabela(src, dst, "auth.users");
    const identidades = await copiarTabela(src, dst, "auth.identities");
    console.log(`${usuarios} usuario(s), ${identidades} identidade(s)`);

    // 3. public: esvazia o que as migrations semearam (setores, tipos de
    //    veiculo) e o que o gatilho criou, e copia tudo com os mesmos IDs.
    //    Gatilhos de usuario desligados: sugestao_antes_gravar reescreveria o
    //    autor com auth.uid() nulo, e o vinculo de foto mexeria no historico.
    const ordem = await ordemPorDependencia(dst, tabelas);
    await dst.query(`truncate ${ordem.join(", ")} restart identity cascade`);
    for (const t of ordem) await dst.query(`alter table ${t} disable trigger user`);

    console.log("3. tabelas de public:");
    for (const t of ordem) {
      const n = await copiarTabela(src, dst, t);
      if (n > 0) console.log(`   ${t.padEnd(42)} ${n}`);
    }
    for (const t of ordem) await dst.query(`alter table ${t} enable trigger user`);

    // sequencias na mesma posicao da origem: o proximo ID continua o mesmo
    const { rows: sequencias } = await src.query(
      `select n.nspname || '.' || c.relname seq from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'S' and n.nspname = 'public'`,
    );
    for (const { seq } of sequencias) {
      const { rows } = await src.query(`select last_value, is_called from ${seq}`);
      const existe = (await dst.query("select to_regclass($1) r", [seq])).rows[0].r;
      if (existe) await dst.query("select setval($1::regclass, $2, $3)", [seq, rows[0].last_value, rows[0].is_called]);
    }

    // 4. conferencia
    console.log("\n4. conferencia");
    const contagens = [];
    for (const t of ["auth.users", "auth.identities", ...ordem]) {
      const [a, b] = await Promise.all([contar(src, t), contar(dst, t)]);
      contagens.push({ tabela: t, origem: a, destino: b, ok: a === b ? "sim" : "NAO" });
    }
    console.table(contagens);
    const idsIguais =
      JSON.stringify((await src.query("select id from auth.users order by id")).rows) ===
      JSON.stringify((await dst.query("select id from auth.users order by id")).rows);

    const diferencas = comparar(await fotografar(src), await fotografar(dst));
    const bloqueantes = diferencas.filter((d) => !SO_AVISO.has(d.secao));
    const avisos = diferencas.filter((d) => SO_AVISO.has(d.secao));
    console.log(`IDs dos usuarios iguais: ${idsIguais ? "sim" : "NAO"}`);
    console.log(`esquema: ${bloqueantes.length} diferenca(s)${avisos.length ? `, ${avisos.length} aviso(s) de extensao` : ""}`);
    for (const d of [...bloqueantes, ...avisos].slice(0, 40)) {
      console.log(`   [${d.secao}] ${d.lado}: ${d.item.slice(0, 160)}`);
    }

    const falhas = [];
    if (contagens.some((c) => c.ok !== "sim")) falhas.push("contagem de linhas diferente");
    if (!idsIguais) falhas.push("IDs de usuario diferentes");
    if (bloqueantes.length && !ACEITAR_DIFERENCAS) falhas.push("esquema diferente (veja acima)");
    if (falhas.length) throw new Error(`conferencia reprovada: ${falhas.join("; ")}`);

    if (COMMIT) {
      await dst.query("commit");
      gravado = true;
      console.log("\nbanco do destino: GRAVADO.");
    } else {
      await dst.query("rollback");
      console.log("\nbanco do destino: ENSAIO aprovado, rollback feito. Rode com --commit para gravar.");
    }
  } catch (erro) {
    await dst.query("rollback").catch(() => undefined);
    throw erro;
  } finally {
    await dst.end().catch(() => undefined);
  }

  // 5. Storage: nao e transacional, entao so depois do commit
  const { rows: objetos } = await src.query(
    "select bucket_id, name, metadata->>'mimetype' tipo from storage.objects order by 1, 2",
  );
  if (gravado && objetos.length) {
    const deOrigem = createClient(origem.url, origem.service, { auth: { persistSession: false } });
    const paraDestino = createClient(destino.url, destino.service, { auth: { persistSession: false } });
    let copiados = 0;
    for (const o of objetos) {
      const { data, error } = await deOrigem.storage.from(o.bucket_id).download(o.name);
      if (error) throw new Error(`download ${o.bucket_id}/${o.name}: ${error.message}`);
      const { error: erroEnvio } = await paraDestino.storage
        .from(o.bucket_id)
        .upload(o.name, data, { contentType: o.tipo || undefined, upsert: true });
      if (erroEnvio) throw new Error(`upload ${o.bucket_id}/${o.name}: ${erroEnvio.message}`);
      copiados++;
    }
    console.log(`5. Storage: ${copiados} arquivo(s) copiado(s)`);
  } else {
    console.log(`5. Storage: ${objetos.length} arquivo(s) na origem${gravado ? "" : " (copia so no --commit)"}`);
  }
  await src.end();

  // 6. Auth: o que nao mora no banco e precisa ser igualado no painel
  const settings = async (p) =>
    (await fetch(`${p.url.replace(/\/$/, "")}/auth/v1/settings`, { headers: { apikey: p.anon } })).json();
  const [sa, sb] = await Promise.all([settings(origem), settings(destino)]);
  const chaves = ["disable_signup", "mailer_autoconfirm", "phone_autoconfirm", "saml_enabled"];
  const linhas = chaves.map((k) => ({ ajuste: k, origem: sa[k], destino: sb[k], igual: sa[k] === sb[k] ? "sim" : "NAO" }));
  for (const [k, v] of Object.entries(sa.external ?? {})) {
    const w = sb.external?.[k];
    if (v || w) linhas.push({ ajuste: `provedor ${k}`, origem: v, destino: w, igual: v === w ? "sim" : "NAO" });
  }
  console.log("\n6. configuracao publica do Auth (ajustar no painel do projeto novo o que estiver NAO):");
  console.table(linhas);
}

principal().catch((erro) => {
  console.error(`\nFALHOU: ${erro.message}`);
  process.exit(1);
});
