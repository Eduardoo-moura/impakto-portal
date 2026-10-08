import { exigirDepartamento, nomeExibicao, rotaInicial } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { MenuPortaria } from "@/components/portaria/MenuPortaria";
import { ResumoPortaria } from "@/components/portaria/ResumoPortaria";
import { AvisosTempoReal } from "@/components/portaria/AvisosTempoReal";
import { IndicadorCadastro } from "@/components/portaria/IndicadorCadastro";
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
        nivel={ehAdmin ? 1 : 2}
        hrefInicio={rotaInicial(sessao)}
        // O menu carrega os contadores ao vivo de mercadoria e agenda: aviso
        // que some em 15 s nao serve para quem estava no portao.
        abas={<MenuPortaria ehAdmin={ehAdmin} />}
        // Troca de turno vale para todos os niveis: quem mais troca e o nivel
        // 2, que sequer enxerga o menu de nivel 1.
        trocarUsuario
        resumo={<ResumoPortaria resumo={resumo} />}
        // Integracao com sistema externo e decisao centralizada: so o
        // administrador da plataforma enxerga, e a acao revalida.
        apiRest={
          sessao.perfil?.is_platform_admin
            ? {
                moduloSlug: "portaria",
                moduloNome: "Portaria",
                recursos: recursosDoModulo("portaria"),
                baseUrl: base,
              }
            : null
        }
      />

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
