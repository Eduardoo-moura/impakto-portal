"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import { fimExclusivo, hojeNoFuso } from "@/lib/portaria/datas";
import { AbaPilula } from "@/components/AbaPilula";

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

  const item = (href: string, rotulo: string, contador?: number) => (
    <AbaPilula key={href} href={href} rotulo={rotulo} contador={contador} />
  );

  return (
    <>
      {item("/portaria", "Movimento")}
      {item("/portaria/mercadorias", "Mercadorias", pendentes)}
      {item("/portaria/agendamento", "Agendamento", esperados)}
      {item("/portaria/relatorios", "Relatórios")}
      {/* Nivel 1: o menu fica oculto para o nivel 2 E a rota revalida.
          Esconder botao nao e autorizacao (PROJETO-WEB 4.9). */}
      {ehAdmin ? item("/portaria/auditoria", "Auditoria") : null}
    </>
  );
}
