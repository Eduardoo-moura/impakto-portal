import { DuvidasAgendamento } from "@/components/agendamento/DuvidasAgendamento";
import { obterParametros, resumoDeParametros } from "@/lib/recebimento/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dúvidas — Portal do fornecedor" };

export default async function PaginaDuvidasFornecedor() {
  const parametros = await obterParametros();
  return <DuvidasAgendamento regras={resumoDeParametros(parametros)} />;
}
