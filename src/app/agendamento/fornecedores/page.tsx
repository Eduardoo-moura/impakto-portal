import { AcessoRestrito } from "@/components/agendamento/AcessoRestrito";
import { TelaFornecedores } from "@/components/recebimento/TelaFornecedores";
import {
  contarFornecedores,
  listarFornecedores,
  obterOpcoesFornecedores,
  POR_PAGINA_FORNECEDORES,
} from "@/lib/recebimento/dados";
import { lerFiltrosFornecedores } from "@/lib/recebimento/filtrosFornecedores";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fornecedores — Agendamento" };

export default async function PaginaFornecedoresAgendamento({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { ehAdmin } = await exigirDepartamento("agendamento");
  if (!ehAdmin) {
    return (
      <AcessoRestrito>
        Fornecedores é do administrador (nível 1). Fale com ele se precisar gerar ou trocar o acesso de
        um fornecedor.
      </AcessoRestrito>
    );
  }

  const filtros = lerFiltrosFornecedores(await searchParams);
  const [{ linhas, total }, totais, opcoes] = await Promise.all([
    listarFornecedores(filtros),
    contarFornecedores(),
    obterOpcoesFornecedores(),
  ]);

  return (
    <TelaFornecedores
      rota="/agendamento/fornecedores"
      linhas={linhas}
      total={total}
      totais={totais}
      filtros={filtros}
      opcoes={opcoes}
      porPagina={POR_PAGINA_FORNECEDORES}
    />
  );
}
