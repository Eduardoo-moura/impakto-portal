import { exigirDepartamento, nomeExibicao, rotaInicial } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { TrocarTurno } from "@/components/portaria/TrocarTurno";
import { AvisosTempoReal } from "@/components/portaria/AvisosTempoReal";
import { IndicadorCadastro } from "@/components/portaria/IndicadorCadastro";
import { MenuPortaria } from "@/components/portaria/MenuPortaria";
import { BotaoApiRest } from "@/components/admin/BotaoApiRest";
import { recursosDoModulo } from "@/lib/api/catalogo";
import { urlBase } from "@/lib/api/url";
import { obterResumo } from "@/lib/portaria/dados";

export const metadata = { title: "Portaria — IMPAKTO" };

export default async function LayoutPortaria({ children }: { children: React.ReactNode }) {
  const { sessao, ehAdmin } = await exigirDepartamento("portaria");
  const resumo = await obterResumo();
  const base = await urlBase();

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo="Portaria"
        usuario={nomeExibicao(sessao)}
        ehAdmin={ehAdmin}
        hrefInicio={rotaInicial(sessao)}
        acoes={
          <>
            {/* O menu carrega os contadores ao vivo de mercadoria e agenda:
                aviso que some em 15 s nao serve para quem estava no portao. */}
            <MenuPortaria ehAdmin={ehAdmin} />

            {/* Integracao com sistema externo e decisao centralizada: so o
                administrador da plataforma enxerga, e a acao revalida. */}
            {sessao.perfil?.is_platform_admin ? (
              <BotaoApiRest
                moduloSlug="portaria"
                moduloNome="Portaria"
                recursos={recursosDoModulo("portaria")}
                baseUrl={base}
              />
            ) : null}

            {/* Troca de turno vale para todos os niveis: quem mais troca e o
                nivel 2, que sequer enxerga o menu de nivel 1. */}
            <TrocarTurno />
          </>
        }
      />

      {/* Resumo do turno, mostrado tambem apos a troca de usuario. */}
      <p className="sem-impressao border-b border-borda bg-superficie px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-texto-2">
        Hoje: {resumo.entradas_hoje} entrada(s) · {resumo.dentro_agora} dentro agora ·{" "}
        {resumo.mercadorias_pendentes} mercadoria(s) na portaria
      </p>

      {children}

      {/* Novidade de mercadoria e de agenda chega aqui, em qualquer tela do
          modulo - o porteiro nao fica olhando lista. */}
      <AvisosTempoReal meuUserId={sessao.userId} meuLogin={sessao.perfil?.login ?? null} />

      {/* Farol da consulta externa de motoristas: sem ele, a falta de parecer
          e ambigua (nao cadastrado? ou nao consegui perguntar?). */}
      <IndicadorCadastro />
    </div>
  );
}
