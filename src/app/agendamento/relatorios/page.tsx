import { TelaRelatorioRecebimento } from "@/components/recebimento/TelaRelatorioRecebimento";
import { obterRelatorio, type TipoRelatorio } from "@/lib/recebimento/dados";
import { hojeNoFuso } from "@/lib/portaria/datas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Relatórios — Agendamento" };

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS: TipoRelatorio[] = ["ENTRADAS", "MANUAIS", "TODOS"];

/** Relatorio de entradas e de agendamentos manuais do prototipo, numa aba so. */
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
  const tipo = TIPOS.includes(p.tipo as TipoRelatorio) ? (p.tipo as TipoRelatorio) : "ENTRADAS";

  const linhas = await obterRelatorio({ de, ate, tipo });
  return (
    <TelaRelatorioRecebimento
      rota="/agendamento/relatorios"
      linhas={linhas}
      de={de}
      ate={ate}
      tipo={tipo}
    />
  );
}
