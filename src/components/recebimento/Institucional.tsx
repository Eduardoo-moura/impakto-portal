/**
 * Conteudo institucional do recebimento (secao 12 da especificacao). Sem
 * estado: serve a Server e Client Components, a tela e a guia impressa.
 * Os numeros (horario, ajudantes, antecedencia) vem da configuracao - o
 * prototipo tinha "08h as 18h" escrito no texto e desatualizava sozinho.
 */
import {
  AVISO_AJUDANTES,
  AVISO_AJUDANTES_LOCAL,
  EPI_OBRIGATORIO,
  GUIA_OBRIGATORIO,
  GUIA_PROIBIDO,
  MENSAGEM_WHATSAPP,
  WHATSAPP_RECEBIMENTO,
} from "@/lib/recebimento/constantes";
import { descreverDias, horaExpediente, type ResumoRegras } from "@/lib/recebimento/regras";

export function EpiObrigatorio() {
  return (
    <div className="rounded-lg border border-atencao-borda bg-atencao-tenue p-3 text-atencao-texto">
      <p className="text-xs font-bold uppercase tracking-widest">
        EPI obrigatório para motorista e ajudante
      </p>
      <p className="mt-1 text-sm font-semibold">{EPI_OBRIGATORIO.join(" · ")}</p>
    </div>
  );
}

export function RegrasAjudantes({ regras }: { regras: ResumoRegras }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {regras.tipos.map((t) => (
          <div key={t.nome} className="rounded-lg border border-borda bg-superficie-2 p-2.5 text-center">
            <p className="text-xs font-bold uppercase text-texto-suave">{t.nome}</p>
            <p className="text-2xl font-bold text-texto tabular">{t.ajudantes}</p>
            <p className="text-xs text-texto-suave">{t.ajudantes === 1 ? "ajudante" : "ajudantes"}</p>
          </div>
        ))}
        <div className="rounded-lg border border-borda bg-superficie-2 p-2.5 text-center">
          <p className="text-xs font-bold uppercase text-texto-suave">
            Acima de {regras.limiteVolumes} volumes
          </p>
          <p className="text-2xl font-bold text-texto tabular">{regras.ajudantesReforco}</p>
          <p className="text-xs text-texto-suave">ajudantes</p>
        </div>
      </div>
      <p className="text-xs text-texto-2">{AVISO_AJUDANTES}</p>
      <p className="text-xs text-texto-2">{AVISO_AJUDANTES_LOCAL}</p>
    </div>
  );
}

export function GuiaVisitante() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="rounded-lg border border-ok-borda bg-ok-tenue p-3 text-ok-texto">
        <p className="mb-1 text-xs font-bold uppercase tracking-widest">É obrigatório</p>
        <ul className="list-disc space-y-0.5 pl-5 text-sm">
          {GUIA_OBRIGATORIO.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
      <div className="rounded-lg border border-erro-borda bg-erro-tenue p-3 text-erro-texto">
        <p className="mb-1 text-xs font-bold uppercase tracking-widest">É proibido</p>
        <ul className="list-disc space-y-0.5 pl-5 text-sm">
          {GUIA_PROIBIDO.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * 12.3 - perguntas frequentes, com o texto do prototipo e os numeros da
 * configuracao. Lista de dados: o portal do fornecedor e o modulo Agendamento
 * mostram as mesmas perguntas, cada um no seu visual.
 */
export function perguntasFrequentes(regras: ResumoRegras): Array<[string, string]> {
  const ajudantes = regras.tipos
    .map((t) => `${t.nome} — ${t.ajudantes} ${t.ajudantes === 1 ? "ajudante" : "ajudantes"}`)
    .join(", ");
  return [
    [
      "Com quanta antecedência preciso agendar a entrega?",
      `Todo agendamento deve ser feito com no mínimo ${regras.antecedenciaHoras} horas de antecedência em relação à data e ao horário desejados. Isso garante tempo para sua equipe se organizar com o número correto de ajudantes para a sua carga.`,
    ],
    [
      "Quantos ajudantes minha equipe precisa levar na entrega?",
      `O número exigido depende do veículo: ${ajudantes}. Independentemente do veículo, cargas acima de ${regras.limiteVolumes} volumes exigem ${regras.ajudantesReforco} ajudantes. ${AVISO_AJUDANTES} ${AVISO_AJUDANTES_LOCAL} Para um processo mais rápido, o ideal é trazer os próprios ajudantes conforme a regra.`,
    ],
    [
      "Quais EPIs são obrigatórios na descarga?",
      "Motorista e ajudante devem estar utilizando bota, camiseta e calça durante toda a operação de carga e descarga no galpão. Equipes sem os equipamentos podem ter a entrada restrita à doca.",
    ],
    [
      "O que acontece se eu me atrasar para o horário agendado?",
      "A pontualidade é essencial: sua equipe de ajudantes é organizada especificamente para o seu horário. Atrasos podem resultar em espera na fila ou reagendamento para o próximo horário disponível, conforme a disponibilidade da doca.",
    ],
    [
      "Posso cancelar ou remarcar um agendamento?",
      "Sim. Enquanto o veículo não chegou, o fornecedor cancela pelo portal, em Meus agendamentos, e faz um novo agendamento; a equipe de agendamento também atende pelo WhatsApp, com o protocolo em mãos. Atenção: agendamentos sem check-in até o horário marcado são cancelados automaticamente.",
    ],
    [
      "Qual o horário de funcionamento do galpão?",
      `Recebimentos ocorrem de ${descreverDias(regras.diasUteis)}, das ${horaExpediente(regras.abertura)} às ${horaExpediente(regras.fechamento)}. Não há recebimento aos sábados, domingos e feriados.`,
    ],
    [
      "Como acompanho o status da minha entrega em tempo real?",
      "Basta informar o número de protocolo recebido na confirmação do agendamento — sem precisar de login.",
    ],
    [
      "Como recebo meu acesso à área de fornecedor?",
      "Fornecedores com cadastro ativo recebem a senha diretamente da administração da Impakto e entram com o CNPJ. Não é necessário se cadastrar — o acesso é gerado a partir da nossa base de fornecedores.",
    ],
  ];
}

/** Acordeao nativo (<details>), sem JavaScript. */
export function PerguntasFrequentes({ regras }: { regras: ResumoRegras }) {
  return (
    <div className="divide-y divide-borda rounded-lg border border-borda bg-superficie">
      {perguntasFrequentes(regras).map(([p, r]) => (
        <details key={p} className="group px-3 py-2">
          <summary className="cursor-pointer list-none text-sm font-semibold text-texto marker:hidden">
            <span className="mr-2 inline-block text-texto-suave transition group-open:rotate-90">›</span>
            {p}
          </summary>
          <p className="mt-1 pl-5 text-sm text-texto-2">{r}</p>
        </details>
      ))}
    </div>
  );
}

/** PUB-04. Sem numero configurado (D-29), o botao nao aparece. */
export function BotaoWhatsApp({ assunto }: { assunto: keyof typeof MENSAGEM_WHATSAPP }) {
  if (!WHATSAPP_RECEBIMENTO) return null;
  const href = `https://wa.me/${WHATSAPP_RECEBIMENTO}?text=${encodeURIComponent(MENSAGEM_WHATSAPP[assunto])}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="sem-impressao fixed right-4 bottom-4 z-30 flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-lg hover:bg-emerald-700"
    >
      WhatsApp
    </a>
  );
}
