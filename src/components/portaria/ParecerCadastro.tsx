"use client";

import type { MotoristaCadastrado } from "@/lib/motoristas/api";
import { formatarData } from "@/lib/portaria/datas";

const ESTILO: Record<string, { fundo: string; texto: string; titulo: string }> = {
  LIBERADO: {
    fundo: "border-ok-borda bg-ok-tenue",
    texto: "text-ok-texto",
    titulo: "Motorista liberado",
  },
  EM_ANALISE: {
    fundo: "border-atencao-borda bg-atencao-tenue",
    texto: "text-atencao-texto",
    titulo: "Cadastro em analise",
  },
  IMPEDIDO: {
    fundo: "border-erro-borda bg-erro-tenue",
    texto: "text-erro-texto",
    titulo: "Cadastro reprovado",
  },
  DESCONHECIDA: {
    fundo: "border-borda bg-superficie-2",
    texto: "text-texto-2",
    titulo: "Situacao desconhecida",
  },
};

/**
 * Parecer do cadastro externo de motoristas.
 *
 * AVISA, NUNCA IMPEDE - a mesma regra da conferencia de CPF (PROJETO-WEB 4.2).
 * O porteiro continua podendo registrar a entrada de quem esta reprovado: quem
 * decide barrar alguem no portao e uma pessoa, com o contexto do momento, nao
 * uma tela. O que o sistema faz e nao deixar ninguem alegar que nao sabia.
 */
export function ParecerCadastro({
  consulta,
}: {
  consulta: { motorista: MotoristaCadastrado | null; indisponivel: boolean } | null;
}) {
  if (!consulta) return null;

  if (consulta.indisponivel) {
    return (
      <p className="rounded-md border border-borda bg-superficie-2 px-3 py-2 text-xs text-texto-suave">
        Cadastro de motoristas indisponivel no momento — siga com a entrada normalmente.
      </p>
    );
  }

  if (!consulta.motorista) {
    return (
      <p className="rounded-md border border-borda bg-superficie-2 px-3 py-2 text-xs text-texto-suave">
        Nao encontrado no cadastro de motoristas.
      </p>
    );
  }

  const m = consulta.motorista;
  const e = ESTILO[m.situacao] ?? ESTILO.DESCONHECIDA;

  return (
    <div className={`rounded-md border p-3 ${e.fundo}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className={`text-sm font-bold ${e.texto}`}>{e.titulo}</span>
        <span className={`text-[11px] font-semibold uppercase tracking-wider ${e.texto}`}>
          {m.rotuloStatus}
        </span>
      </div>

      <p className={`mt-1 text-sm ${e.texto}`}>
        <strong>{m.nome}</strong>
        {m.veiculo ? ` · ${m.veiculo}` : ""}
        {m.placa ? ` · ${m.placa}` : ""}
      </p>

      <p className={`mt-0.5 text-xs opacity-80 ${e.texto}`}>
        Protocolo {m.protocolo}
        {m.atualizadoEm ? ` · atualizado em ${formatarData(m.atualizadoEm)}` : ""}
      </p>

      {m.situacao === "IMPEDIDO" ? (
        <p className={`mt-2 text-xs font-semibold ${e.texto}`}>
          A entrada continua podendo ser registrada — a decisao de barrar e de quem esta no
          portao.
        </p>
      ) : null}
    </div>
  );
}
