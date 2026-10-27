import { QuadroRecebimento } from "@/components/recebimento/QuadroRecebimento";
import { capacidadesDaSessao, obterParametros, obterQuadro } from "@/lib/recebimento/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";

export default async function PaginaRecebimento() {
  const { sessao } = await exigirDepartamento("recebimento");
  const [quadro, parametros] = await Promise.all([obterQuadro(), obterParametros()]);

  return (
    <QuadroRecebimento
      iniciais={quadro}
      parametros={parametros}
      capacidades={capacidadesDaSessao(sessao)}
    />
  );
}
