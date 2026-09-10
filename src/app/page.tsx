import { redirect } from "next/navigation";
import { obterSessao, rotaInicial } from "@/lib/auth/sessao";

export default async function Raiz() {
  const sessao = await obterSessao();
  // com um unico modulo autorizado, nao passa pela tela de escolha
  redirect(sessao ? rotaInicial(sessao) : "/login");
}
