import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // `next build` e `next dev` escrevem na MESMA pasta por padrao. Rodar um com
  // o outro ligado corrompe os manifests do dev ("Could not find the module ...
  // in the React Client Manifest"). Use `npm run build:verificar`, que aponta
  // para outra pasta, quando o servidor de desenvolvimento estiver rodando.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Tira o emblema do Next no canto inferior esquerdo. A tela e operada em
  // balcao e a marca do framework so atrapalha a leitura da grade.
  devIndicators: false,
  experimental: {
    // Server Actions sao o caminho de escrita do sistema (ver docs/DECISOES.md).
    serverActions: { bodySizeLimit: "2mb" },
  },
};

export default nextConfig;
