import { redirect } from "next/navigation";

export default async function PaginaAdmin() {
  redirect("/admin/usuarios");
}
