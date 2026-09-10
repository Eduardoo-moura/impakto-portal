import { TelaRelatorios } from "@/components/portaria/TelaRelatorios";
import { obterPorteirosParaFiltro } from "@/lib/portaria/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Relatorios — Portaria" };

export default async function PaginaRelatorios() {
  const porteiros = await obterPorteirosParaFiltro();
  return <TelaRelatorios porteiros={porteiros} />;
}
