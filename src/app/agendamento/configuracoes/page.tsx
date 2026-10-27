import { AcessoRestrito } from "@/components/agendamento/AcessoRestrito";
import { TelaConfiguracoes } from "@/components/recebimento/TelaConfiguracoes";
import { obterParametros } from "@/lib/recebimento/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";
export const metadata = { title: "Configurações — Agendamento" };

export default async function PaginaConfiguracoesAgendamento() {
  const { ehAdmin } = await exigirDepartamento("agendamento");
  if (!ehAdmin) {
    return (
      <AcessoRestrito>
        Configurações é do administrador (nível 1): horário, vagas na doca e datas sem recebimento
        valem para todo mundo.
      </AcessoRestrito>
    );
  }

  const parametros = await obterParametros({ incluirInativos: true });
  return <TelaConfiguracoes parametros={parametros} comTiposVeiculo={false} />;
}
