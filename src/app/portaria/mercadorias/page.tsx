import { TelaMercadorias } from "@/components/portaria/TelaMercadorias";
import { obterMercadorias } from "@/lib/portaria/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mercadorias — Portaria" };

export default async function PaginaMercadorias() {
  const iniciais = await obterMercadorias();
  return <TelaMercadorias iniciais={iniciais} />;
}
