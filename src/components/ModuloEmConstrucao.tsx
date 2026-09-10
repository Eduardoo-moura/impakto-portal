import Link from "next/link";
import { BarraSuperior } from "@/components/BarraSuperior";
import { Cartao } from "@/components/ui/Cartao";
import { exigirDepartamento, nomeExibicao } from "@/lib/auth/sessao";
import { BotaoApiRest } from "@/components/admin/BotaoApiRest";
import { recursosDoModulo } from "@/lib/api/catalogo";
import { urlBase } from "@/lib/api/url";

/**
 * Esqueleto de modulo ainda nao implementado. Existe para que a autorizacao
 * por departamento (rota + RLS) ja esteja de pe antes da funcionalidade -
 * o portal so mostra o que o usuario pode ver, e a URL direta tambem barra.
 */
export async function ModuloEmConstrucao({ slug }: { slug: string }) {
  const { sessao, departamento, ehAdmin } = await exigirDepartamento(slug);
  const base = await urlBase();

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo={departamento.name}
        usuario={nomeExibicao(sessao)}
        ehAdmin={ehAdmin}
        acoes={
          sessao.perfil?.is_platform_admin ? (
            <BotaoApiRest
              moduloSlug={departamento.slug}
              moduloNome={departamento.name}
              recursos={recursosDoModulo(departamento.slug)}
              baseUrl={base}
            />
          ) : null
        }
      />
      <main className="mx-auto w-full max-w-3xl px-4 py-10">
        <Cartao titulo={`Modulo ${departamento.name}`}>
          <p className="text-sm leading-relaxed text-texto-2">
            Este modulo ainda nao foi implementado. A ordem de entrega esta na fase 6 do
            <code className="mx-1 rounded bg-superficie-3 px-1">PROMPT_MIGRACAO_VERCEL_SUPABASE.md</code>
            : Compras, RH, TI, Financeiro, Estoque e Agendamento, depois da Portaria.
          </p>
          <p className="mt-3 text-sm text-texto-2">{departamento.description}</p>
          <Link
            href="/portal"
            className="mt-5 inline-block text-sm font-semibold text-marca-link hover:underline"
          >
            ← Voltar ao portal
          </Link>
        </Cartao>
      </main>
    </div>
  );
}
