import { TelaAgendamento } from "@/components/agendamento/TelaAgendamento";
import { obterMeusAgendamentos } from "@/lib/agendamento/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";

export default async function PaginaAgendamento() {
  const { sessao } = await exigirDepartamento("agendamento");

  // quem cuida da agenda (ou opera o portao) enxerga tudo; os demais, o seu
  const podeVerTudo =
    !!sessao.perfil?.is_platform_admin ||
    sessao.departamentos.some((d) => d.slug === "agendamento" || d.slug === "portaria");

  const lista = await obterMeusAgendamentos({ somenteMeus: !podeVerTudo });

  return <TelaAgendamento iniciais={lista} podeVerTudo={podeVerTudo} />;
}
