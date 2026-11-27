/**
 * Constantes e textos fixos do Recebimento - secoes 7 e 12 da
 * ESPECIFICACAO-MIGRACAO.md. Os parametros que mudam (horario, vagas,
 * duracoes, ajudantes) NAO moram aqui: vem de `recebimento_config` e
 * `recebimento_tipo_veiculo`, configuraveis na tela.
 */
import { DOMINIO_LOGIN } from "@/lib/portaria/constantes";
import type { StatusRecebimento } from "@/lib/tipos/database";

/**
 * O fornecedor e usuario do Supabase Auth com e-mail sintetico, derivado do
 * CNPJ. Subdominio proprio para nunca colidir com o `login@DOMINIO_LOGIN` de
 * um usuario interno.
 */
export const DOMINIO_FORNECEDOR = `fornecedor.${DOMINIO_LOGIN}`;

export function emailDoFornecedor(cnpjDigitos: string): string {
  return `${cnpjDigitos}@${DOMINIO_FORNECEDOR}`;
}

/** Sem ambiguos (0/O, 1/l/I) - a senha e ditada por telefone (6.12). */
export const ALFABETO_SENHA = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
export const TAMANHO_SENHA_FORNECEDOR = 8;

/** Numero do WhatsApp do recebimento (so digitos, com DDI). Vazio = sem botao. */
export const WHATSAPP_RECEBIMENTO = (process.env.NEXT_PUBLIC_WHATSAPP_RECEBIMENTO ?? "").replace(
  /\D/g,
  "",
);

/** Intervalo do acompanhamento publico, que nao tem Realtime (anon). */
export const INTERVALO_ACOMPANHAMENTO_MS = 5_000;

/** Rede de seguranca do Realtime, como na portaria. */
export const INTERVALO_SEGURANCA_MS = 120_000;

export const COLUNAS: ReadonlyArray<{ status: Exclude<StatusRecebimento, "CANCELADO">; rotulo: string }> =
  [
    { status: "AGENDADO", rotulo: "Agendado" },
    { status: "PATIO", rotulo: "Aguardando no pátio" },
    { status: "DESCARGA", rotulo: "Descarregando" },
    { status: "CONCLUIDO", rotulo: "Concluído" },
  ];

/** D-19: um rotulo so por status, em toda tela. */
export const ROTULO_STATUS: Record<StatusRecebimento, string> = {
  AGENDADO: "Agendado",
  PATIO: "Aguardando no pátio",
  DESCARGA: "Descarregando",
  CONCLUIDO: "Concluído",
  CANCELADO: "Cancelado",
};

/** Motivo que recebimento_expirar grava ao cancelar quem nao fez check-in. */
export const MOTIVO_NAO_COMPARECEU = "NAO COMPARECEU";

/** Cores por token - nada de cor fixa em componente. */
export const CLASSE_STATUS: Record<StatusRecebimento, string> = {
  AGENDADO: "bg-marca-tenue text-marca-contraste",
  PATIO: "bg-atencao-tenue text-atencao-texto",
  DESCARGA: "bg-superficie-4 text-texto",
  CONCLUIDO: "bg-ok-tenue text-ok-texto",
  CANCELADO: "bg-erro-tenue text-erro-texto",
};

/** Linha do tempo do acompanhamento (7.1). */
export const ETAPAS: ReadonlyArray<{
  status: Exclude<StatusRecebimento, "CANCELADO">;
  titulo: string;
  descricao: (a: { hora: string; ajudantes: number }) => string;
}> = [
  {
    status: "AGENDADO",
    titulo: "Agendamento confirmado",
    descricao: (a) => `Horário reservado: ${a.hora}.`,
  },
  {
    status: "PATIO",
    titulo: "Aguardando no pátio",
    descricao: () => "Motorista e ajudantes com EPI conferidos.",
  },
  {
    status: "DESCARGA",
    titulo: "Em descarga na doca",
    descricao: (a) =>
      `Equipe de ${a.ajudantes} ${a.ajudantes === 1 ? "ajudante" : "ajudantes"} realizando a conferência dos volumes.`,
  },
  {
    status: "CONCLUIDO",
    titulo: "Entrega concluída",
    descricao: () => "Volumes conferidos, nota fiscal assinada e liberação do veículo.",
  },
];

export const ORDEM_STATUS: Record<StatusRecebimento, number> = {
  AGENDADO: 0,
  PATIO: 1,
  DESCARGA: 2,
  CONCLUIDO: 3,
  CANCELADO: -1,
};

export const ROTULO_MOTIVO_SLOT: Record<string, string> = {
  FECHADO: "Fechado",
  BLOQUEADO: "Sem recebimento",
  ANTECEDENCIA: "Antecedência",
  PASSADO: "Já passou",
  LIMITE: "Limite do dia",
  LOTADO: "Lotado",
};

// ---------------------------------------------------------------------------
// Textos institucionais (12)
// ---------------------------------------------------------------------------

export const AVISO_AJUDANTES =
  "Os ajudantes são de responsabilidade do fornecedor/transportadora — a Impakto não disponibiliza mão de obra para a descarga.";

export const AVISO_AJUDANTES_LOCAL =
  "A disponibilidade de ajudantes prestadores de serviço no local é limitada, e contratar na hora pode atrasar a entrega.";

export const AVISO_PONTUALIDADE =
  "Fique atento ao horário agendado. A pontualidade do motorista garante que a doca e o horário reservados para sua descarga continuem disponíveis — atrasos podem gerar reagendamento.";

export const AVISO_CANCELAMENTO_AUTOMATICO =
  "Agendamentos não retirados até o horário marcado (com a tolerância da portaria) são cancelados automaticamente e somem desta lista — será necessário um novo agendamento.";

export const TEXTO_ACEITE_EPI =
  "Confirmo que o motorista e os ajudantes estarão utilizando bota, camiseta e calça, e que faremos o possível para cumprir rigorosamente o horário agendado.";

export const EPI_OBRIGATORIO = ["Bota", "Camiseta", "Calça"] as const;

export const GUIA_OBRIGATORIO = [
  "Usar crachá de identificação.",
  "Circular somente pelos locais indicados e sinalizados; atravessar somente pela faixa de segurança.",
  "Atenção à circulação de veículos.",
  "Observar sempre o limite de velocidade máxima permitida (10 km/h).",
  "Utilizar EPIs nas áreas de logística (calçado de segurança e capacete).",
] as const;

export const GUIA_PROIBIDO = [
  "Usar calçados abertos (sandálias, sapatilhas, chinelos) na plataforma logística.",
  "Usar bermudas e regatas.",
  "Usar fones de ouvido na plataforma logística.",
  "Correr.",
  "Fumar na plataforma logística.",
  "Atender celular na plataforma logística.",
] as const;

export const MENSAGEM_WHATSAPP = {
  agendamento: "Olá, preciso de ajuda com o agendamento de entrega na Impakto.",
  duvidas: "Olá, tenho uma dúvida sobre o agendamento de entrega na Impakto.",
  acompanhamento: "Olá, preciso de ajuda com o acompanhamento da minha entrega na Impakto.",
} as const;
