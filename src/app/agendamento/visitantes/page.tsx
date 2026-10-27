import { TelaVisitantes } from "@/components/agendamento/TelaVisitantes";
import { obterVisitas } from "@/lib/agendamento/dados";
import { hojeNoFuso, inicioDoDia } from "@/lib/portaria/datas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Visitantes — Agendamento" };

export default async function PaginaVisitantes({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { mes } = await searchParams;
  const base = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : hojeNoFuso().slice(0, 7);
  const [ano, m] = base.split("-").map(Number);
  const proximo = m === 12 ? `${ano + 1}-01` : `${ano}-${String(m + 1).padStart(2, "0")}`;

  const visitas = await obterVisitas(inicioDoDia(`${base}-01`), inicioDoDia(`${proximo}-01`));
  return <TelaVisitantes visitas={visitas} ano={ano} mes={m} />;
}
