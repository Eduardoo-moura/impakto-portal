import { exigirDepartamento, nomeExibicao, rotaInicial } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { BotaoApiRest } from "@/components/admin/BotaoApiRest";
import { recursosDoModulo } from "@/lib/api/catalogo";
import { urlBase } from "@/lib/api/url";

export const metadata = { title: "Agendamento — IMPAKTO" };

export default async function LayoutAgendamento({ children }: { children: React.ReactNode }) {
  const { sessao, departamento, ehAdmin } = await exigirDepartamento("agendamento");
  const base = await urlBase();

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo={departamento.name}
        usuario={nomeExibicao(sessao)}
        ehAdmin={ehAdmin}
        hrefInicio={rotaInicial(sessao)}
        acoes={
          sessao.perfil?.is_platform_admin ? (
            <BotaoApiRest
              moduloSlug="agendamento"
              moduloNome={departamento.name}
              recursos={recursosDoModulo("agendamento")}
              baseUrl={base}
            />
          ) : null
        }
      />
      {children}
    </div>
  );
}
