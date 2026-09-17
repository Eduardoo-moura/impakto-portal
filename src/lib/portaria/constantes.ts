/**
 * Constantes de negocio - PROJETO-WEB.md secao 14.5.
 * Onde a web muda o valor do desktop, o comentario diz por que.
 */

/** Grade mostra os sem-saida dos ultimos N dias (DiasPendenciasNaGrade). */
export const DIAS_PENDENCIA_NA_GRADE = 3;

/** Lista de mercadorias (DiasNaLista). Campo "Dias" da tela abre com este valor. */
export const DIAS_NA_LISTA_MERCADORIA = 2;

/** Visualizador de auditoria abre com os ultimos N dias (DiasIniciais). */
export const DIAS_INICIAIS_AUDITORIA = 7;

/**
 * Maximo de ajudantes por entrada.
 *
 * O desktop tinha MaxAjudantes = 5 por causa das colunas CPFAJUDANTE2..5 -
 * um limite tecnico. Aqui e regra de negocio, decidida pela operacao: o
 * modelo continua sendo colecao (`portaria_acesso_acompanhante`), entao um
 * sexto so depende de mudar este numero, sem migration nenhuma.
 *
 * Vale na tela E na Server Action - o cliente nunca e a unica barreira.
 */
export const MAX_ACOMPANHANTES = 5;

/** Desktop aceitava 4 caracteres. PROJETO-WEB 4.9: subir para 8. */
export const SENHA_MINIMA = 8;

/** Fuso da portaria. Toda comparacao de "hoje" passa por aqui (4.5). */
export const FUSO_PORTARIA = process.env.NEXT_PUBLIC_FUSO_PORTARIA || "America/Sao_Paulo";

/** Dominio usado para transformar o login curto em e-mail do Supabase Auth. */
export const DOMINIO_LOGIN =
  process.env.NEXT_PUBLIC_DOMINIO_LOGIN || "portaria.impakto.local";

/** Bucket privado das fotos: `mercadorias/<id>/` e `pessoas/<id>/`. */
export const BUCKET_FOTOS = "portaria-fotos";

/** Maior lado da foto depois da compressao, e a qualidade do WebP (0 a 1). */
export const FOTO_LADO_MAXIMO = 1600;
export const FOTO_QUALIDADE = 0.8;

/** Cores com significado operacional (14.5). */
export const CORES = {
  pendenciaAntigaFundo: "#FFF2CC",
  pendenciaAntigaTexto: "#7C5E00",
  entregueFundo: "#C6EFCE",
  entregueTexto: "#006100",
  invalidoFundo: "#FFCDCD",
} as const;

export const OPCOES_SIM_NAO = [
  { valor: "", rotulo: "(NAO INFORMADO)" },
  { valor: "SIM", rotulo: "SIM" },
  { valor: "NAO", rotulo: "NAO" },
] as const;

/**
 * Campos disponiveis no relatorio personalizado. A lista e fixa no servidor -
 * nunca montar consulta com nome de coluna vindo do request (PROJETO-WEB 8).
 */
export const CAMPOS_RELATORIO_ACESSO = [
  { chave: "entrada_em", rotulo: "ENTRADA", coluna: "entrada_em", largura: 34 },
  { chave: "saida_em", rotulo: "SAIDA", coluna: "saida_em", largura: 34 },
  { chave: "nome", rotulo: "MOTORISTA", coluna: "nome_snapshot", largura: 50 },
  { chave: "documento", rotulo: "CPF", coluna: "documento_snapshot", largura: 34 },
  { chave: "celular", rotulo: "CELULAR", coluna: "celular_snapshot", largura: 30 },
  { chave: "placa", rotulo: "PLACA", coluna: "placa_snapshot", largura: 26 },
  { chave: "tipo_veiculo", rotulo: "TIPO VEICULO", coluna: "tipo_veiculo_snapshot", largura: 32 },
  { chave: "empresa", rotulo: "EMPRESA", coluna: "empresa_snapshot", largura: 55 },
  { chave: "prestador", rotulo: "PRESTADOR", coluna: "prestador", largura: 24 },
  { chave: "agregado", rotulo: "AGREGADO", coluna: "agregado", largura: 24 },
  { chave: "acompanhantes", rotulo: "AJUDANTES", coluna: "acompanhantes", largura: 55 },
  { chave: "usuario_entrada", rotulo: "PORTEIRO ENTRADA", coluna: "usuario_entrada_login", largura: 34 },
  { chave: "permanencia", rotulo: "PERMANENCIA", coluna: "permanencia", largura: 28 },
] as const;

export type ChaveCampoRelatorio = (typeof CAMPOS_RELATORIO_ACESSO)[number]["chave"];

export const CAMPOS_RELATORIO_MERCADORIA = [
  { chave: "chegada_em", rotulo: "CHEGADA", coluna: "chegada_em", largura: 34 },
  { chave: "destinatario", rotulo: "DESTINATARIO", coluna: "destinatario", largura: 55 },
  { chave: "empresa", rotulo: "EMPRESA", coluna: "empresa_snapshot", largura: 50 },
  { chave: "entregador", rotulo: "ENTREGADOR", coluna: "entregador", largura: 45 },
  { chave: "recebedor", rotulo: "RECEBIDO POR", coluna: "recebedor", largura: 40 },
  { chave: "entregue_em", rotulo: "ENTREGUE EM", coluna: "entregue_em", largura: 34 },
  { chave: "retirado_por", rotulo: "RETIRADO POR", coluna: "retirado_por", largura: 45 },
  { chave: "usuario_entrega", rotulo: "LIBERADA POR", coluna: "usuario_entrega_login", largura: 34 },
] as const;

export type ChaveCampoMercadoria = (typeof CAMPOS_RELATORIO_MERCADORIA)[number]["chave"];

/** Acima disto o PDF vira paisagem (Frm_relatorio_personalizado). */
export const COLUNAS_PARA_PAISAGEM = 6;
