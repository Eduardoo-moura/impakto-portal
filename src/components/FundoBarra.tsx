"use client";

import { useEffect, useState } from "react";
import { CamadaAurora } from "@/components/ui/aurora-background";
import GatewayFlow from "@/components/ui/gateway-flow";
import { lerFundo, type Fundo } from "@/lib/fundo";

/**
 * Fluxo: so o lado direito, saindo do canto de cima - as curvas convergem
 * para o centro, e vindo dos dois lados o miolo da barra viraria um no.
 */
const MASCARA_FLUXO =
  "[mask-image:radial-gradient(ellipse_at_100%_0%,black_20%,transparent_70%)]";

/**
 * Aurora: dos dois cantos de cima, esquerdo e direito, com o mesmo alcance.
 * O miolo, onde ficam as abas, e o que sobra mais limpo.
 */
const MASCARA_AURORA =
  "[mask-image:radial-gradient(ellipse_at_100%_0%,black_20%,transparent_70%),radial-gradient(ellipse_at_0%_0%,black_20%,transparent_70%)]";

/**
 * Fundo animado da BarraSuperior: o mesmo que o usuario escolheu na tela de
 * login (fluxo ou aurora).
 *
 * Antes de montar nada aparece, como no login: quem escolheu a aurora nao ve
 * o fluxo piscar enquanto o localStorage ainda nao foi lido.
 */
export function FundoBarra() {
  const [fundo, setFundo] = useState<Fundo | null>(null);

  useEffect(() => {
    setFundo(lerFundo());
  }, []);

  if (fundo === "aurora") {
    return (
      // No claro a aurora sai lavada sobre o branco da barra: opacidade cheia
      // e o dobro de saturacao so nele. O escuro fica como estava.
      <CamadaAurora
        className={`opacity-100 saturate-200 dark:opacity-70 dark:saturate-100 ${MASCARA_AURORA}`}
      />
    );
  }

  if (fundo === "fluxo") {
    return (
      // Menos curvas que no login: em 64 px de altura as 80 do login viram
      // uma mancha cinza. Em troca, traco mais grosso e opacidade cheia: com
      // poucas curvas e a mascara, o fluxo sumia na barra.
      <GatewayFlow
        density={0.4}
        size={1.5}
        opacity={1}
        className={`absolute inset-0 ${MASCARA_FLUXO}`}
      />
    );
  }

  return null;
}
