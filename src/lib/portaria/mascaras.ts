/**
 * Porte direto de Portaria/Mascaras.cs (classes `Placa` e `Documento`).
 * Regras identicas as do desktop - ver PROJETO-WEB.md 4.1 e 4.2.
 */

// ---------------------------------------------------------------------------
// PLACA
// ---------------------------------------------------------------------------

export const TAMANHO_PLACA = 7;

/**
 * Validacao por posicao. E o que distingue o formato antigo (LLL9999) do
 * Mercosul (LLL9L99): so a posicao 4 aceita letra OU digito.
 */
export function caractereValidoNaPosicao(posicao: number, c: string): boolean {
  const ch = c.toUpperCase();
  const letra = ch >= "A" && ch <= "Z";
  const digito = ch >= "0" && ch <= "9";

  switch (posicao) {
    case 0:
    case 1:
    case 2:
      return letra;
    case 3:
      return digito;
    case 4:
      return letra || digito;
    case 5:
    case 6:
      return digito;
    default:
      return false;
  }
}

/** Placa.Aplicar(): descarta o que nao encaixa. Usado ao digitar e ao colar. */
export function aplicarMascaraPlaca(texto: string): string {
  let saida = "";
  for (const bruto of (texto ?? "").toUpperCase()) {
    if (saida.length >= TAMANHO_PLACA) break;
    if (caractereValidoNaPosicao(saida.length, bruto)) saida += bruto;
  }
  return saida;
}

/**
 * Placa.Normalizar(): reduz a letras e digitos maiusculos.
 * E o que permite achar os 10.172 registros gravados com espaco ("GCT 6604").
 */
