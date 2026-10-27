import { exigirDepartamento, nomeExibicao, rotaInicial } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { MenuAgendamento } from "@/components/agendamento/MenuAgendamento";
import { SinoAgendamento } from "@/components/agendamento/SinoAgendamento";
import { obterEntradasParaAvisar } from "@/lib/agendamento/dados";
import { recursosDoModulo } from "@/lib/api/catalogo";
import { urlBase } from "@/lib/api/url";
import { contarFornecedores } from "@/lib/recebimento/dados";

export const metadata = { title: "Agendamento — IMPAKTO" };

export default async function LayoutAgendamento({ children }: { children: React.ReactNode }) {
  const { sessao, departamento, ehAdmin } = await exigirDepartamento("agendamento");
  const base = await urlBase();
  const [pendentes, entradas] = await Promise.all([
    // badge da aba Fornecedores: quem ainda nao tem acesso ao portal (como no prototipo)
    ehAdmin ? contarFornecedores().then((c) => c.pendentes) : Promise.resolve(0),
    obterEntradasParaAvisar(sessao.userId),
  ]);

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo={departamento.name}
        usuario={nomeExibicao(sessao)}
        nivel={ehAdmin ? 1 : 2}
        hrefInicio={rotaInicial(sessao)}
        abas={<MenuAgendamento pendentes={pendentes} />}
        extras={<SinoAgendamento meuUserId={sessao.userId} iniciais={entradas} />}
        apiRest={
          sessao.perfil?.is_platform_admin
            ? {
                moduloSlug: "agendamento",
                moduloNome: departamento.name,
                recursos: recursosDoModulo("agendamento"),
                baseUrl: base,
              }
            : null
        }
      />
      {children}
    </div>
  );
}
