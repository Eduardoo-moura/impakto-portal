type Resumo = { entradas_hoje: number; dentro_agora: number; mercadorias_pendentes: number };

const plural = (n: number, singular: string, pluralForma: string) =>
  n === 1 ? singular : pluralForma;

/**
 * Resumo do turno na linha de status da BarraSuperior, mostrado tambem apos a
 * troca de usuario.
 */
export function ResumoPortaria({ resumo }: { resumo: Resumo }) {
  return (
    <>
      <span>
        Hoje: <strong className="font-bold text-texto tabular">{resumo.entradas_hoje}</strong>{" "}
        {plural(resumo.entradas_hoje, "entrada", "entradas")}
      </span>
      <span aria-hidden="true">·</span>
      <span>
        <strong className="font-bold text-texto tabular">{resumo.dentro_agora}</strong> dentro
        agora
      </span>
      <span aria-hidden="true">·</span>
      <span>
        <strong className="font-bold text-resumo-mercadoria tabular">
          {resumo.mercadorias_pendentes}
        </strong>{" "}
        {plural(resumo.mercadorias_pendentes, "mercadoria", "mercadorias")} na portaria
      </span>
    </>
  );
}
