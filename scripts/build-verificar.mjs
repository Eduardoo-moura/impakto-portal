#!/usr/bin/env node
/**
 * Build de verificacao que NAO derruba o `npm run dev`.
 *
 * `next build` e `next dev` compartilham a pasta .next por padrao; rodar o
 * build com o dev ligado corrompe os manifests do dev e a aplicacao passa a
 * responder 500 com "Could not find the module ... in the React Client
 * Manifest". Aqui o build sai em .next-build e nao encosta no cache do dev.
 *
 * Efeito colateral que este script desfaz: o Next reescreve `next-env.d.ts`
 * apontando o `reference path` para a pasta de saida da vez. Se ficasse
 * apontando para .next-build, o `tsc` passaria a comparar os tipos de rota das
 * duas pastas e acusaria conflito a cada rota nova. O arquivo e restaurado ao
 * fim, aconteca o que acontecer com o build.
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const ENV_TIPOS = "next-env.d.ts";
const original = existsSync(ENV_TIPOS) ? readFileSync(ENV_TIPOS, "utf8") : null;

const restaurar = () => {
  if (original !== null && readFileSync(ENV_TIPOS, "utf8") !== original) {
    writeFileSync(ENV_TIPOS, original, "utf8");
  }
};

const filho = spawn("npx", ["next", "build"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, NEXT_DIST_DIR: ".next-build" },
});

filho.on("exit", (codigo) => {
  restaurar();
  process.exit(codigo ?? 1);
});

process.on("SIGINT", () => {
  restaurar();
  process.exit(130);
});
