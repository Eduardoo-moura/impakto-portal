import { InicioAgendamento } from "@/components/agendamento/InicioAgendamento";
import { obterParametros, resumoDeParametros } from "@/lib/recebimento/dados";

export const dynamic = "force-dynamic";

/** Entrada do portal do fornecedor: a "Inicio" do prototipo de agendamento. */
export default async function PaginaInicioFornecedor() {
  const parametros = await obterParametros();

  return (
    <InicioAgendamento
      regras={resumoDeParametros(parametros)}
      hrefAgendar="/fornecedor/agendar"
      hrefAcompanhar="/fornecedor/acompanhar"
      hrefDuvidas="/fornecedor/duvidas"
    />
  );
}
