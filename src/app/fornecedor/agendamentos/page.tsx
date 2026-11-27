import { PortalFornecedor } from "@/components/recebimento/PortalFornecedor";
import { exigirFornecedor } from "@/lib/auth/fornecedor";
import {
  obterEntregasDoFornecedor,
  obterParametros,
  resumoDeParametros,
} from "@/lib/recebimento/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meus agendamentos — Portal do fornecedor" };

export default async function PaginaPortalFornecedor({
  searchParams,
}: {
  searchParams: Promise<{ data?: string }>;
}) {
  const { fornecedor } = await exigirFornecedor();
  const { data } = await searchParams;
  const dataFiltro = data && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : undefined;
  const [entregas, parametros] = await Promise.all([
    obterEntregasDoFornecedor(fornecedor.id, dataFiltro),
    obterParametros(),
  ]);

  return (
    <PortalFornecedor
      fornecedor={fornecedor}
      abertas={entregas.abertas}
      recentes={entregas.recentes}
      dataFiltro={dataFiltro ?? null}
      regras={resumoDeParametros(parametros)}
    />
  );
}
