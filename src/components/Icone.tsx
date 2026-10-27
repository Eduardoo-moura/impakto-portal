/** Icones dos modulos. Um traco so, sem dependencia externa. */
const CAMINHOS: Record<string, string> = {
  portaria:
    "M3 17h18M5 17V9l3-4h5l3 4v8M8 9h8M7 17v2M17 17v2M10 13h4",
  compras:
    "M4 5h2l2.4 10.2a2 2 0 0 0 2 1.6h6.9a2 2 0 0 0 2-1.5L21 8H7M10 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2M18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2",
  rh: "M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M17 11l2 2 4-4",
  ti: "M4 5h16v10H4zM9 19h6M12 15v4M8 9l2 1.5L8 12",
  financeiro:
    "M12 3v18M16 7.5c0-1.4-1.8-2.5-4-2.5S8 6.1 8 7.5s1.8 2.2 4 2.5 4 1.1 4 2.5-1.8 2.5-4 2.5-4-1.1-4-2.5",
  estoque:
    "M3 8.5 12 4l9 4.5v7L12 20l-9-4.5zM3 8.5 12 13m0 0 9-4.5M12 13v7",
  agendamento:
    "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 14h2v2H9z",
  recebimento:
    "M2 6h12v10H2zM14 9h4l3 3v4h-7M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  padrao: "M4 5h16v14H4zM4 9h16",
};

export function Icone({ nome, className = "h-6 w-6" }: { nome?: string | null; className?: string }) {
  const d = CAMINHOS[nome ?? "padrao"] ?? CAMINHOS.padrao;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
