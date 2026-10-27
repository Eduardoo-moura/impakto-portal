import Link from "next/link";
import { BotaoTemaQuadrado } from "@/components/AlternarTema";
import { Logo } from "@/components/Logo";
import { TelaAcompanhamento } from "@/components/recebimento/TelaAcompanhamento";
import {
  BotaoWhatsApp,
  EpiObrigatorio,
  GuiaVisitante,
  PerguntasFrequentes,
  RegrasAjudantes,
} from "@/components/recebimento/Institucional";
import { Cartao } from "@/components/ui/Cartao";
import { acompanharProtocolo } from "@/lib/recebimento/acoes";
import { obterRegrasPublicas } from "@/lib/recebimento/dados";
import { abertoAgora, descreverDias, horaExpediente } from "@/lib/recebimento/regras";

export const dynamic = "force-dynamic";
export const metadata = { title: "Acompanhar entrega — IMPAKTO" };

/**
 * Pagina publica do recebimento (PUB-01..04 e ACO-01..04): quem tem o
 * protocolo acompanha a entrega sem login. E rota publica no middleware; o
 * banco so entrega, por funcao, os campos que esta tela mostra.
 */
export default async function PaginaAcompanhar({
  searchParams,
}: {
  searchParams: Promise<{ protocolo?: string }>;
}) {
  const { protocolo } = await searchParams;
  const regras = await obterRegrasPublicas();
  const inicial = protocolo ? await acompanharProtocolo(protocolo) : null;
  const aberto = abertoAgora(regras);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 bg-barra shadow-sm">
        <div className="flex h-16 items-center gap-4 px-4">
          <Link href="/acompanhar" className="flex shrink-0 items-center gap-2.5">
            <Logo
              className="h-10"
              alternativa={<span className="text-sm font-black tracking-tight">IMPAKTO</span>}
            />
            <span className="hidden text-base font-semibold text-texto sm:inline">
              Recebimento de mercadorias
            </span>
          </Link>
          <span
            className={`ml-auto rounded-full px-3 py-1 text-xs font-bold ${
              aberto ? "bg-ok-tenue text-ok-texto" : "bg-superficie-4 text-texto-2"
            }`}
          >
            {aberto ? "● Aberto agora" : "Fechado no momento"}
          </span>
          <BotaoTemaQuadrado />
          <Link
            href="/login?tipo=fornecedor"
            className="rounded-md bg-marca-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-700"
          >
            Entrar como fornecedor
          </Link>
        </div>
        <div className="h-[3px] w-full bg-marca-amarelo" />
      </header>

      <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 p-4">
        <section className="rounded-xl border border-borda bg-superficie p-5 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
            Recebimento de mercadorias · Galpão Impakto
          </p>
          <h1 className="mt-1 text-2xl font-bold text-texto">Agende a entrega da sua carga</h1>
          <p className="mt-2 text-sm text-texto-2">
            Marque o horário de descarga da sua mercadoria no galpão da Impakto. Informe o veículo,
            escolha data e horário — o sistema já calcula quantos ajudantes da sua equipe
            (transportadora/fornecedor) você precisa trazer. Recebimento de{" "}
            {descreverDias(regras.diasUteis)}, das {horaExpediente(regras.abertura)} às{" "}
            {horaExpediente(regras.fechamento)}.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/login?tipo=fornecedor"
              className="rounded-md bg-marca-600 px-4 py-2 text-sm font-semibold text-white hover:bg-marca-700"
            >
              Agendar entrega
            </Link>
            <a
              href="#acompanhar"
              className="rounded-md border border-borda-forte bg-superficie px-4 py-2 text-sm font-semibold text-texto hover:bg-superficie-2"
            >
              Já agendei, quero acompanhar
            </a>
          </div>
          <p className="mt-4 rounded-md border border-atencao-borda bg-atencao-tenue px-3 py-2 text-sm text-atencao-texto">
            O agendamento exige {regras.antecedenciaHoras} h de antecedência. Esse prazo garante
            tempo para sua equipe se organizar com o número de ajudantes exigido para o seu horário
            de chegada — sem ele, a entrega pode ser remarcada.
          </p>
        </section>

        <TelaAcompanhamento
          protocoloInicial={protocolo ?? ""}
          inicial={inicial?.ok ? (inicial.dados ?? null) : null}
        />

        <EpiObrigatorio />

        <Cartao titulo="Ajudantes exigidos">
          <RegrasAjudantes regras={regras} />
        </Cartao>

        <Cartao titulo="Guia do visitante">
          <GuiaVisitante />
        </Cartao>

        <Cartao titulo="Perguntas frequentes" densidade="compacto">
          <PerguntasFrequentes regras={regras} />
        </Cartao>
      </main>

      <BotaoWhatsApp assunto="acompanhamento" />
    </div>
  );
}
