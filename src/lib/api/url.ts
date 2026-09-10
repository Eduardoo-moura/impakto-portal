import { headers } from "next/headers";

/**
 * Endereco publico da aplicacao, para montar os exemplos de curl da tela de
 * API. Sai dos cabecalhos da propria requisicao, entao acerta em local,
 * homologacao e producao sem variavel de ambiente extra.
 */
export async function urlBase(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const protocolo = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocolo}://${host}`;
}
