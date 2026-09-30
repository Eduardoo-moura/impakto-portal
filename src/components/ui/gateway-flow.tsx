"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

/*
 * Porte do "Gateway Flow" (21st.dev) para um canvas direto no React.
 * O original monta um iframe com srcDoc que baixa Tailwind CDN, GSAP, Iconify,
 * fonte do Google e tres fotos de terceiros so para mostrar este canvas - numa
 * tela de login isso e peso e trafego para fora sem motivo.
 *
 * O desenho e o mesmo: curvas pontilhadas saindo das bordas e convergindo para
 * o centro, uma particula correndo em cada, e o clique abre uma onda. Mudou:
 * - fundo transparente: quem pinta o fundo e a pagina (bg-fundo);
 * - mode "auto" segue a classe .dark do <html>, que e como o portal marca o tema;
 * - com "reduzir movimento" ligado no sistema, fica um quadro parado;
 * - o passo e medido em tempo, nao em quadros: monitor de 144 Hz nao acelera;
 * - a altura das curvas e fracao da tela, e acompanha o redimensionamento.
 */

type Modo = "dark" | "light";

export type GatewayFlowProps = {
  /** "auto" acompanha o tema do portal. */
  mode?: Modo | "auto";
  /** 0 a 3. */
  speed?: number;
  /** 0.25 a 2.5 - multiplica as 80 curvas. */
  density?: number;
  /** Espessura do traco. */
  size?: number;
  opacity?: number;
  className?: string;
  style?: CSSProperties;
};

const CORES: Record<Modo, { linha: string; particula: string }> = {
  dark: { linha: "rgba(255, 255, 255, 0.35)", particula: "rgba(255, 255, 255, 0.7)" },
  light: { linha: "rgba(26, 31, 42, 0.4)", particula: "rgba(26, 31, 42, 0.75)" },
};

/** Duracao de um quadro a 60 Hz: a referencia dos passos do original. */
const QUADRO_MS = 1000 / 60;

function limitar(valor: number, minimo: number, maximo: number) {
  return Math.min(maximo, Math.max(minimo, valor));
}

