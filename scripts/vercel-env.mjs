#!/usr/bin/env node
/**
 * Empurra para a Vercel as variaveis que a APLICACAO precisa - e so essas.
 *
 * Uso:
 *   npx vercel login && npx vercel link
 *   node scripts/vercel-env.mjs            # mostra o plano, nao envia nada
 *   node scripts/vercel-env.mjs --aplicar  # envia
 *
 * Duas do .env.local ficam DE FORA de proposito:
 *   SQLITE_PATH     - caminho na sua maquina; em producao nao existe
 *   SUPABASE_DB_URL - conexao direta COM SENHA, usada so pelos scripts locais.
 *                     A aplicacao fala com o Supabase pela URL + chave; mandar
 *                     a senha do banco para a Vercel seria superficie de graca.
 *
 * O token da Vercel nunca aparece aqui: o comando usa a sessao do `vercel login`.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

/** O que a aplicacao le em producao. Lista fechada, nao "tudo do .env". */
const DA_APLICACAO = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_DOMINIO_LOGIN",
  "NEXT_PUBLIC_FUSO_PORTARIA",
  "MOTORISTAS_API_URL",
  "MOTORISTAS_API_KEY",
];

const AMBIENTES = ["production", "preview", "development"];
const APLICAR = process.argv.includes("--aplicar");

if (!existsSync(".env.local")) {
  console.error("Nao encontrei .env.local nesta pasta.");
  process.exit(1);
}
if (!existsSync(".vercel/project.json")) {
  console.error("Projeto nao vinculado. Rode antes:  npx vercel link");
  process.exit(1);
}

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);

const faltando = DA_APLICACAO.filter((n) => !env[n]);
if (faltando.length) {
  console.error("Faltam no .env.local:", faltando.join(", "));
  process.exit(1);
}

// mascara: o valor nunca e impresso inteiro, nem no plano nem no erro
const mascarar = (v) =>
  v.length <= 12 ? "•".repeat(v.length) : `${v.slice(0, 6)}…${v.slice(-4)} (${v.length})`;

console.log(`\n${APLICAR ? "ENVIANDO" : "PLANO (nada sera enviado)"} — ${DA_APLICACAO.length} variaveis x ${AMBIENTES.length} ambientes\n`);

for (const nome of DA_APLICACAO) {
  console.log(`  ${nome.padEnd(30)} ${mascarar(env[nome])}`);
}

if (!APLICAR) {
  console.log("\nNao enviadas de proposito: SQLITE_PATH, SUPABASE_DB_URL (ver o topo do arquivo).");
  console.log("Rode de novo com --aplicar para enviar.\n");
  process.exit(0);
}

console.log("");
let ok = 0;
let jaExistiam = 0;

for (const nome of DA_APLICACAO) {
  for (const ambiente of AMBIENTES) {
    const r = spawnSync("npx", ["vercel", "env", "add", nome, ambiente], {
      input: env[nome] + "\n",
      encoding: "utf8",
      shell: true,
    });

    const saida = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    if (r.status === 0) {
      ok++;
      console.log(`  ok       ${nome} · ${ambiente}`);
    } else if (/already exists|already been added/i.test(saida)) {
      jaExistiam++;
      console.log(`  ja existe ${nome} · ${ambiente}  (remova com: npx vercel env rm ${nome} ${ambiente})`);
    } else {
      console.log(`  FALHOU   ${nome} · ${ambiente}: ${saida.trim().split("\n").pop()}`);
    }
  }
}

console.log(`\n${ok} enviada(s), ${jaExistiam} ja existia(m).`);
console.log("Confira com:  npx vercel env ls\n");
