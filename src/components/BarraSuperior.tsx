import Link from "next/link";
import { sair } from "@/lib/auth/acoes";
import { Botao } from "@/components/ui/Botao";
import { AlternarTema } from "@/components/AlternarTema";
import { Logo } from "@/components/Logo";
import { BotaoSugestao } from "@/components/BotaoSugestao";

/**
 * Barra do sistema.
 *
 * Superficie clara de proposito: a marca e azul-marinho sobre transparente e
 * so aparece inteira sobre fundo claro - assim a logo dispensa a caixa branca
 * que a protegia na barra azul. O azul da marca continua presente no texto e
 * nos botoes, e o amarelo da logo vira o filete de acento embaixo.
 *
 * O rotulo "USUARIO: <nome>" vem do desktop: o porteiro precisa ver de relance
 * em nome de quem o turno esta sendo gravado.
 *
 * O botao de sugestao vem junto: a barra e o unico componente que toda tela
 * logada renderiza, entao ele aparece em todo lugar sem cada layout lembrar -
 * e fica de fora do login, que nao tem barra. Vai FORA do <header>, que e
 * sticky com z-index e prenderia a janela da sugestao na camada da barra.
 */
export function BarraSuperior({
  titulo,
  usuario,
  ehAdmin = false,
  acoes,
  /** Para quem so tem um modulo, o portal nao e o inicio - o modulo e. */
  hrefInicio = "/portal",
}: {
  titulo: string;
  usuario: string;
  ehAdmin?: boolean;
  acoes?: React.ReactNode;
  hrefInicio?: string;
}) {
  return (
    <>
      <header className="sem-impressao sticky top-0 z-40 border-b border-borda bg-superficie shadow-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2">
          <Link
            href={hrefInicio}
            className="flex items-center gap-2 rounded px-1 py-0.5 text-sm font-black tracking-tight text-texto hover:bg-superficie-3"
          >
            <Logo
              className="h-8"
              alt="IMPAKTO — inicio"
              alternativa={<span>IMPAKTO</span>}
            />
            <span className="text-texto-fraco">/</span>
            <span className="font-semibold text-marca-contraste">{titulo}</span>
          </Link>

          <nav className="flex flex-1 flex-wrap items-center gap-1">{acoes}</nav>

          <div className="flex items-center gap-3">
            <AlternarTema />
            <span className="text-xs font-semibold uppercase tracking-wider text-texto-suave">
              Usuario: <span className="text-texto">{usuario}</span>
              {ehAdmin ? (
                <span className="ml-2 rounded bg-marca-tenue px-1.5 py-0.5 text-[10px] text-marca-contraste">
                  NIVEL 1
                </span>
              ) : null}
            </span>
            <form action={sair}>
              <Botao type="submit" variante="secundario" tamanho="pequeno">
                SAIR
              </Botao>
            </form>
          </div>
        </div>

        {/* filete amarelo: o acento da marca, agora que a barra e clara */}
        <div className="h-[3px] w-full bg-marca-amarelo" />
      </header>

      <BotaoSugestao />
    </>
  );
}
