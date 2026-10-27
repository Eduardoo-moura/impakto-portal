import { TelaFornecedores } from "@/components/recebimento/TelaFornecedores";
import {
  contarFornecedores,
  listarFornecedores,
  POR_PAGINA_FORNECEDORES,
} from "@/lib/recebimento/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fornecedores — IMPAKTO" };

type Filtro = "TODOS" | "PENDENTES" | "COM_ACESSO";

/**
 * Cadastro de fornecedores na Administracao, ao lado de Usuarios e setores:
 * o fornecedor e uma conta do portal, como o usuario interno. A tela e a mesma
 * do Recebimento; o layout de /admin ja exige administrador da plataforma, e
 * as acoes e o RLS repetem a barreira.
 */
export default async function PaginaAdminFornecedores({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filtro?: string; p?: string }>;
}) {
  const sp = await searchParams;
  const busca = (sp.q ?? "").trim();
  const filtro: Filtro =
    sp.filtro === "PENDENTES" || sp.filtro === "COM_ACESSO" ? sp.filtro : "TODOS";
  const pagina = Math.max(Number(sp.p) || 1, 1);

  const [{ linhas, total }, totais] = await Promise.all([
    listarFornecedores({ busca, filtro, pagina }),
    contarFornecedores(),
  ]);

  return (
    <TelaFornecedores
      rota="/admin/fornecedores"
      linhas={linhas}
      total={total}
      totais={totais}
      busca={busca}
      filtro={filtro}
      pagina={pagina}
      porPagina={POR_PAGINA_FORNECEDORES}
    />
  );
}
