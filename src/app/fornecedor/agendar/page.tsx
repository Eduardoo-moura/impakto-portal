import { FluxoAgendamento } from "@/components/recebimento/FluxoAgendamento";
import { exigirFornecedor } from "@/lib/auth/fornecedor";
import { obterParametros, resumoDeParametros } from "@/lib/recebimento/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Novo agendamento — IMPAKTO" };

export default async function PaginaAgendar() {
  const { fornecedor } = await exigirFornecedor();
  const parametros = await obterParametros();

  return (
    <FluxoAgendamento
      fornecedor={fornecedor}
      parametros={parametros}
      regras={resumoDeParametros(parametros)}
      hrefAcompanhar="/fornecedor/acompanhar"
      lista={{ href: "/fornecedor/agendamentos", rotulo: "Ver meus agendamentos" }}
    />
  );
}
