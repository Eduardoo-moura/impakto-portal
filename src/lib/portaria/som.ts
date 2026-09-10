/**
 * A mascara de placa rejeita a tecla invalida COM BEEP, em vez de aceitar e
 * reclamar depois (PROJETO-WEB 4.10). O porteiro digita sem olhar a tela.
 */
let contexto: AudioContext | null = null;

export function beep(duracaoMs = 70, frequencia = 660) {
  if (typeof window === "undefined") return;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    contexto = contexto ?? new Ctor();
    if (contexto.state === "suspended") void contexto.resume();

    const osc = contexto.createOscillator();
    const ganho = contexto.createGain();
    osc.type = "square";
    osc.frequency.value = frequencia;
    ganho.gain.value = 0.04;
    osc.connect(ganho).connect(contexto.destination);
    osc.start();
    osc.stop(contexto.currentTime + duracaoMs / 1000);
  } catch {
    // som e conforto, nunca requisito
  }
}