export function normalizarPlaca(texto: string | null | undefined): string {
  return (texto ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** true quando o texto forma uma placa completa nos dois formatos aceitos. */
export function placaCompleta(texto: string | null | undefined): boolean {
  const p = normalizarPlaca(texto);
  if (p.length !== TAMANHO_PLACA) return false;
  return [...p].every((c, i) => caractereValidoNaPosicao(i, c));
}

/**
 * Valor a gravar: placa completa vai normalizada; qualquer outra coisa vai como
 * o porteiro digitou. A portaria precisa registrar veiculo sem placa
 * ("S/ PLACA") - manter esse comportamento (4.1).
 */
export function placaParaGravar(texto: string | null | undefined): string {
  const bruto = (texto ?? "").trim().toUpperCase();
  if (!bruto) return "";
  const mascarada = aplicarMascaraPlaca(bruto);
  return mascarada.length === TAMANHO_PLACA ? mascarada : bruto;
}

// ---------------------------------------------------------------------------
// DOCUMENTO (RG ou CPF)
// ---------------------------------------------------------------------------

export function somenteDigitos(texto: string | null | undefined): string {
  return (texto ?? "").replace(/\D/g, "");
}

export function normalizarDocumento(texto: string | null | undefined): string {
  return (texto ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** CPF tem 11 digitos; nenhum RG brasileiro passa disso. */
export const MAX_DOCUMENTO = 11;

/**
 * Mascara do campo RG/CPF: aceita digitos e o `X` final, e nada mais.
 *
 * O `X` entra porque e o digito verificador de RG em varios estados (SP entre
 * eles) - barra-lo tornaria essas pessoas irregistraveis, que e exatamente o
 * atrito que fez a caixa "E RG" ser removida do desktop em 31/08/2026.
 *
 * NAO pontua enquanto se digita, de proposito: 10.857 dos 12.826 documentos da
 * base tem 10 digitos ou menos, ou seja, sao RG - e RG nao tem formato unico
 * entre os estados. Formatar como CPF acertaria a minoria e embaralharia o
 * resto. A pontuacao existe so na exibicao, em `formatarDocumento`.
 *
 * Vale so para o que o porteiro digita. Valor vindo de consulta NAO e
 * remascarado, como no desktop - documento legado com pontuacao ou prefixo de
 * estado continua na tela como esta gravado.
 */
export function aplicarMascaraDocumento(texto: string | null | undefined): string {
  let saida = "";
  for (const bruto of (texto ?? "").toUpperCase()) {
    if (saida.length >= MAX_DOCUMENTO) break;
    if (bruto >= "0" && bruto <= "9") {
      saida += bruto;
    } else if (bruto === "X" && saida.length > 0) {
      saida += "X"; // verificador de RG: encerra o documento
      break;
    }
  }
  return saida;
}

/** Entra em conferencia so o que "parece CPF": 11 digitos e nada mais. */
export function pareceCpf(texto: string | null | undefined): boolean {
  return somenteDigitos(texto).length === 11;
}

/** Modulo 11 nos dois digitos verificadores; rejeita sequencias repetidas. */
export function cpfValido(texto: string | null | undefined): boolean {
  const n = somenteDigitos(texto);
  if (n.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(n)) return false;

  const digito = (ate: number, pesoInicial: number) => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(n[i]) * (pesoInicial - i);
    const d = 11 - (soma % 11);
    return d >= 10 ? 0 : d;
  };

  return digito(9, 10) === Number(n[9]) && digito(10, 11) === Number(n[10]);
}

export type SituacaoDocumento = "vazio" | "ok" | "conferir";

/**
 * A conferencia AVISA, nunca impede (commit 55023a6, 27/08/2026).
 * "conferir" = tem 11 digitos e nao fecha o CPF. Pode ser um RG: grava com
 * confirmacao. Ha 72 documentos legados nessa situacao - validar na leitura
 * tornaria esses registros ineditaveis.
 */
export function conferirDocumento(texto: string | null | undefined): SituacaoDocumento {
  const bruto = (texto ?? "").trim();
  if (!bruto) return "vazio";
  if (!pareceCpf(bruto)) return "ok";
  return cpfValido(bruto) ? "ok" : "conferir";
}

export const MENSAGEM_DOCUMENTO_SUSPEITO =
  "O documento informado tem 11 digitos, mas nao passa na conferencia de CPF. " +
  "Se for um RG, pode gravar assim mesmo. Gravar assim mesmo?";

// ---------------------------------------------------------------------------
// CPF (entrada da portaria)
// ---------------------------------------------------------------------------

/** 000.000.000-00 */
export const MAX_CPF_FORMATADO = 14;

/**
 * Mascara do CPF na entrada da portaria, pontuada enquanto se digita.
 *
 * A entrada passou a aceitar SOMENTE CPF (16/09/2026): o motivo de nao pontuar
 * em `aplicarMascaraDocumento` era o RG, que deixou de entrar por aqui. O
 * legado com RG continua gravado e visivel; so nao se registra entrada nova.
 */
export function aplicarMascaraCpf(texto: string | null | undefined): string {
  const n = somenteDigitos(texto).slice(0, 11);
  if (n.length <= 3) return n;
  if (n.length <= 6) return `${n.slice(0, 3)}.${n.slice(3)}`;
  if (n.length <= 9) return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6)}`;
  return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`;
}

/**
 * Situacao do CPF digitado. Ao contrario de `conferirDocumento`, aqui "invalido"
 * IMPEDE a gravacao - nao ha mais RG que justifique gravar assim mesmo.
 * "incompleto" separa quem ainda esta digitando de quem errou o CPF.
 */
export function situacaoCpf(
  texto: string | null | undefined,
): "vazio" | "ok" | "incompleto" | "invalido" {
  const n = somenteDigitos(texto);
  if (!(texto ?? "").trim()) return "vazio";
  if (n.length < 11) return "incompleto";
  return cpfValido(n) ? "ok" : "invalido";
}

/** Formata CPF para exibicao; deixa o RG intacto. */
export function formatarDocumento(texto: string | null | undefined): string {
  const bruto = (texto ?? "").trim();
  const n = somenteDigitos(bruto);
  if (n.length !== 11 || !cpfValido(n)) return bruto.toUpperCase();
  return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`;
}

// ---------------------------------------------------------------------------
// TEXTO
// ---------------------------------------------------------------------------

/** Tudo em maiusculas, como no desktop (AplicarMaiusculas). */
export function maiusculas(texto: string | null | undefined): string {
  return (texto ?? "").toUpperCase();
}

/** Normalizacao usada para comparar empresa e tipo de veiculo. */
export function normalizarTexto(texto: string | null | undefined): string {
  return (texto ?? "").replace(/\s+/g, " ").trim().toUpperCase();
}

export function formatarCelular(texto: string | null | undefined): string {
  const n = somenteDigitos(texto);
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return (texto ?? "").trim();
}

/** DDD + 9 digitos. Formatado, o campo tem 15 caracteres: (11) 98765-4321 */
export const MAX_DIGITOS_CELULAR = 11;
export const MAX_CELULAR_FORMATADO = 15;

/**
 * Mascara do celular: so digitos, com DDD e separador aplicados enquanto se
 * digita. Aqui pontuar e seguro - telefone brasileiro tem formato unico, ao
 * contrario do RG.
 */
export function aplicarMascaraCelular(texto: string | null | undefined): string {
  const n = somenteDigitos(texto).slice(0, MAX_DIGITOS_CELULAR);
  if (n.length === 0) return "";
  if (n.length <= 2) return `(${n}`;

  const ddd = n.slice(0, 2);
  // ate 10 digitos e fixo (4+4); o 11o e o 9 do celular (5+4)
  const corte = n.length <= 10 ? 6 : 7;
  const inicio = n.slice(2, corte);
  const fim = n.slice(corte);

  return `(${ddd}) ${inicio}${fim ? `-${fim}` : ""}`;
}
