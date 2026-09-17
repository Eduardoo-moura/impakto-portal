#!/usr/bin/env node
/**
 * Migracao do ControleAcesso.db (SQLite do desktop) para o PostgreSQL do
 * Supabase. Roteiro: PROJETO-WEB.md secao 7.
 *
 * Uso:
 *   SQLITE_PATH=./dados-legado/ControleAcesso.db \
 *   SUPABASE_DB_URL=postgresql://... \
 *   node scripts/migrar-sqlite.mjs [--commit]
 *
 * Sem --commit roda em modo ENSAIO: faz tudo dentro de uma transacao e da
 * ROLLBACK no fim, imprimindo as conferencias. Use isso primeiro, sempre.
 *
 * Regras que este script NAO negocia:
 *   - roda sobre uma COPIA do .db, nunca sobre o arquivo em uso;
 *   - CONTROLE e AGENDAMENTO nao sao migradas (3.5 e 3.6);
 *   - datas legadas sao interpretadas no fuso da portaria, nunca em UTC;
 *   - SAIDA vem em dd/MM/yyyy (formato diferente da entrada) - parse explicito;
 *   - nada e descartado em silencio: o que nao passa vai para pendencias.
 */

import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import pg from "pg";

const CAMINHO_SQLITE = process.env.SQLITE_PATH || "./dados-legado/ControleAcesso.db";
const URL_PG = process.env.SUPABASE_DB_URL;
const FUSO = process.env.FUSO_PORTARIA || "America/Sao_Paulo";
const COMMIT = process.argv.includes("--commit");
const LOTE = 500;

if (!URL_PG) {
  console.error("Defina SUPABASE_DB_URL (Project Settings > Database > Connection string).");
  process.exit(1);
}

const pendencias = [];
const anotar = (categoria, detalhe) => pendencias.push({ categoria, detalhe });

// ---------------------------------------------------------------------------
// Fuso: converte horario de parede da portaria para instante real
// ---------------------------------------------------------------------------
function deslocamentoMs(data) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: FUSO,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = {};
  for (const { type, value } of fmt.formatToParts(data)) {
    if (type !== "literal") p[type] = Number(value);
  }
  if (p.hour === 24) p.hour = 0;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - data.getTime();
}

function instanteNaPortaria(ano, mes, dia, hora, minuto, segundo) {
  const palpite = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo);
  let d = deslocamentoMs(new Date(palpite));
  d = deslocamentoMs(new Date(palpite - d));
  return new Date(palpite - d);
}

/** 'yyyy-MM-dd HH:mm:ss' (formato da coluna DataHora). */
function parseEntrada(texto) {
  const t = (texto ?? "").trim();
  if (!t) return null;
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) {
    anotar("data-entrada-ilegivel", t);
    return null;
  }
  return instanteNaPortaria(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

/** 'dd/MM/yyyy HH:mm:ss' (formato da coluna SAIDA - diferente da entrada!). */
function parseSaida(texto) {
  const t = (texto ?? "").trim();
  if (!t) return null;
  const m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) {
    anotar("data-saida-ilegivel", t);
    return null;
  }
  // dd/MM, nunca MM/dd: cultura pt-BR explicita
  return instanteNaPortaria(+m[3], +m[2], +m[1], +m[4], +m[5], +(m[6] ?? 0));
}

// ---------------------------------------------------------------------------
// Texto
// ---------------------------------------------------------------------------
const normTexto = (v) => (v ?? "").replace(/\s+/g, " ").trim().toUpperCase();
const normPlaca = (v) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const normDoc = (v) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Encoding quebrado da planilha importada (LUï¿½S). O caractere de substituicao
 * e perda irreversivel - nao adivinhamos. Aqui so desfazemos o mojibake
 * classico latin1 lido como utf-8, que E reversivel.
 */
function corrigirEncoding(v) {
  const t = v ?? "";
  if (!/[ÃÂ]/.test(t)) return t;
  try {
    const bytes = Uint8Array.from([...t].map((c) => c.charCodeAt(0) & 0xff));
    const corrigido = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return corrigido;
  } catch {
    return t;
  }
}

