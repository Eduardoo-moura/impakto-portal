import { redirect } from "next/navigation";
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
export const metadata = { title: "Fornecedores — Recebimento" };

export default async function PaginaFornecedores({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { ehAdmin } = await exigirDepartamento("recebimento");
  if (!ehAdmin) redirect("/recebimento");

  const filtros = lerFiltrosFornecedores(await searchParams);
  const [{ linhas, total }, totais, opcoes] = await Promise.all([
    listarFornecedores(filtros),
    contarFornecedores(),
    obterOpcoesFornecedores(),
  ]);

  return (
    <TelaFornecedores
      rota="/recebimento/fornecedores"
      linhas={linhas}
      total={total}
      totais={totais}
      filtros={filtros}
      opcoes={opcoes}
      porPagina={POR_PAGINA_FORNECEDORES}
    />
  );
}
