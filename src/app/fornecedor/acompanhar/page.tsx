import { TelaAcompanhamento } from "@/components/recebimento/TelaAcompanhamento";
import { exigirFornecedor } from "@/lib/auth/fornecedor";
import { acompanharProtocolo } from "@/lib/recebimento/acoes";
import { ROTULO_STATUS } from "@/lib/recebimento/constantes";
import { obterEntregasDoFornecedor } from "@/lib/recebimento/dados";
import { dataCurta, horaCurta } from "@/lib/recebimento/regras";

export const dynamic = "force-dynamic";
export const metadata = { title: "Acompanhar processo — Portal do fornecedor" };

/**
 * "Acompanhar processo" do prototipo, dentro do portal: o mesmo
 * acompanhamento por protocolo da pagina publica, com os protocolos em aberto
 * do fornecedor como atalho.
 */
export default async function PaginaAcompanharFornecedor({
  searchParams,
}: {
  searchParams: Promise<{ protocolo?: string }>;
}) {
  const { fornecedor } = await exigirFornecedor();
  const { protocolo } = await searchParams;
  const [inicial, entregas] = await Promise.all([
    protocolo ? acompanharProtocolo(protocolo) : Promise.resolve(null),
    obterEntregasDoFornecedor(fornecedor.id),
  ]);

  return (
    <main className="mx-auto w-full max-w-[960px] p-4 py-10">
      <TelaAcompanhamento
        protocoloInicial={protocolo ?? ""}
        inicial={inicial?.ok ? (inicial.dados ?? null) : null}
        rota="/fornecedor/acompanhar"
        hrefNovo="/fornecedor/agendar"
        sugestoes={entregas.abertas.map((a) => ({
          protocolo: a.protocolo,
          rotulo: `${dataCurta(a.data)} ${horaCurta(a.hora)} · ${ROTULO_STATUS[a.status]}`,
        }))}
      />
    </main>
  );
}