function tipoDocumento(doc) {
  const n = (doc ?? "").replace(/\D/g, "");
  if (n.length === 11 && cpfValido(n)) return "CPF";
  if (n.length > 0 && n.length <= 10) return "RG";
  return "OUTRO";
}

function cpfValido(doc) {
  const n = (doc ?? "").replace(/\D/g, "");
  if (n.length !== 11 || /^(\d)\1{10}$/.test(n)) return false;
  const dig = (ate, peso) => {
    let s = 0;
    for (let i = 0; i < ate; i++) s += Number(n[i]) * (peso - i);
    const d = 11 - (s % 11);
    return d >= 10 ? 0 : d;
  };
  return dig(9, 10) === Number(n[9]) && dig(10, 11) === Number(n[10]);
}

const simNao = (v) => {
  const t = normTexto(v).replace(/[ÃÂ]/g, "");
  if (t === "SIM") return true;
  if (t === "NAO" || t === "NO") return false;
  return null; // '' e NULL continuam "nao informado"
};

// ---------------------------------------------------------------------------
async function principal() {
  console.log(`\n=== MIGRACAO PORTARIA ===`);
  console.log(`SQLite : ${CAMINHO_SQLITE}`);
  console.log(`Modo   : ${COMMIT ? "COMMIT (grava de verdade)" : "ENSAIO (rollback no fim)"}`);
  console.log(`Fuso   : ${FUSO}\n`);

  readFileSync(CAMINHO_SQLITE); // falha cedo se o arquivo nao existir
  const sqlite = new DatabaseSync(CAMINHO_SQLITE, { readOnly: true });

  const acessosLegado = sqlite.prepare("SELECT * FROM Veiculo").all();
  const mercadoriasLegado = temTabela(sqlite, "MERCADORIA")
    ? sqlite.prepare("SELECT * FROM MERCADORIA").all()
    : [];
  const auditoriaLegado = temTabela(sqlite, "AUDITORIA")
    ? sqlite.prepare("SELECT * FROM AUDITORIA").all()
    : [];
  const usuariosLegado = temTabela(sqlite, "USUARIO")
    ? sqlite.prepare("SELECT ID, LOGIN, NOME, NIVEL, ATIVO FROM USUARIO").all()
    : [];

  console.log(`Lidos: ${acessosLegado.length} acessos, ${mercadoriasLegado.length} mercadorias, ` +
    `${auditoriaLegado.length} eventos de auditoria, ${usuariosLegado.length} usuarios.\n`);

  // -------------------------------------------------------------------------
  // 1. Usuarios: NAO migram automaticamente. O hash PBKDF2$ do desktop nao e
  //    aceito pelo Supabase Auth (que usa bcrypt). Geramos a lista para recriar
  //    pela tela de usuarios; a senha e definida pelo administrador e trocada
  //    no primeiro acesso.
  // -------------------------------------------------------------------------
  if (usuariosLegado.length) {
    const csv = [
      "LOGIN;NOME;NIVEL;ATIVO",
      ...usuariosLegado.map((u) =>
        [u.LOGIN, corrigirEncoding(u.NOME ?? ""), u.NIVEL, u.ATIVO].join(";"),
      ),
    ].join("\r\n");
    writeFileSync("usuarios-para-recriar.csv", `﻿${csv}`, "utf8");
    console.log("-> usuarios-para-recriar.csv gerado (senhas NAO migram, ver docs/DECISOES.md).");
    anotar("usuarios", `${usuariosLegado.length} usuarios precisam ser recriados no Supabase Auth`);
  }

  // -------------------------------------------------------------------------
  // 2/3/6. Cadastro deduzido dos acessos
  // -------------------------------------------------------------------------
  const empresas = new Set();
  const tipos = new Set();
  const pessoas = new Map(); // documento_norm -> dados mais recentes
  const veiculos = new Map(); // placa_norm    -> grafia mais recente

  const chaveTempo = (linha) => parseEntrada(linha.DataHora)?.getTime() ?? -1;

  for (const l of acessosLegado) {
    const quando = chaveTempo(l);

    const empresa = normTexto(corrigirEncoding(l.EMPRESA));
    if (empresa) empresas.add(empresa);

    const tipo = normTexto(corrigirEncoding(l.TIPOVEICULO));
    if (tipo) tipos.add(tipo);

    registrarPessoa(pessoas, l.CPF, corrigirEncoding(l.NOME), l.CELULAR, empresa, quando);
    for (let i = 1; i <= 5; i++) {
      const doc = i === 1 ? l.CPFAJUDANTE : l[`CPFAJUDANTE${i}`];
      const nome = i === 1 ? l.NOMEAJUDANTE : l[`NOMEAJUDANTE${i}`];
      registrarPessoa(pessoas, doc, corrigirEncoding(nome), null, null, quando);
    }

    const placaNorm = normPlaca(l.PLACA);
    const placaBruta = (l.PLACA ?? "").trim().toUpperCase();
    if (placaNorm) {
      // 'GCT 6604' e 'GCT6604' sao o MESMO veiculo - ponto critico da migracao
      const atual = veiculos.get(placaNorm);
      if (!atual || quando > atual.quando) {
        veiculos.set(placaNorm, { placa: placaBruta || placaNorm, tipo, quando });
      }
    } else if (placaBruta) {
      anotar("placa-fora-de-padrao", placaBruta);
    }
  }

  console.log(
    `Deduzido: ${empresas.size} empresas, ${tipos.size} tipos, ${pessoas.size} pessoas, ` +
      `${veiculos.size} veiculos (de ${new Set(acessosLegado.map((l) => (l.PLACA ?? "").trim())).size} grafias).\n`,
  );

  // -------------------------------------------------------------------------
  const cliente = new pg.Client({ connectionString: URL_PG, ssl: { rejectUnauthorized: false } });
  await cliente.connect();

  try {
    await cliente.query("BEGIN");

    // --- empresas (1:1, sem deduplicacao por similaridade) -----------------
    await inserirLote(
      cliente,
      "insert into portaria_empresa (nome) values %L on conflict (nome_norm) do nothing",
      [...empresas].map((e) => [e]),
    );
    const mapaEmpresa = await carregarMapa(cliente, "select nome_norm, id from portaria_empresa");

    // --- tipos de veiculo ---------------------------------------------------
    await inserirLote(
      cliente,
      "insert into portaria_tipo_veiculo (nome) values %L on conflict (nome) do nothing",
      [...tipos].map((t) => [t]),
    );
    const mapaTipo = await carregarMapa(cliente, "select nome, id from portaria_tipo_veiculo");
    // aliases ja aplicados pelo seed sao resolvidos aqui
    const aliases = await carregarMapa(
      cliente,
      "select alias, tipo_id as id from portaria_tipo_veiculo_alias",
    );
    const resolverTipo = (t) => (t ? (aliases.get(t) ?? mapaTipo.get(t) ?? null) : null);

    // --- pessoas ------------------------------------------------------------
    await inserirLote(
      cliente,
      "insert into portaria_pessoa (documento, nome, celular, empresa_id, tipo_documento)" +
        " values %L on conflict (documento_norm) do nothing",
      [...pessoas.values()].map((p) => [
        p.documento,
        p.nome || "(SEM NOME)",
        p.celular || null,
        p.empresa ? (mapaEmpresa.get(p.empresa) ?? null) : null,
        p.tipo,
      ]),
    );
    const mapaPessoa = await carregarMapa(
      cliente,
      "select documento_norm, id from portaria_pessoa",
    );

    // --- veiculos -----------------------------------------------------------
    await inserirLote(
      cliente,
      "insert into portaria_veiculo (placa, tipo_id) values %L" +
        " on conflict (placa_norm) do nothing",
      [...veiculos.values()].map((v) => [v.placa, resolverTipo(v.tipo)]),
    );
    const mapaVeiculo = await carregarMapa(cliente, "select placa_norm, id from portaria_veiculo");

    // --- acessos (1:1, nada agregado) --------------------------------------
    const linhasAcesso = [];
    const acompanhantesPorLegado = [];

    for (const l of acessosLegado) {
      const docNorm = normDoc(l.CPF);
      const pessoaId = mapaPessoa.get(docNorm);
      if (!pessoaId) {
        anotar("acesso-sem-pessoa", `Veiculo.ID=${l.ID} documento="${l.CPF ?? ""}"`);
        continue;
      }

      const entrada = parseEntrada(l.DataHora);
      let saida = parseSaida(l.SAIDA);

      // o CHECK reprova saida anterior a entrada: preserva a linha, zera a saida
      if (entrada && saida && saida < entrada) {
        anotar(
          "saida-anterior-a-entrada",
          `Veiculo.ID=${l.ID} entrada=${l.DataHora} saida=${l.SAIDA}`,
        );
        saida = null;
      }

      const empresa = normTexto(corrigirEncoding(l.EMPRESA));
      const tipo = normTexto(corrigirEncoding(l.TIPOVEICULO));
      const placaNorm = normPlaca(l.PLACA);

      linhasAcesso.push([
        pessoaId,
        placaNorm ? (mapaVeiculo.get(placaNorm) ?? null) : null,
        empresa ? (mapaEmpresa.get(empresa) ?? null) : null,
        normTexto(corrigirEncoding(l.NOME)) || "(SEM NOME)",
        (l.CPF ?? "").trim().toUpperCase(),
        (l.CELULAR ?? "").trim() || null,
        (l.PLACA ?? "").trim().toUpperCase() || null,
        empresa || null,
        tipo || null,
        entrada ? entrada.toISOString() : null,
        saida ? saida.toISOString() : null,
        simNao(l.PRESTADOR),
        simNao(l.AGREGADO),
        normTexto(l.USUARIOENTRADA) || null,
        "MIGRACAO_DESKTOP",
        l.ID,
      ]);

      const acomp = [];
      for (let i = 1; i <= 5; i++) {
        const doc = (i === 1 ? l.CPFAJUDANTE : l[`CPFAJUDANTE${i}`]) ?? "";
        const nome = normTexto(corrigirEncoding(i === 1 ? l.NOMEAJUDANTE : l[`NOMEAJUDANTE${i}`]));
        if (!nome && !normDoc(doc)) continue;
        acomp.push({
          documento: doc.trim().toUpperCase() || null,
          nome: nome || "(SEM NOME)",
          pessoaId: mapaPessoa.get(normDoc(doc)) ?? null,
        });
      }
      if (acomp.length) acompanhantesPorLegado.push({ legadoId: l.ID, acomp });
    }

    // Rodar de novo, para trazer o que o desktop gravou depois: o acesso tem
    // legado_id unico e nao duplica, mas acompanhante, mercadoria e auditoria
    // nao tem essa trava. Por isso se anota aqui o que JA existe, antes de
    // inserir qualquer coisa.
    const acompanhantesExistentes = Number(
      (await cliente.query("select count(*)::int n from portaria_acesso_acompanhante")).rows[0].n,
    );
    const acessosExistentes = new Set(
      (
        await cliente.query(
          "select legado_id from portaria_acesso where legado_id is not null",
        )
      ).rows.map((r) => Number(r.legado_id)),
    );

    await inserirLote(
      cliente,
      "insert into portaria_acesso (pessoa_id, veiculo_id, empresa_id, nome_snapshot," +
        " documento_snapshot, celular_snapshot, placa_snapshot, empresa_snapshot," +
        " tipo_veiculo_snapshot, entrada_em, saida_em, prestador, agregado," +
        " usuario_entrada_login, origem, legado_id) values %L" +
        " on conflict (legado_id) where legado_id is not null do nothing",
      linhasAcesso,
    );

    const mapaAcesso = await carregarMapa(
      cliente,
      "select legado_id::text as chave, id from portaria_acesso where legado_id is not null",
      "chave",
    );

    // --- acompanhantes ------------------------------------------------------
    const linhasAcomp = [];
    for (const { legadoId, acomp } of acompanhantesPorLegado) {
      // sem chave de conflito na tabela: so entra ajudante de acesso novo
      if (acessosExistentes.has(Number(legadoId))) continue;
      const acessoId = mapaAcesso.get(String(legadoId));
      if (!acessoId) continue;
      acomp.forEach((a, i) =>
        linhasAcomp.push([acessoId, a.pessoaId, a.documento, a.nome, i + 1]),
      );
    }
    await inserirLote(
      cliente,
      "insert into portaria_acesso_acompanhante (acesso_id, pessoa_id, documento_snapshot," +
        " nome_snapshot, ordem) values %L",
      linhasAcomp,
    );

    // --- saidas dadas no desktop DEPOIS de uma migracao anterior -------------
    //
    // O acesso ja existe e o `on conflict do nothing` nao atualiza nada, entao
    // a baixa que o desktop deu depois so chega por aqui. Saida ja gravada NAO
    // e sobrescrita: se divergir, vira pendencia para alguem olhar - pode ser
    // baixa dada pelo sistema web, e sobrescrever apagaria quem a registrou.
    const jaNoBanco = new Map(
      (
        await cliente.query(
          "select legado_id, entrada_em, saida_em from portaria_acesso where legado_id is not null",
        )
      ).rows.map((r) => [Number(r.legado_id), r]),
    );

    const saidasNovas = [];
    for (const l of acessosLegado) {
      const atual = jaNoBanco.get(Number(l.ID));
      if (!atual) continue;
      const saida = parseSaida(l.SAIDA);
      if (!saida) continue;

      const entrada = atual.entrada_em ? new Date(atual.entrada_em) : null;
      if (entrada && saida < entrada) {
        anotar("saida-anterior-a-entrada", `Veiculo.ID=${l.ID} saida=${l.SAIDA}`);
        continue;
      }
      if (!atual.saida_em) {
        saidasNovas.push([l.ID, saida.toISOString()]);
      } else if (Math.abs(new Date(atual.saida_em).getTime() - saida.getTime()) > 60_000) {
        anotar(
          "saida-diferente-da-gravada",
          `Veiculo.ID=${l.ID} desktop=${l.SAIDA} sistema=${new Date(atual.saida_em).toISOString()}`,
        );
      }
    }

    for (let i = 0; i < saidasNovas.length; i += LOTE) {
      const fatia = saidasNovas.slice(i, i + LOTE);
      let n = 0;
      const valores = fatia.map(() => `($${++n}::bigint, $${++n}::timestamptz)`).join(",");
      await cliente.query(
        `update portaria_acesso a set saida_em = v.saida
           from (values ${valores}) as v(legado, saida)
          where a.legado_id = v.legado and a.saida_em is null`,
        fatia.flat(),
      );
    }
    if (saidasNovas.length) {
      console.log(`-> ${saidasNovas.length} saida(s) do desktop gravadas em acessos ja migrados.`);
    }

    // --- mercadorias --------------------------------------------------------
    const mercadoriasExistentes = new Set(
      (
        await cliente.query(
          "select legado_id from portaria_mercadoria where legado_id is not null",
        )
      ).rows.map((r) => Number(r.legado_id)),
    );

    const linhasMerc = [];
    for (const m of mercadoriasLegado) {
      // a tabela nao tem chave de conflito: a trava contra duplicar e esta
      if (mercadoriasExistentes.has(Number(m.ID))) continue;
      const chegada = parseEntrada(m.DATAHORA) ?? new Date();
      const entregue = normTexto(m.ENTREGUE) === "SIM" ? parseEntrada(m.DATAENTREGA) : null;
      const retirado = normTexto(corrigirEncoding(m.RETIRADOPOR)) || null;

      // o CHECK reprova entregue sem retirante
      if (entregue && !retirado) {
        anotar("mercadoria-entregue-sem-retirante", `MERCADORIA.ID=${m.ID}`);
        continue;
      }

      const empresa = normTexto(corrigirEncoding(m.EMPRESA));
      linhasMerc.push([
        chegada.toISOString(),
        normTexto(corrigirEncoding(m.DESTINATARIO)) || "(SEM DESTINATARIO)",
        empresa ? (mapaEmpresa.get(empresa) ?? null) : null,
        empresa || null,
        normTexto(corrigirEncoding(m.ENTREGADOR)) || null,
        normTexto(corrigirEncoding(m.RECEBEDOR)) || null,
        normTexto(m.USUARIOREGISTRO) || null,
        entregue ? entregue.toISOString() : null,
        entregue ? retirado : null,
        normTexto(m.USUARIOENTREGA) || null,
        m.ID,
      ]);
    }
    await inserirLote(
      cliente,
      "insert into portaria_mercadoria (chegada_em, destinatario, empresa_id, empresa_snapshot," +
        " entregador, recebedor, usuario_registro_login, entregue_em, retirado_por," +
        " usuario_entrega_login, legado_id) values %L",
      linhasMerc,
    );

    // --- auditoria ----------------------------------------------------------
    //
    // Tambem sem chave de conflito. A identidade de um evento do desktop e
    // instante + usuario + acao + registro; `maquina` separa o que veio de la
    // do que o proprio sistema web gravou depois.
    const auditoriaExistente = new Set(
      (
        await cliente.query(
          "select em, coalesce(usuario_login, '') u, acao, coalesce(registro, '') r" +
            " from portaria_auditoria where maquina is not null",
        )
      ).rows.map((r) => `${new Date(r.em).getTime()}|${r.u}|${r.acao}|${r.r}`),
    );
    const chaveAuditoria = (a) =>
      [
        (parseEntrada(a.DATAHORA) ?? new Date(0)).getTime(),
        normTexto(a.USUARIO),
        normTexto(a.ACAO) || "EVENTO",
        corrigirEncoding(a.REGISTRO) || "",
      ].join("|");

    const linhasAud = auditoriaLegado
      .filter((a) => !auditoriaExistente.has(chaveAuditoria(a)))
      .map((a) => [
      (parseEntrada(a.DATAHORA) ?? new Date()).toISOString(),
      normTexto(a.USUARIO) || null,
      normTexto(corrigirEncoding(a.USUARIONOME)) || null,
      ["ACESSO", "VEICULO", "MERCADORIA", "USUARIO"].includes(normTexto(a.TIPO))
        ? normTexto(a.TIPO)
        : "ACESSO",
      normTexto(a.ACAO) || "EVENTO",
      corrigirEncoding(a.REGISTRO) || null,
      corrigirEncoding(a.DETALHE) || null,
      a.MAQUINA || null,
    ]);
    await inserirLote(
      cliente,
      "insert into portaria_auditoria (em, usuario_login, usuario_nome, tipo, acao, registro," +
        " detalhe, maquina) values %L",
      linhasAud,
    );

    // -----------------------------------------------------------------------
    // 12. Conferencias. Falham o processo - nao sao checklist manual.
    // -----------------------------------------------------------------------
    const esperado = {
      acessos: linhasAcesso.length,
      comEntrada: linhasAcesso.filter((l) => l[9] !== null).length,
      comSaida: linhasAcesso.filter((l) => l[10] !== null).length,
      // ajudante so entra para acesso novo: o esperado no banco e o que ja
      // havia mais os desta rodada
      acompanhantes: acompanhantesExistentes + linhasAcomp.length,
      veiculos: veiculos.size,
      pessoas: pessoas.size,
    };

    const obtido = {
      acessos: await contar(cliente, "portaria_acesso"),
      comEntrada: await contar(cliente, "portaria_acesso", "entrada_em is not null"),
      comSaida: await contar(cliente, "portaria_acesso", "saida_em is not null"),
      acompanhantes: await contar(cliente, "portaria_acesso_acompanhante"),
      veiculos: await contar(cliente, "portaria_veiculo"),
      pessoas: await contar(cliente, "portaria_pessoa"),
      semPessoa: await contar(cliente, "portaria_acesso", "pessoa_id is null"),
    };

    console.log("\n--- CONFERENCIAS ---");
    console.table({ esperado, obtido });

    const falhas = [];
    if (obtido.acessos < esperado.acessos) falhas.push("acessos migrados a menos");
    if (obtido.semPessoa > 0) falhas.push("existe acesso sem pessoa_id");
    if (obtido.acompanhantes < esperado.acompanhantes) falhas.push("acompanhantes a menos");
    // Linha sem RG/CPF nao vira acesso: pessoa_id e obrigatorio e nao ha de
    // quem deduzir a pessoa. E o unico descarte aceito - fica listado em
    // pendencias-migracao.json. Qualquer outra linha que suma reprova tudo.
    const semDocumento = pendencias.filter((p) => p.categoria === "acesso-sem-pessoa").length;
    const sumidas = acessosLegado.length - linhasAcesso.length - semDocumento;
    if (sumidas !== 0) {
      falhas.push(`${sumidas} linha(s) de Veiculo nao viraram acesso nem pendencia`);
    }

    if (pendencias.length) {
      const agrupado = {};
      for (const p of pendencias) (agrupado[p.categoria] ??= []).push(p.detalhe);
      writeFileSync("pendencias-migracao.json", JSON.stringify(agrupado, null, 2), "utf8");
      console.log(`\n-> pendencias-migracao.json com ${pendencias.length} item(ns):`);
      for (const [k, v] of Object.entries(agrupado)) console.log(`   ${k}: ${v.length}`);
    }

    if (falhas.length) {
      console.error(`\nCONFERENCIA REPROVADA:\n - ${falhas.join("\n - ")}`);
      await cliente.query("ROLLBACK");
      process.exitCode = 1;
      return;
    }

    if (COMMIT) {
      await cliente.query("COMMIT");
      console.log("\nMIGRACAO GRAVADA.");
    } else {
      await cliente.query("ROLLBACK");
      console.log("\nENSAIO concluido (rollback). Rode com --commit para gravar.");
    }
  } catch (erro) {
    await cliente.query("ROLLBACK").catch(() => {});
    throw erro;
  } finally {
    await cliente.end();
    sqlite.close();
  }
}

