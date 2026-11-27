import { TelaRelatorioFornecedor } from "@/components/recebimento/TelaRelatorioFornecedor";
import { exigirFornecedor } from "@/lib/auth/fornecedor";
import { primeiroDiaDoMes } from "@/lib/portaria/datas";
import { LIMITE_RELATORIO_FORNECEDOR, obterRelatorioDoFornecedor } from "@/lib/recebimento/dados";
import type { StatusRecebimento } from "@/lib/tipos/database";

export const dynamic = "force-dynamic";
export const metadata = { title: "Relatório — Portal do fornecedor" };

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const STATUS: StatusRecebimento[] = ["AGENDADO", "PATIO", "DESCARGA", "CONCLUIDO", "CANCELADO"];

/** Ultimo dia do mes de "yyyy-MM-dd". */
function fimDoMes(dataIso: string): string {
  const [a, m] = dataIso.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}

export default async function PaginaRelatorioFornecedor({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string; status?: string }>;
}) {
  const { fornecedor } = await exigirFornecedor();
  const p = await searchParams;
  // Sem filtro, o mes corrente inteiro: inclui o que ainda esta agendado
  const inicio = primeiroDiaDoMes();
  let de = p.de && DATA.test(p.de) ? p.de : inicio;
  let ate = p.ate && DATA.test(p.ate) ? p.ate : fimDoMes(inicio);
  if (de > ate) [de, ate] = [ate, de];
  const status = STATUS.includes(p.status as StatusRecebimento) ? (p.status as StatusRecebimento) : null;

  const linhas = await obterRelatorioDoFornecedor(fornecedor.id, { de, ate, status });
  return (
    <TelaRelatorioFornecedor
      fornecedor={fornecedor}
      linhas={linhas.slice(0, LIMITE_RELATORIO_FORNECEDOR)}
      cortado={linhas.length > LIMITE_RELATORIO_FORNECEDOR}
      de={de}
      ate={ate}
      status={status}
    />
  );
}
