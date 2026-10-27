import { PortalFornecedor } from "@/components/recebimento/PortalFornecedor";
import { exigirFornecedor } from "@/lib/auth/fornecedor";
import {
  obterEntregasDoFornecedor,
  obterParametros,
  resumoDeParametros,
} from "@/lib/recebimento/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meus agendamentos — Portal do fornecedor" };

export default async function PaginaPortalFornecedor() {
  const { fornecedor } = await exigirFornecedor();
  const [entregas, parametros] = await Promise.all([
    obterEntregasDoFornecedor(fornecedor.id),
    obterParametros(),
  ]);

  return (
    <PortalFornecedor
      fornecedor={fornecedor}
      abertas={entregas.abertas}
      recentes={entregas.recentes}
      regras={resumoDeParametros(parametros)}
    />
  );
}
