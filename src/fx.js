// Juice: synthesized sounds (no audio files) and confetti.
import confetti from 'canvas-confetti';
import { PALETTE } from './game.js';

let audio;
let muted = localStorage.getItem('pg-muted') === '1';
export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  localStorage.setItem('pg-muted', value ? '1' : '0');
}

const TUNES = {
  start: ['triangle', [392, 523, 659]],
  win: ['triangle', [523, 659, 784, 1047]],
  combo: ['square', [523, 659, 784, 1047, 1319]],
  miss: ['sawtooth', [196, 147]],
  skip: ['sine', [440, 330]],
  end: ['triangle', [392, 523, 659, 784, 659, 784, 1047]],
};

export function sfx(name) {
  if (muted) return;
  audio ??= new AudioContext();
  const [wave, notes] = TUNES[name];
  notes.forEach((freq, i) => {
    const t = audio.currentTime + i * 0.07;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.12, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.25);
  });
}

export function burst(x, y, power = 1) {
  confetti({
    particleCount: Math.round(45 * power),
    spread: 55 + 15 * power,
    startVelocity: 28 + 4 * power,
    origin: { x: x / innerWidth, y: y / innerHeight },
    colors: PALETTE,
    disableForReducedMotion: true,
  });
}

export function fireworks() {
  const side = { particleCount: 140, spread: 80, startVelocity: 60, colors: PALETTE, disableForReducedMotion: true };
  confetti({ ...side, angle: 60, origin: { x: 0, y: 0.8 } });
  confetti({ ...side, angle: 120, origin: { x: 1, y: 0.8 } });
}
