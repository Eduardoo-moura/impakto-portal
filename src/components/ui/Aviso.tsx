type Tom = "erro" | "sucesso" | "info" | "atencao";

const tons: Record<Tom, string> = {
  erro: "border-erro-borda bg-erro-tenue text-erro-texto",
  sucesso: "border-ok-borda bg-ok-tenue text-ok-texto",
  info: "border-marca-tenue-2 bg-marca-tenue text-marca-contraste",
  atencao: "border-atencao-borda bg-atencao-tenue text-atencao-texto",
};

export function Aviso({
  tom = "info",
  children,
  className = "",
}: {
  tom?: Tom;
  children: React.ReactNode;
  className?: string;
}) {
  if (!children) return null;
  return (
    <div
      role={tom === "erro" ? "alert" : "status"}
      className={`rounded-md border px-3 py-2 text-sm ${tons[tom]} ${className}`}
    >
      {children}
    </div>
  );
}
