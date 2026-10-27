import Link from "next/link";
import { BotaoTemaQuadrado } from "@/components/AlternarTema";
import { BotaoSugestao } from "@/components/BotaoSugestao";
import { ChipUsuario } from "@/components/ChipUsuario";
import { FundoBarra } from "@/components/FundoBarra";
import { Logo } from "@/components/Logo";
import type { PropsApiRest } from "@/components/admin/BotaoApiRest";

/**
 * Barra do sistema, em tres zonas: marca e nome do modulo, abas em pilulas
 * (controle segmentado) e, a direita, tema e chip do usuario. Embaixo, uma
 * linha de resumo opcional (a portaria mostra o dia).
 *
 * O nome do usuario fica no chip, a vista: vem do "USUARIO: <nome>" do
 * desktop - o porteiro precisa ver de relance em nome de quem o turno esta
 * sendo gravado. Trocar usuario, API REST e Sair ficam no menu do chip.
 *
 * Por tras, o mesmo fundo animado escolhido na tela de login (fluxo ou
 * aurora): a identidade visual do portal comeca no login e continua na barra.
 * Segue o tema sozinho e fica parado com o "reduzir movimento" do sistema.
 *
 * O botao de sugestao vem junto: a barra e o unico componente que toda tela
 * logada renderiza, entao ele aparece em todo lugar sem cada layout lembrar -
 * e fica de fora do login, que nao tem barra. Vai FORA do <header>, que e
 * sticky com z-index e prenderia a janela da sugestao na camada da barra.
 */
export function BarraSuperior({
  titulo,
  usuario,
  nivel,
  abas,
  apiRest = null,
  trocarUsuario = false,
  resumo,
  /** Para quem so tem um modulo, o portal nao e o inicio - o modulo e. */
  hrefInicio = "/portal",
  /** O fornecedor externo nao manda sugestao: o canal e da equipe. */
  sugestoes = true,
  extras,
}: {
  titulo: string;
  usuario: string;
  nivel?: 1 | 2;
  /** Abas (AbaPilula) que vao dentro do trilho; sem abas, o trilho nao aparece. */
  abas?: React.ReactNode;
  apiRest?: PropsApiRest | null;
  trocarUsuario?: boolean;
  /** Linha de status abaixo da barra. */
  resumo?: React.ReactNode;
  hrefInicio?: string;
  sugestoes?: boolean;
  /** Botoes do modulo antes do tema (o sino do Agendamento). */
  extras?: React.ReactNode;
}) {
  return (
    <>
      <header className="sem-impressao sticky top-0 z-40 bg-barra shadow-sm">
        <FundoBarra />

        {/* relative: sem ele o fundo animado, absoluto, pintaria por cima */}
        <div className="relative flex h-16 items-center gap-4 px-4">
          <Link
            href={hrefInicio}
            className="flex shrink-0 items-center gap-2.5 rounded-md"
            title="Início"
          >
            <Logo
              className="h-10"
              alt="IMPAKTO — início"
              alternativa={<span className="text-sm font-black tracking-tight">IMPAKTO</span>}
            />
            <span className="hidden text-base font-semibold text-texto min-[1100px]:inline">
              {titulo}
            </span>
          </Link>

          <nav aria-label={titulo} className="flex min-w-0 flex-1 justify-center">
            {abas ? (
              <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-trilho p-1">
                {abas}
              </div>
            ) : null}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {extras}
            <BotaoTemaQuadrado />
            <ChipUsuario
              usuario={usuario}
              nivel={nivel}
              apiRest={apiRest}
              trocarUsuario={trocarUsuario}
            />
          </div>
        </div>

        {/* filete amarelo: o acento da marca */}
        <div className="relative h-[3px] w-full bg-marca-amarelo" />
      </header>

      {/* Fora do header sticky: rola junto e devolve a altura ao conteudo. */}
      {resumo ? (
        <p className="sem-impressao flex min-h-9 flex-wrap items-center justify-center gap-x-1.5 border-t border-b border-borda bg-barra px-4 py-1 text-xs text-texto-suave">
          {resumo}
        </p>
      ) : null}

      {sugestoes ? <BotaoSugestao /> : null}
    </>
  );
}
