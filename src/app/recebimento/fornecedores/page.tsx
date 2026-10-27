import { redirect } from "next/navigation";
import { TelaFornecedores } from "@/components/recebimento/TelaFornecedores";
import {
  contarFornecedores,
  listarFornecedores,
  POR_PAGINA_FORNECEDORES,
} from "@/lib/recebimento/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fornecedores — Recebimento" };

type Filtro = "TODOS" | "PENDENTES" | "COM_ACESSO";

export default async function PaginaFornecedores({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filtro?: string; p?: string }>;
}) {
  const { ehAdmin } = await exigirDepartamento("recebimento");
  if (!ehAdmin) redirect("/recebimento");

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
      rota="/recebimento/fornecedores"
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
