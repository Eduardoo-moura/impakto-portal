import { TelaMovimento } from "@/components/portaria/TelaMovimento";
import { obterGrade, obterMercadoriasPendentes, obterTiposVeiculo } from "@/lib/portaria/dados";
import { obterAgendamento } from "@/lib/agendamento/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";

export default async function PaginaMovimento({
  searchParams,
}: {
  searchParams: Promise<{ agendamento?: string }>;
}) {
  const { agendamento } = await searchParams;

  const [{ ehAdmin }, grade, mercadorias, tipos] = await Promise.all([
    exigirDepartamento("portaria"),
    obterGrade(),
    obterMercadoriasPendentes(),
    obterTiposVeiculo(),
  ]);

  // Veio da agenda: a entrada abre preenchida com o que o outro setor combinou.
  const visita = agendamento ? await obterAgendamento(Number(agendamento)) : null;

  return (
    <TelaMovimento
      gradeInicial={grade}
      mercadoriasIniciais={mercadorias}
      tipos={tipos.map((t) => t.nome)}
      ehAdmin={ehAdmin}
      visitaAgendada={
        visita && visita.situacao === "AGENDADO"
          ? {
              id: visita.id,
              nome: visita.visitante_nome,
              documento: visita.visitante_documento ?? "",
              celular: visita.visitante_telefone ?? "",
              empresa: visita.empresa ?? "",
              // placa nao e agendada: quem anota e o porteiro, no portao
              anfitriao: visita.anfitriao_nome ?? visita.anfitriao_login ?? null,
            }
          : null
      }
    />
  );
}