// ---------------------------------------------------------------------------
function temTabela(db, nome) {
  return (
    db.prepare("select name from sqlite_master where type='table' and upper(name)=?").get(nome) !=
    null
  );
}

function registrarPessoa(mapa, documento, nome, celular, empresa, quando) {
  const chave = normDoc(documento);
  if (!chave) return;
  const atual = mapa.get(chave);
  if (atual && quando <= atual.quando) return;
  mapa.set(chave, {
    documento: (documento ?? "").trim().toUpperCase(),
    nome: normTexto(nome),
    celular: (celular ?? "").trim() || null,
    empresa: empresa || null,
    tipo: tipoDocumento(documento),
    quando,
  });
}

/** insert em lotes, com placeholders parametrizados (nada de SQL montado). */
async function inserirLote(cliente, sqlComPlaceholder, linhas) {
  for (let i = 0; i < linhas.length; i += LOTE) {
    const fatia = linhas.slice(i, i + LOTE);
    if (!fatia.length) continue;
    let n = 0;
    const valores = fatia
      .map((linha) => `(${linha.map(() => `$${++n}`).join(",")})`)
      .join(",");
    const sql = sqlComPlaceholder.replace("%L", valores);
    await cliente.query(sql, fatia.flat());
  }
}

async function carregarMapa(cliente, sql, colunaChave) {
  const { rows } = await cliente.query(sql);
  const mapa = new Map();
  for (const r of rows) {
    const chave = colunaChave ? r[colunaChave] : r[Object.keys(r)[0]];
    mapa.set(chave, r.id);
  }
  return mapa;
}

async function contar(cliente, tabela, condicao) {
  const { rows } = await cliente.query(
    `select count(*)::int as n from ${tabela}${condicao ? ` where ${condicao}` : ""}`,
  );
  return rows[0].n;
}

principal().catch((erro) => {
  console.error("\nFALHA NA MIGRACAO:", erro);
  process.exit(1);
});
