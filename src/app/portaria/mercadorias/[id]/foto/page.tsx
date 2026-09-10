import { notFound } from "next/navigation";
import Link from "next/link";
import { exigirDepartamento } from "@/lib/auth/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { GaleriaFotos } from "@/components/portaria/GaleriaFotos";
import { Cartao } from "@/components/ui/Cartao";
import { formatarDataHora } from "@/lib/portaria/datas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Foto do pacote — Portaria" };

/**
 * Pagina que o QR do balcao abre no celular. Enxuta de proposito: quem chega
 * aqui ja sabe o que veio fazer, e esta de pe, com o pacote na mao.
 */
export default async function PaginaFotoMercadoria({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await exigirDepartamento("portaria");
  const { id } = await params;
  const mercadoriaId = Number(id);
  if (!Number.isFinite(mercadoriaId)) notFound();

  const supabase = await supabaseServidor();
  const { data: mercadoria } = await supabase
    .from("portaria_mercadoria")
    .select("id, destinatario, empresa_snapshot, entregador, chegada_em")
    .eq("id", mercadoriaId)
    .maybeSingle();

  if (!mercadoria) notFound();

  return (
    <main className="mx-auto w-full max-w-md p-4">
      <Cartao titulo="Foto do pacote">
        <div className="mb-4 rounded-md border border-borda bg-superficie-2 p-3">
          <p className="text-lg font-bold text-texto">{mercadoria.destinatario}</p>
          <p className="text-sm text-texto-2">
            {mercadoria.empresa_snapshot || "sem empresa"}
            {mercadoria.entregador ? ` · ${mercadoria.entregador}` : ""}
          </p>
          <p className="mt-1 text-xs text-texto-suave">
            Chegada {formatarDataHora(mercadoria.chegada_em)} · registro #{mercadoria.id}
          </p>
        </div>

        <GaleriaFotos
          mercadoriaId={mercadoriaId}
          permitirEnvio
          permitirExcluir
          colunas="grid-cols-3"
        />

        <Link
          href="/portaria/mercadorias"
          className="mt-5 inline-block text-sm font-semibold text-marca-link hover:underline"
        >
          ← Voltar às mercadorias
        </Link>
      </Cartao>
    </main>
  );
}
