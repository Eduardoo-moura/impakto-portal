import { TelaControlePortaria } from "@/components/agendamento/TelaControlePortaria";
import { contarVisitasDentro, obterVisitas } from "@/lib/agendamento/dados";
import { fimExclusivo, hojeNoFuso, inicioDoDia } from "@/lib/portaria/datas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Controle de portaria — Agendamento" };

const DATA = /^\d{4}-\d{2}-\d{2}$/;

export default async function PaginaControlePortaria({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string }>;
}) {
  const p = await searchParams;
  const hoje = hojeNoFuso();
  let de = p.de && DATA.test(p.de) ? p.de : hoje;
  let ate = p.ate && DATA.test(p.ate) ? p.ate : hoje;
  if (de > ate) [de, ate] = [ate, de];

  const [visitas, dentroAgora] = await Promise.all([
    obterVisitas(inicioDoDia(de), fimExclusivo(ate)),
    contarVisitasDentro(),
  ]);
  return <TelaControlePortaria visitas={visitas} de={de} ate={ate} dentroAgora={dentroAgora} />;
}
