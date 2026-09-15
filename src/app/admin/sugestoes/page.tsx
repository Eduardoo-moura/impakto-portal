import { TelaSugestoes } from "@/components/admin/TelaSugestoes";
import { listarSugestoes } from "@/lib/sugestoes/dados";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sugestoes — IMPAKTO" };

export default async function PaginaAdminSugestoes() {
  // o layout de /admin ja exige administrador da plataforma; o RLS repete
  const { sugestoes, nomesModulo } = await listarSugestoes();
  return <TelaSugestoes sugestoes={sugestoes} nomesModulo={nomesModulo} />;
}
