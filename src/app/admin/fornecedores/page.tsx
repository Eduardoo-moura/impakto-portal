import { TelaFornecedores } from "@/components/recebimento/TelaFornecedores";
import {
  contarFornecedores,
  listarFornecedores,
  obterOpcoesFornecedores,
  POR_PAGINA_FORNECEDORES,
} from "@/lib/recebimento/dados";
import { lerFiltrosFornecedores } from "@/lib/recebimento/filtrosFornecedores";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fornecedores — IMPAKTO" };

/**
 * Cadastro de fornecedores na Administracao, ao lado de Usuarios e setores:
 * o fornecedor e uma conta do portal, como o usuario interno. A tela e a mesma
 * do Recebimento; o layout de /admin ja exige administrador da plataforma, e
 * as acoes e o RLS repetem a barreira.
 */
export default async function PaginaAdminFornecedores({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const filtros = lerFiltrosFornecedores(await searchParams);
  const [{ linhas, total }, totais, opcoes] = await Promise.all([
    listarFornecedores(filtros),
    contarFornecedores(),
    obterOpcoesFornecedores(),
  ]);

  return (
    <TelaFornecedores
      rota="/admin/fornecedores"
      linhas={linhas}
      total={total}
      totais={totais}
      filtros={filtros}
      opcoes={opcoes}
      porPagina={POR_PAGINA_FORNECEDORES}
    />
  );
}
