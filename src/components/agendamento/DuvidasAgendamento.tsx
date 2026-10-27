import { perguntasFrequentes } from "@/components/recebimento/Institucional";
import type { ResumoRegras } from "@/lib/recebimento/regras";
import { FaixaRecado, LinkWhatsApp, Selo } from "./InicioAgendamento";

/**
 * "Duvidas" do prototipo (PUB-03): cabecalho da central de ajuda e as perguntas
 * em acordeao. <details> nativo - abre com teclado e sem JavaScript; o "+"
 * gira para "x" quando aberto, como no prototipo.
 */
export function DuvidasAgendamento({ regras }: { regras: ResumoRegras }) {
  return (
    <main>
      <section className="border-b border-borda bg-linear-to-b from-superficie-2 to-fundo">
        <div className="mx-auto w-full max-w-[1100px] px-4 py-12 sm:py-14">
          <Selo>Central de ajuda</Selo>
          <h1 className="mt-4 text-[clamp(28px,4vw,42px)] font-bold leading-tight text-texto">
            Dúvidas frequentes sobre o agendamento
          </h1>
          <p className="mt-3.5 max-w-[640px] leading-relaxed text-texto-2">
            Reunimos as perguntas mais comuns de transportadoras e fornecedores sobre o recebimento
            de mercadorias no galpão da Impakto.
          </p>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-[800px] flex-col gap-3 px-4 py-14">
        {perguntasFrequentes(regras).map(([pergunta, resposta]) => (
          <details
            key={pergunta}
            className="group overflow-hidden rounded-lg border border-borda bg-superficie"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 text-[15.5px] font-semibold text-texto marker:hidden">
              {pergunta}
              <span
                aria-hidden
                className="shrink-0 text-xl text-marca-contraste transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="px-5 pb-5 text-[14.5px] leading-relaxed text-texto-2">{resposta}</p>
          </details>
        ))}

        <div className="mt-6">
          <FaixaRecado icone="💬">
            Não encontrou sua resposta?{" "}
            <strong className="text-atencao-texto">
              Fale com a equipe de agendamento <LinkWhatsApp />
            </strong>
            .
          </FaixaRecado>
        </div>
      </div>
    </main>
  );
}
