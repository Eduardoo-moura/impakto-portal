/**
 * CNPJ (e CPF de fornecedor pessoa fisica). O fornecedor entra no portal pelo
 * CNPJ do cadastro do ERP; a coluna "CNPJ/CPF" do rel061 traz os dois.
 *
 * D-21 da especificacao: o prototipo aceitava qualquer texto. Aqui o digito
 * verificador e conferido na tela E na Server Action.
 */
import { cpfValido, somenteDigitos } from "@/lib/portaria/mascaras";

export const MAX_CNPJ_FORMATADO = 18;

export function cnpjValido(texto: string | null | undefined): boolean {
  const n = somenteDigitos(texto);
  if (n.length !== 14 || /^(\d)\1{13}$/.test(n)) return false;

  const digito = (base: string) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = [...base].reduce((acc, c, i) => acc + Number(c) * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const d1 = digito(n.slice(0, 12));
  const d2 = digito(n.slice(0, 12) + d1);
  return n.endsWith(`${d1}${d2}`);
}

/** CNPJ ou CPF validos - o login do fornecedor aceita os dois. */
export function documentoFornecedorValido(texto: string | null | undefined): boolean {
  const n = somenteDigitos(texto);
  return n.length === 14 ? cnpjValido(n) : n.length === 11 ? cpfValido(n) : false;
}

/**
 * Mascara de CNPJ enquanto digita. O CPF de pessoa fisica passa pela mesma
 * mascara: o que vale na comparacao sao so os digitos.
 */
export function aplicarMascaraCnpj(texto: string | null | undefined): string {
  const n = somenteDigitos(texto).slice(0, 14);
  if (n.length <= 2) return n;
  if (n.length <= 5) return `${n.slice(0, 2)}.${n.slice(2)}`;
  if (n.length <= 8) return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5)}`;
  if (n.length <= 12) return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8)}`;
  return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`;
}

export function formatarCnpj(texto: string | null | undefined, vazio = "—"): string {
  const n = somenteDigitos(texto);
  if (n.length === 14) {
    return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`;
  }
  if (n.length === 11) return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`;
  return (texto ?? "").trim() || vazio;
}
