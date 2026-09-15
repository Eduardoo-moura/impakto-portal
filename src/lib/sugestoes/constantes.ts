import type { SituacaoSugestao } from "@/lib/tipos/database";

/** Iguais aos CHECK da tabela `sugestao` (0014): a tela avisa antes do banco recusar. */
export const TEXTO_MINIMO_SUGESTAO = 10;
export const TEXTO_MAXIMO_SUGESTAO = 2000;

export const SITUACOES_SUGESTAO: ReadonlyArray<{ valor: SituacaoSugestao; rotulo: string }> = [
  { valor: "NOVA", rotulo: "Nova" },
  { valor: "EM_ANALISE", rotulo: "Em analise" },
  { valor: "FEITA", rotulo: "Feita" },
  { valor: "RECUSADA", rotulo: "Recusada" },
];

export const CLASSE_SITUACAO: Record<SituacaoSugestao, string> = {
  NOVA: "bg-marca-tenue text-marca-contraste",
  EM_ANALISE: "bg-atencao-tenue text-atencao-texto",
  FEITA: "bg-ok-tenue text-ok-texto",
  RECUSADA: "bg-erro-tenue text-erro-texto",
};

export function rotuloSituacao(situacao: SituacaoSugestao): string {
  return SITUACOES_SUGESTAO.find((s) => s.valor === situacao)?.rotulo ?? situacao;
}
