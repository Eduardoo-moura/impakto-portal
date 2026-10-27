import { exigirAdministradorPlataforma, nomeExibicao } from "@/lib/auth/sessao";
import { AbaPilula } from "@/components/AbaPilula";
import { BarraSuperior } from "@/components/BarraSuperior";
import { contarSugestoesNovas } from "@/lib/sugestoes/dados";

export const metadata = { title: "Administracao — IMPAKTO" };

export default async function LayoutAdmin({ children }: { children: React.ReactNode }) {
  // Area de plataforma: nao e um departamento, e o portal inteiro.
  const sessao = await exigirAdministradorPlataforma();
  const novas = await contarSugestoesNovas();

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo="Administração"
        usuario={nomeExibicao(sessao)}
        nivel={1}
        abas={
          <>
            <AbaPilula href="/admin/usuarios" rotulo="Usuários e setores" />
            <AbaPilula href="/admin/fornecedores" rotulo="Fornecedores" />
            <AbaPilula href="/admin/sugestoes" rotulo="Sugestões" contador={novas} />
          </>
        }
      />
      {children}
    </div>
  );
}
