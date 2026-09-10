import { TelaUsuariosPortal } from "@/components/admin/TelaUsuariosPortal";
import { listarDepartamentos, listarUsuariosDoPortal } from "@/lib/admin/usuarios";

export const dynamic = "force-dynamic";
export const metadata = { title: "Usuarios e setores — IMPAKTO" };

export default async function PaginaAdminUsuarios() {
  const [usuarios, departamentos] = await Promise.all([
    listarUsuariosDoPortal(),
    listarDepartamentos(),
  ]);

  return <TelaUsuariosPortal usuarios={usuarios} departamentos={departamentos} />;
}
