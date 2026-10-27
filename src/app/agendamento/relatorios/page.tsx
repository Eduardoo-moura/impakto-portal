import { TelaRelatorioVisitas } from "@/components/agendamento/TelaRelatorioVisitas";
import { obterRelatorioVisitas, type TipoRelatorioVisitas } from "@/lib/agendamento/dados";
import { hojeNoFuso } from "@/lib/portaria/datas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Relatórios — Agendamento" };

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS: TipoRelatorioVisitas[] = ["TODAS", "ENTRADAS", "NAO_COMPARECEU", "CANCELADAS"];

/**
 * Relatorio de visitas. As entregas na doca ficam no relatorio do modulo
 * Recebimento: o Agendamento nao tem o quadro que as conclui, e o relatorio
 * de entregas aqui so aparecia vazio.
 */
export default async function PaginaRelatoriosAgendamento({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string; tipo?: string }>;
}) {
  const p = await searchParams;
  const hoje = hojeNoFuso();
  let de = p.de && DATA.test(p.de) ? p.de : hoje;
  let ate = p.ate && DATA.test(p.ate) ? p.ate : hoje;
  if (de > ate) [de, ate] = [ate, de];
  const tipo = TIPOS.includes(p.tipo as TipoRelatorioVisitas) ? (p.tipo as TipoRelatorioVisitas) : "TODAS";

  const linhas = await obterRelatorioVisitas({ de, ate, tipo });
  return <TelaRelatorioVisitas linhas={linhas} de={de} ate={ate} tipo={tipo} />;
}
