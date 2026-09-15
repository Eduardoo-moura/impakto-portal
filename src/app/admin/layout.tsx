import Link from "next/link";
import { exigirAdministradorPlataforma, nomeExibicao } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { contarSugestoesNovas } from "@/lib/sugestoes/dados";

export const metadata = { title: "Administracao — IMPAKTO" };

const linkClasse =
  "rounded px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider text-texto-2 hover:bg-superficie-3 hover:text-marca-contraste";

export default async function LayoutAdmin({ children }: { children: React.ReactNode }) {
  // Area de plataforma: nao e um departamento, e o portal inteiro.
  const sessao = await exigirAdministradorPlataforma();
  const novas = await contarSugestoesNovas();

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo="Administracao"
        usuario={nomeExibicao(sessao)}
        ehAdmin
        acoes={
          <>
            <Link href="/admin/usuarios" className={linkClasse}>
              Usuarios e setores
            </Link>
            <Link href="/admin/sugestoes" className={linkClasse}>
              Sugestoes
              {novas > 0 ? (
                <span className="ml-1.5 rounded-full bg-marca-600 px-1.5 py-0.5 text-[10px] text-white">
                  {novas}
                </span>
              ) : null}
            </Link>
          </>
        }
      />
      {children}
    </div>
  );
}
