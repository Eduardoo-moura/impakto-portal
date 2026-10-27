"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EntradaVisita } from "@/lib/agendamento/dados";
import { formatarDataHora, formatarHora, hojeNoFuso } from "@/lib/portaria/datas";
import { beep } from "@/lib/portaria/som";
import { dataEMinutosNoFuso } from "@/lib/recebimento/regras";
import { supabaseNavegador } from "@/lib/supabase/client";

/** Entrada mais antiga que isto chegou atrasada (refresh, aba dormindo): entra na lista sem alarde. */
const RECENTE_MS = 10 * 60 * 1000;
const REDE_DE_SEGURANCA_MS = 120_000;

// Realtime e PostgREST formatam timestamptz de jeitos diferentes: compara o instante, nao o texto
const ms = (iso: string) => new Date(iso).getTime();

type Permissao = NotificationPermission | "indisponivel";

/**
 * Sino do Agendamento: avisa quem agendou a visita, e o anfitriao, que a
 * portaria deu entrada no visitante - a pessoa nao precisa ficar olhando a
 * lista para saber que o visitante chegou.
 *
 * Chega por Realtime (UPDATE em agendamento) e sobe uma notificacao do
 * sistema (no Windows, o aviso do canto da tela) se a pessoa permitiu. A
 * notificacao do navegador so existe com uma aba do portal aberta: sem push
 * pelo servidor, que pediria service worker e chaves VAPID.
 *
 * O "lido" fica no navegador (localStorage): e conforto, nao registro - a
 * entrada em si esta no Movimento da portaria.
 */
