import { TelaRelatorioRecebimento } from "@/components/recebimento/TelaRelatorioRecebimento";
import { obterRelatorio, type TipoRelatorio } from "@/lib/recebimento/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";
import { hojeNoFuso } from "@/lib/portaria/datas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Relatórios — Recebimento" };

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS: TipoRelatorio[] = ["ENTRADAS", "MANUAIS", "TODOS"];

export default async function PaginaRelatoriosRecebimento({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string; tipo?: string }>;
}) {
  await exigirDepartamento("recebimento");
  const p = await searchParams;
  const hoje = hojeNoFuso();
  let de = p.de && DATA.test(p.de) ? p.de : hoje;
  let ate = p.ate && DATA.test(p.ate) ? p.ate : hoje;
  // 10.1: "De" depois de "Ate" inverte
  if (de > ate) [de, ate] = [ate, de];
  const tipo = TIPOS.includes(p.tipo as TipoRelatorio) ? (p.tipo as TipoRelatorio) : "ENTRADAS";

  const linhas = await obterRelatorio({ de, ate, tipo });
  return <TelaRelatorioRecebimento linhas={linhas} de={de} ate={ate} tipo={tipo} />;
}
