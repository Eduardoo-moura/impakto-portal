"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { verificarCadastroMotoristas } from "@/lib/motoristas/acoes";
import type { MotivoIndisponivel, SaudeCadastro } from "@/lib/motoristas/api";
import { formatarHora } from "@/lib/portaria/datas";

/**
 * Uma vez por hora. A API permite 60/min por chave e a portaria nao e o unico
 * cliente dela; para dizer se ela esta de pe, uma pergunta por hora basta.
 */
const INTERVALO_MS = 60 * 60_000;

/** De quanto em quanto a aba confere se a hora venceu. Isto nao faz requisicao. */
const CONFERIR_MS = 60_000;

/**
 * Ultima verificacao, compartilhada entre as abas do navegador. Sem isso, cada
 * aba nova, cada F5 e cada foto de pacote aberta pelo QR perguntariam na hora -
 * e "uma por hora" viraria uma por pagina aberta.
 */
const CHAVE_ULTIMA = "portaria:farol-motoristas";
/** Abas em segundo plano acordam no mesmo segundo: a primeira reserva a vez. */
const CHAVE_PEDIDO = "portaria:farol-motoristas:pedido";

function ler<T>(chave: string): T | null {
  try {
    const bruto = localStorage.getItem(chave);
    return bruto ? (JSON.parse(bruto) as T) : null;
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: unknown) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    /* sem armazenamento: cada aba verifica por conta propria */
  }
}

const EXPLICACAO: Record<MotivoIndisponivel, string> = {
  ok: "Consulta de motoristas respondendo normalmente.",
  nao_configurada: "Integracao nao configurada neste ambiente (falta a chave da API).",
  nao_autorizada: "Chave de API invalida ou revogada — peca uma nova ao administrador.",
  limite_excedido:
    "Limite de consultas por minuto atingido. Clique no farol para verificar de novo em instantes.",
  erro: "A API de motoristas nao respondeu. Pode ser rede ou indisponibilidade do outro lado.",
};

/**
 * Farol do cadastro externo de motoristas.
 *
 * Sem ele, a ausencia do parecer e ambigua: o porteiro nao sabe se aquele
 * motorista nao esta cadastrado ou se o sistema nao conseguiu perguntar. Verde
 * significa "a resposta que voce viu vale"; vermelho, "estou operando as
 * cegas quanto ao cadastro". A cor vale para a ultima verificacao, que pode ter
 * ate uma hora - o horario dela fica no title, e o clique verifica na hora.
 *
 * Fica no canto inferior ESQUERDO porque o direito e dos avisos de novidade -
 * dois elementos flutuantes no mesmo canto brigariam pelo mesmo pixel.
 */
export function IndicadorCadastro() {
  const [saude, setSaude] = useState<SaudeCadastro | null>(null);
  const [pendente, iniciar] = useTransition();

  const verificar = useCallback(() => {
    gravar(CHAVE_PEDIDO, Date.now());
    iniciar(async () => {
      const nova = await verificarCadastroMotoristas();
      gravar(CHAVE_ULTIMA, nova);
      setSaude(nova);
    });
  }, []);

  useEffect(() => {
    const conferir = () => {
      const ultima = ler<SaudeCadastro>(CHAVE_ULTIMA);
      const idade = ultima ? Date.now() - new Date(ultima.verificadoEm).getTime() : Infinity;
      if (ultima && idade < INTERVALO_MS) {
        // outra aba, ou esta antes do F5, ja perguntou nesta hora
        setSaude(ultima);
        return;
      }
      const pedido = ler<number>(CHAVE_PEDIDO) ?? 0;
      if (Date.now() - pedido < CONFERIR_MS) return;
      verificar();
    };

    conferir();
    const t = window.setInterval(conferir, CONFERIR_MS);
    return () => window.clearInterval(t);
  }, [verificar]);

  const disponivel = saude?.disponivel === true;
  const desconhecido = saude === null;

  return (
    <button
      type="button"
      onClick={verificar}
      disabled={pendente}
      title={
        desconhecido
          ? "Verificando a consulta de motoristas..."
          : `${EXPLICACAO[saude.motivo]}${saude.status ? ` (HTTP ${saude.status})` : ""}\nVerificado as ${formatarHora(saude.verificadoEm)}. Clique para verificar agora.`
      }
      aria-label={`Consulta de motoristas ${disponivel ? "disponivel" : "indisponivel"}`}
      className="sem-impressao fixed bottom-4 left-4 z-40 flex h-8 w-8 items-center justify-center rounded-full border border-borda bg-superficie shadow-lg transition hover:bg-superficie-2 disabled:opacity-70"
    >
      {/* So o farol: o rotulo vive no title, para quem precisar do detalhe */}
      <span className="relative flex h-3 w-3">
        {disponivel ? (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok-texto opacity-40" />
        ) : null}
        <span
          className="relative inline-flex h-3 w-3 rounded-full"
          style={{
            background: desconhecido
              ? "var(--color-texto-fraco)"
              : disponivel
                ? "var(--color-ok-texto)"
                : "var(--color-erro-texto)",
          }}
        />
      </span>
    </button>
  );
}