export function SinoAgendamento({
  meuUserId,
  iniciais,
}: {
  meuUserId: string;
  iniciais: EntradaVisita[];
}) {
  const supabase = supabaseNavegador();
  const router = useRouter();
  const [entradas, setEntradas] = useState<EntradaVisita[]>(iniciais);
  const [vistoEm, setVistoEm] = useState<string | null>(null);
  const [permissao, setPermissao] = useState<Permissao>("indisponivel");
  const [aberto, setAberto] = useState(false);
  const conhecidas = useRef(new Set(iniciais.map((e) => e.id)));
  const caixa = useRef<HTMLDivElement>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const chave = `impakto:sino-agendamento:${meuUserId}`;

  const avisarNoSistema = useCallback(
    (e: EntradaVisita) => {
      beep(90, 880);
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      try {
        const n = new Notification(`Visitante chegou: ${e.visitante_nome}`, {
          body: [
            e.empresa,
            `Entrada às ${formatarHora(e.chegada_em)}`,
            e.recebido_por_login ? `por ${e.recebido_por_login}` : null,
          ]
            .filter(Boolean)
            .join(" · "),
          // mesma tag em varias abas abertas = um aviso so
          tag: `visita-${e.id}`,
          icon: "/impakto-logo.webp",
        });
        n.onclick = () => {
          window.focus();
          router.push("/agendamento/visitantes");
          n.close();
        };
      } catch {
        // Android/Chrome so notifica por service worker; o sino continua valendo
      }
    },
    [router],
  );

  const incorporar = useCallback(
    (novas: EntradaVisita[]) => {
      const inedita = novas.filter((e) => !conhecidas.current.has(e.id));
      if (inedita.length === 0) return;
      inedita.forEach((e) => {
        conhecidas.current.add(e.id);
        if (Date.now() - ms(e.chegada_em) < RECENTE_MS) avisarNoSistema(e);
      });
      setEntradas((atuais) =>
        [...inedita, ...atuais]
          .sort((a, b) => ms(b.chegada_em) - ms(a.chegada_em))
          .slice(0, 20),
      );
    },
    [avisarNoSistema],
  );

  // o refresh da rede de seguranca traz o que o Realtime perdeu
  useEffect(() => incorporar(iniciais), [iniciais, incorporar]);

  useEffect(() => {
    setPermissao(typeof Notification === "undefined" ? "indisponivel" : Notification.permission);
    try {
      const salvo = localStorage.getItem(chave);
      if (salvo) {
        setVistoEm(salvo);
      } else {
        // primeiro uso: o que ja aconteceu nao vira pendencia
        const agora = new Date().toISOString();
        localStorage.setItem(chave, agora);
        setVistoEm(agora);
      }
    } catch {
      setVistoEm(new Date().toISOString());
    }
  }, [chave]);

  useEffect(() => {
    const canal = supabase
      .channel("agendamento-sino")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "agendamento" },
        ({ new: linha }) => {
          const a = linha as {
            id: number;
            visitante_nome: string;
            empresa: string | null;
            situacao: string;
            chegada_em: string | null;
            recebido_por_login: string | null;
            criado_por: string | null;
            anfitriao_id: string | null;
          };
          if (a.criado_por !== meuUserId && a.anfitriao_id !== meuUserId) return;
          // so a entrada da portaria preenche recebido_por_login
          if (a.situacao !== "CHEGOU" || !a.chegada_em || !a.recebido_por_login) return;
          incorporar([
            {
              id: a.id,
              visitante_nome: a.visitante_nome,
              empresa: a.empresa,
              chegada_em: a.chegada_em,
              recebido_por_login: a.recebido_por_login,
            },
          ]);
        },
      )
      .subscribe();

    const intervalo = window.setInterval(() => router.refresh(), REDE_DE_SEGURANCA_MS);
    return () => {
      window.clearInterval(intervalo);
      void supabase.removeChannel(canal);
    };
  }, [supabase, meuUserId, incorporar, router]);

  useEffect(() => {
    if (!aberto) return;
    const aoClicar = (e: MouseEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAberto(false);
        gatilho.current?.focus();
      }
    };
    document.addEventListener("mousedown", aoClicar);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("mousedown", aoClicar);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [aberto]);

  const naoLidas = vistoEm ? entradas.filter((e) => ms(e.chegada_em) > ms(vistoEm)).length : 0;

  const alternar = () => {
    if (!aberto && naoLidas > 0) {
      const agora = new Date().toISOString();
      try {
        localStorage.setItem(chave, agora);
      } catch {
        // sem storage o sino so esquece o lido ao recarregar
      }
      // marca como lido so depois de mostrar o destaque desta abertura
      window.setTimeout(() => setVistoEm(agora), 4000);
    }
    setAberto((v) => !v);
  };

  const pedirPermissao = async () => {
    if (typeof Notification === "undefined") return;
    setPermissao(await Notification.requestPermission());
  };

  const hoje = hojeNoFuso();
  const quando = (iso: string) =>
    dataEMinutosNoFuso(new Date(iso)).data === hoje ? `hoje, ${formatarHora(iso)}` : formatarDataHora(iso);

  return (
    <div ref={caixa} className="relative">
      <button
        ref={gatilho}
        type="button"
        onClick={alternar}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        title="Entradas de visitantes"
        aria-label={naoLidas > 0 ? `Entradas de visitantes: ${naoLidas} nova(s)` : "Entradas de visitantes"}
        className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-controle text-texto-2 transition-colors hover:bg-controle-hover hover:text-texto"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {naoLidas > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-contador px-1 text-[10px] font-bold leading-none text-white">
            {naoLidas > 9 ? "9+" : naoLidas}
          </span>
        ) : null}
      </button>

      {aberto ? (
        <div
          role="dialog"
          aria-label="Entradas de visitantes"
          className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-lg border border-borda bg-superficie shadow-lg"
        >
          <p className="border-b border-borda px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
            Entradas na portaria
          </p>

          {permissao === "default" ? (
            <div className="flex items-center justify-between gap-2 border-b border-borda bg-superficie-2 px-3 py-2 text-xs text-texto-2">
              <span>Receber o aviso também no Windows?</span>
              <button
                type="button"
                onClick={() => void pedirPermissao()}
                className="shrink-0 rounded-md bg-marca-600 px-2 py-1 font-bold text-white hover:bg-marca-700"
              >
                Ativar
              </button>
            </div>
          ) : permissao === "denied" ? (
            <p className="border-b border-borda bg-superficie-2 px-3 py-2 text-xs text-texto-suave">
              Avisos do Windows bloqueados para este site. Libere em “Notificações” no cadeado da
              barra de endereço.
            </p>
          ) : null}

          {entradas.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-texto-suave">
              Nenhuma entrada nos últimos 7 dias nas suas visitas.
            </p>
          ) : (
            <ul className="max-h-80 divide-y divide-borda overflow-y-auto">
              {entradas.map((e) => {
                const nova = vistoEm !== null && ms(e.chegada_em) > ms(vistoEm);
                return (
                  <li key={e.id} className={`px-3 py-2 ${nova ? "bg-marca-tenue" : ""}`}>
                    <span className="flex items-center gap-1.5 text-sm font-bold text-texto">
                      {nova ? <span aria-label="nova" className="h-2 w-2 shrink-0 rounded-full bg-contador" /> : null}
                      <span className="truncate">{e.visitante_nome}</span>
                    </span>
                    {e.empresa ? <span className="block truncate text-xs text-texto-2">{e.empresa}</span> : null}
                    <span className="block text-xs text-texto-suave">
                      Entrada {quando(e.chegada_em)}
                      {e.recebido_por_login ? ` · por ${e.recebido_por_login}` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <Link
            href="/agendamento/visitantes"
            onClick={() => setAberto(false)}
            className="block border-t border-borda px-3 py-2 text-center text-xs font-bold text-marca-link hover:bg-superficie-3"
          >
            Ver visitantes
          </Link>
        </div>
      ) : null}
    </div>
  );
}
