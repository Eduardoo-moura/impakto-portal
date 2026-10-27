import { redirect } from "next/navigation";
import { TelaConfiguracoes } from "@/components/recebimento/TelaConfiguracoes";
import { obterParametros } from "@/lib/recebimento/dados";
import { exigirDepartamento } from "@/lib/auth/sessao";

export const dynamic = "force-dynamic";
export const metadata = { title: "Configurações — Recebimento" };

export default async function PaginaConfiguracoesRecebimento() {
  const { ehAdmin } = await exigirDepartamento("recebimento");
  if (!ehAdmin) redirect("/recebimento");

  const parametros = await obterParametros({ incluirInativos: true });
  return <TelaConfiguracoes parametros={parametros} />;
}
