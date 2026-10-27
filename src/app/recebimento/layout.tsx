import { exigirDepartamento, nomeExibicao, rotaInicial } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { MenuRecebimento } from "@/components/recebimento/MenuRecebimento";

export const metadata = { title: "Recebimento — IMPAKTO" };

export default async function LayoutRecebimento({ children }: { children: React.ReactNode }) {
  const { sessao, departamento, ehAdmin } = await exigirDepartamento("recebimento");

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo={departamento.name}
        usuario={nomeExibicao(sessao)}
        nivel={ehAdmin ? 1 : 2}
        hrefInicio={rotaInicial(sessao)}
        abas={<MenuRecebimento ehAdmin={ehAdmin} />}
      />
      {children}
    </div>
  );
}
