#!/usr/bin/env node
/**
 * Aplica arquivos .sql no banco do Supabase sem depender de psql nem da CLI -
 * usa o driver `pg`, que ja e dependencia do projeto.
 *
 * Uso:
 *   npm run db:aplicar -- supabase/migrations/20260903000700_agendamento.sql
 *   npm run db:aplicar -- supabase/migrations/*.sql
 *
 * A conexao sai de SUPABASE_DB_URL no .env.local (session pooler, porta 5432 -
 * o transaction pooler nao serve, porque cada arquivo roda numa transacao so).
 *
 * Cada arquivo e aplicado dentro de BEGIN/COMMIT: ou entra inteiro, ou nao
 * entra nada. Um arquivo que falha interrompe a fila, para nao aplicar o
 * seguinte sobre um banco meio migrado.
 */
import pg from "pg";
import { readFileSync, existsSync } from "node:fs";
import { basename } from "node:path";

function lerEnv() {
  const arquivo = existsSync(".env.local") ? ".env.local" : ".env";
  if (!existsSync(arquivo)) return {};
  return Object.fromEntries(
    readFileSync(arquivo, "utf8")
      .split("\n")
      .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
      .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
  );
}

const env = { ...lerEnv(), ...process.env };
const arquivos = process.argv.slice(2);

if (arquivos.length === 0) {
  console.error("Informe ao menos um arquivo .sql.");
  console.error("Ex.: npm run db:aplicar -- supabase/migrations/20260903000700_agendamento.sql");
  process.exit(1);
}
if (!env.SUPABASE_DB_URL) {
  console.error("SUPABASE_DB_URL nao encontrada no .env.local.");
  process.exit(1);
}

const cliente = new pg.Client({
  connectionString: env.SUPABASE_DB_URL,
  ssl: { rejectUnauthorized: false },
});

await cliente.connect();
console.log(`Conectado. ${arquivos.length} arquivo(s) para aplicar.\n`);

let aplicados = 0;
try {
  for (const caminho of arquivos) {
    if (!existsSync(caminho)) {
      throw new Error(`arquivo nao encontrado: ${caminho}`);
    }
    const sql = readFileSync(caminho, "utf8");
    process.stdout.write(`  ${basename(caminho).padEnd(46)}`);

    await cliente.query("BEGIN");
    try {
      await cliente.query(sql);
      await cliente.query("COMMIT");
      aplicados++;
      console.log("OK");
    } catch (erro) {
      await cliente.query("ROLLBACK");
      console.log("FALHOU");
      throw erro;
    }
  }
  console.log(`\n${aplicados} arquivo(s) aplicado(s).`);
} catch (erro) {
  console.error(`\nFALHA: ${erro.message}`);
  if (erro.hint) console.error(`Dica do banco: ${erro.hint}`);
  if (erro.position) console.error(`Posicao no arquivo: ${erro.position}`);
  process.exitCode = 1;
} finally {
  await cliente.end();
}