function lerModoDoPortal(): Modo {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function useModoDoPortal(ativo: boolean) {
  const [modo, setModo] = useState<Modo>("light");

  useEffect(() => {
    if (!ativo) return;
    const atualizar = () => setModo(lerModoDoPortal());
    const observador = new MutationObserver(atualizar);
    observador.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    atualizar();
    return () => observador.disconnect();
  }, [ativo]);

  return modo;
}

export default function GatewayFlow({
  mode = "auto",
  speed = 1,
  density = 1,
  size = 1,
  opacity = 1,
  className,
  style,
}: GatewayFlowProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modoDoPortal = useModoDoPortal(mode === "auto");
  const modo = mode === "auto" ? modoDoPortal : mode;

  // Lidos a cada quadro: trocar tema ou velocidade nao reinicia as curvas.
  const ajustes = useRef({ modo, speed: 1, size: 1 });
  const redesenhar = useRef<(() => void) | null>(null);

  useEffect(() => {
    ajustes.current = {
      modo,
      speed: limitar(speed, 0, 3),
      size: limitar(size, 0.25, 8),
    };
    redesenhar.current?.();
  }, [modo, speed, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const total = Math.max(12, Math.round(80 * limitar(density, 0.25, 2.5)));
    const curvas = Array.from({ length: total }, (_, i) => ({
      esquerda: i % 2 === 0,
      y: (i / total) * 1.4 - 0.2,
      t: Math.random(),
      passo: 0.0015 + Math.random() * 0.002,
    }));
    let ondas: { x: number; y: number; raio: number; vida: number }[] = [];
    let largura = 0;
    let altura = 0;
    let quadro = 0;
    let anterior = 0;

    const movimentoReduzido = window.matchMedia("(prefers-reduced-motion: reduce)");

    /** avanco = quantos quadros de 60 Hz se passaram (0 desenha parado). */
    function desenhar(avanco: number) {
      if (!ctx || !largura || !altura) return;
      const { modo, speed, size } = ajustes.current;
      const cor = CORES[modo];
      const cx = largura / 2;
      const cy = altura / 2;

      ctx.clearRect(0, 0, largura, altura);

      for (const onda of ondas) {
        onda.raio += 15 * avanco;
        onda.vida -= 0.015 * avanco;
      }
      ondas = ondas.filter((onda) => onda.vida > 0);

      // Todas as curvas num caminho so: um stroke por quadro, nao oitenta.
      ctx.beginPath();
      for (const c of curvas) {
        const y0 = c.y * altura;
        ctx.moveTo(c.esquerda ? 0 : largura, y0);
        ctx.bezierCurveTo(
          c.esquerda ? cx * 0.5 : largura - cx * 0.5,
          y0,
          c.esquerda ? cx * 0.8 : largura - cx * 0.8,
          cy,
          cx,
          cy,
        );
      }
      ctx.strokeStyle = cor.linha;
      ctx.lineWidth = 1.2 * size;
      ctx.setLineDash([1, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = cor.particula;
      for (const c of curvas) {
        c.t += c.passo * avanco * speed;
        if (c.t > 1) {
          c.t = 0;
          c.y += ((Math.random() - 0.5) * 10) / altura;
        }

        const y0 = c.y * altura;
        const x0 = c.esquerda ? 0 : largura;
        const x1 = c.esquerda ? cx * 0.5 : largura - cx * 0.5;
        const x2 = c.esquerda ? cx * 0.8 : largura - cx * 0.8;
        const u = 1 - c.t;
        const a = u * u * u;
        const b = 3 * u * u * c.t;
        const d = 3 * u * c.t * c.t;
        const e = c.t * c.t * c.t;
        let x = a * x0 + b * x1 + d * x2 + e * cx;
        let y = a * y0 + b * y0 + d * cy + e * cy;

        // A onda do clique empurra as particulas que estao no anel dela.
        let dx = 0;
        let dy = 0;
        for (const onda of ondas) {
          const ox = x - onda.x;
          const oy = y - onda.y;
          const distancia = Math.hypot(ox, oy);
          if (distancia > 0 && Math.abs(distancia - onda.raio) < 120) {
            const forca = (1 - Math.abs(distancia - onda.raio) / 120) * onda.vida;
            dx += (ox / distancia) * forca * 80;
            dy += (oy / distancia) * forca * 80;
          }
        }
        x += dx;
        y += dy;

        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
    }

    function laco(agora: number) {
      // Aba escondida pausa o rAF; ao voltar, nada de salto de varios segundos.
      const decorrido = anterior ? Math.min(agora - anterior, 50) : QUADRO_MS;
      anterior = agora;
      desenhar(decorrido / QUADRO_MS);
      quadro = requestAnimationFrame(laco);
    }

    function iniciar() {
      cancelAnimationFrame(quadro);
      anterior = 0;
      if (movimentoReduzido.matches) desenhar(0);
      else quadro = requestAnimationFrame(laco);
    }

    const redimensionar = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const caixa = canvas.getBoundingClientRect();
      largura = caixa.width;
      altura = caixa.height;
      canvas.width = Math.round(largura * dpr);
      canvas.height = Math.round(altura * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (movimentoReduzido.matches) desenhar(0);
    };

    const clicar = (evento: PointerEvent) => {
      if (movimentoReduzido.matches) return;
      const caixa = canvas.getBoundingClientRect();
      ondas.push({
        x: evento.clientX - caixa.left,
        y: evento.clientY - caixa.top,
        raio: 0,
        vida: 1,
      });
    };

    const observador = new ResizeObserver(redimensionar);
    observador.observe(canvas);
    redimensionar();
    iniciar();
    movimentoReduzido.addEventListener("change", iniciar);
    window.addEventListener("pointerdown", clicar);
    redesenhar.current = () => {
      if (movimentoReduzido.matches) desenhar(0);
    };

    return () => {
      cancelAnimationFrame(quadro);
      observador.disconnect();
      movimentoReduzido.removeEventListener("change", iniciar);
      window.removeEventListener("pointerdown", clicar);
      redesenhar.current = null;
    };
  }, [density]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn("pointer-events-none block h-full w-full", className)}
      // Sem opacity inline no padrao, para uma transicao por classe funcionar.
      style={opacity === 1 ? style : { opacity: limitar(opacity, 0.05, 1), ...style }}
    />
  );
}
