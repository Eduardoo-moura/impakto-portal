"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import { fimExclusivo, hojeNoFuso } from "@/lib/portaria/datas";

/**
 * Menu do modulo com contadores ao vivo.
 *
 * O pop-up de novidade resolve o instante; este contador resolve o resto do
 * turno. Um aviso que aparece por 15 segundos se perde se o porteiro estiver no
 * portao - o numero no menu continua la quando ele volta.
 *
 * Diferente do pop-up, o contador NAO ignora o que voce mesmo cadastrou: ele
 * nao avisa de novidade, mostra o que esta em aberto.
 */
const CLASSE_LINK =
  "relative rounded px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider transition-colors";

export function MenuPortaria({ ehAdmin }: { ehAdmin: boolean }) {
  const supabase = supabaseNavegador();
  const caminho = usePathname();
  const [pendentes, setPendentes] = useState(0);
  const [esperados, setEsperados] = useState(0);

  const contar = useCallback(async () => {
    const [{ count: merc }, { count: agenda }] = await Promise.all([
      supabase
        .from("portaria_mercadoria")
        .select("id", { count: "exact", head: true })
        .is("entregue_em", null),
      supabase
        .from("agendamento")
        .select("id", { count: "exact", head: true })
        .eq("situacao", "AGENDADO")
        // hoje e o que ficou para tras: atrasado nao pode sumir do contador
        .lt("previsto_em", fimExclusivo(hojeNoFuso())),
    ]);
    setPendentes(merc ?? 0);
    setEsperados(agenda ?? 0);
  }, [supabase]);

  useEffect(() => {
    void contar();
  }, [contar, caminho]);

  useEffect(() => {
    const canal = supabase
      .channel("portaria-contadores")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "portaria_mercadoria" },
        () => void contar(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "agendamento" },
        () => void contar(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, [supabase, contar]);

  const item = (href: string, rotulo: string, contador?: number) => {
    const ativo = caminho === href;
    return (
      <Link
        key={href}
        href={href}
        className={`${CLASSE_LINK} ${
          ativo
            ? "bg-marca-tenue text-marca-contraste"
            : "text-texto-2 hover:bg-superficie-3 hover:text-marca-contraste"
        }`}
      >
        {rotulo}
        {contador && contador > 0 ? (
          <span
            title={`${contador} em aberto`}
            className="ml-1.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-marca-600 px-1.5 py-0.5 text-[10px] font-black text-white"
          >
            {contador > 99 ? "99+" : contador}
          </span>
        ) : null}
      </Link>
    );
  };

  return (
    <>
      {item("/portaria", "Movimento")}
      {item("/portaria/mercadorias", "Mercadorias", pendentes)}
      {item("/portaria/agendamento", "Agenda", esperados)}
      {item("/portaria/relatorios", "Relatorios")}
      {/* Nivel 1: o menu fica oculto para o nivel 2 E a rota revalida.
          Esconder botao nao e autorizacao (PROJETO-WEB 4.9). */}
      {ehAdmin ? item("/portaria/auditoria", "Auditoria") : null}
    </>
  );
}
