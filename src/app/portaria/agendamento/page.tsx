import { TelaAgendaPortaria } from "@/components/portaria/TelaAgendaPortaria";
import { obterAgenda } from "@/lib/agendamento/dados";
import { obterTiposVeiculo } from "@/lib/portaria/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agendamento — Portaria" };

/** Janela padrao: hoje. O SQL soma a isso os atrasados ainda em aberto. */
const DIAS_PADRAO = 1;

export default async function PaginaAgendaPortaria({
  searchParams,
}: {
  searchParams: Promise<{ dias?: string }>;
}) {
  const { ehAdmin } = await exigirDepartamento("portaria");
  const { dias } = await searchParams;
  const janela = Math.min(Math.max(Number(dias) || DIAS_PADRAO, 1), 30);
  const [agenda, tipos] = await Promise.all([obterAgenda(janela), obterTiposVeiculo()]);

  return (
    <TelaAgendaPortaria
      iniciais={agenda}
      dias={janela}
      tipos={tipos.map((t) => t.nome)}
      ehAdmin={ehAdmin}
    />
  );
}
