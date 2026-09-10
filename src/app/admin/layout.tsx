import Link from "next/link";
import { exigirAdministradorPlataforma, nomeExibicao } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";

export const metadata = { title: "Administracao — IMPAKTO" };

const linkClasse =
  "rounded px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider text-texto-2 hover:bg-superficie-3 hover:text-marca-contraste";

export default async function LayoutAdmin({ children }: { children: React.ReactNode }) {
  // Area de plataforma: nao e um departamento, e o portal inteiro.
  const sessao = await exigirAdministradorPlataforma();

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo="Administracao"
        usuario={nomeExibicao(sessao)}
        ehAdmin
        acoes={
          <Link href="/admin/usuarios" className={linkClasse}>
            Usuarios e setores
          </Link>
        }
      />
      {children}
    </div>
  );
}
