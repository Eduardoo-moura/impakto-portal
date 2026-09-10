"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/client";
import { formatarDataHora } from "@/lib/portaria/datas";
import { beep } from "@/lib/portaria/som";

interface Aviso {
  chave: string;
  tipo: "MERCADORIA" | "AGENDAMENTO";
  titulo: string;
  detalhe: string;
  rodape: string;
  href: string;
}

/** Some sozinho depois disto; o porteiro nao pode ficar caçando "fechar". */
const DURACAO_MS = 15_000;

/**
 * Pop-up de novidade na portaria.
 *
 * O porteiro nao fica olhando a lista: quando outro setor agenda uma visita, ou
 * quando uma mercadoria e registrada em outro posto, ele precisa saber sem
 * recarregar nada. Chega por Realtime, aparece no canto e some sozinho.
 *
 * Duas escolhas deliberadas:
 *
 * - **Nao avisa do que voce mesmo fez.** Registrar uma encomenda e ver um
 *   pop-up dizendo "nova encomenda" e ruido, e ruido treina o olho a ignorar.
 * - **Beep curto.** O mesmo som da mascara de placa. A tela do balcao costuma
 *   estar de lado enquanto o porteiro atende no portao.
 */
export function AvisosTempoReal({
  meuUserId,
  meuLogin,
}: {
  meuUserId: string;
  meuLogin: string | null;
}) {
  const supabase = supabaseNavegador();
  const router = useRouter();
  const [avisos, setAvisos] = useState<Aviso[]>([]);

  useEffect(() => {
    const mostrar = (aviso: Aviso) => {
      setAvisos((atuais) => [aviso, ...atuais].slice(0, 4));
      beep(90, 880);
      // a lista da tela de tras tambem precisa refletir a novidade
      router.refresh();
      window.setTimeout(
        () => setAvisos((atuais) => atuais.filter((a) => a.chave !== aviso.chave)),
        DURACAO_MS,
      );
    };

    const canal = supabase
      .channel("portaria-avisos")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "portaria_mercadoria" },
        ({ new: linha }) => {
          const m = linha as {
            id: number;
            destinatario: string;
            empresa_snapshot: string | null;
            chegada_em: string;
            usuario_registro_id: string | null;
          };
          if (m.usuario_registro_id === meuUserId) return; // foi voce
          mostrar({
            chave: `merc-${m.id}`,
            tipo: "MERCADORIA",
            titulo: "Nova mercadoria na portaria",
            detalhe: m.destinatario,
            rodape: m.empresa_snapshot ?? formatarDataHora(m.chegada_em),
            href: "/portaria/mercadorias",
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "agendamento" },
        ({ new: linha }) => {
          const a = linha as {
            id: number;
            visitante_nome: string;
            empresa: string | null;
            previsto_em: string;
            criado_por: string | null;
            anfitriao_nome: string | null;
          };
          if (a.criado_por === meuUserId) return;
          mostrar({
            chave: `agend-${a.id}`,
            tipo: "AGENDAMENTO",
            titulo: "Visita agendada",
            detalhe: a.visitante_nome,
            rodape: `${formatarDataHora(a.previsto_em)}${
              a.anfitriao_nome ? ` · ${a.anfitriao_nome}` : ""
            }`,
            href: "/portaria/agendamento",
          });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [supabase, meuUserId, meuLogin, router]);

  if (avisos.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="sem-impressao pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {avisos.map((a) => (
        <Link
          key={a.chave}
          href={a.href}
          onClick={() => setAvisos((atuais) => atuais.filter((x) => x.chave !== a.chave))}
          className={`pointer-events-auto block rounded-lg border-l-4 bg-superficie p-3 shadow-lg transition hover:shadow-xl ${
            a.tipo === "MERCADORIA"
              ? "border-l-ok-texto"
              : "border-l-marca-500"
          } border-y border-r border-borda`}
        >
          <span className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              {a.titulo}
            </span>
            <button
              type="button"
              aria-label="Dispensar"
              onClick={(e) => {
                e.preventDefault();
                setAvisos((atuais) => atuais.filter((x) => x.chave !== a.chave));
              }}
              className="-mt-1 rounded px-1 text-texto-fraco hover:bg-superficie-3"
            >
              ✕
            </button>
          </span>
          <span className="mt-0.5 block truncate text-base font-bold text-texto">
            {a.detalhe}
          </span>
          <span className="block truncate text-xs text-texto-suave">{a.rodape}</span>
        </Link>
      ))}
    </div>
  );
}
