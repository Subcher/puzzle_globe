// Pure game rules: no DOM, no React, covered by game.test.js.
import { geoContains, geoDistance } from 'd3-geo';

export const QUICK_COUNT = 10;
export const CHRONO_MS = 90_000;
export const CHRONO_BONUS_MS = 3_000;
export const HINT_COUNTRY = 2; // misses before the country and its flag show up
export const HINT_ZONE = 4; // misses before the globe points at the area
export const PALETTE = ['#ff4d8d', '#ff9f1c', '#ffd60a', '#2ec4b6', '#3a86ff', '#8338ec', '#80ed99', '#ff6b6b', '#4cc9f0', '#f72585'];

const EARTH_KM = 6371;
const NEAR_DOT_KM = 300;

export const distanceKm = (a, b) => geoDistance(a, b) * EARTH_KM;

/** Initial bearing from a to b ([lng, lat]), in degrees clockwise from north. */
export function bearing([lng1, lat1], [lng2, lat2]) {
  const r = Math.PI / 180;
  const dl = (lng2 - lng1) * r;
  const y = Math.sin(dl) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos(dl);
  return (Math.atan2(y, x) / r + 360) % 360;
}

const DIRS = ['au nord', 'au nord-est', "à l'est", 'au sud-est', 'au sud', 'au sud-ouest', "à l'ouest", 'au nord-ouest'];
export const compass = (deg) => DIRS[Math.round(deg / 45) % 8];

const HEAT = [
  { max: 150, label: 'Brûlant !', emoji: '🔥', color: '#ff3d6e' },
  { max: 500, label: 'Chaud', emoji: '♨️', color: '#ff8a3d' },
  { max: 1500, label: 'Tiède', emoji: '🌤️', color: '#ffd23d' },
  { max: 4000, label: 'Froid', emoji: '🌬️', color: '#5ec8ff' },
  { max: Infinity, label: 'Glacial', emoji: '🧊', color: '#a5b4ff' },
];
export const heat = (km) => HEAT.find((h) => km < h.max);

/**
 * A click finds the province if it lands inside it, or if the province's dot is the
 * closest free dot (tiny islands and micro-states cannot be clicked precisely).
 */
export function isHit(target, click, pool) {
  if (geoContains(target, click)) return true;
  let best = null;
  let bestKm = Infinity;
  for (const p of pool) {
    const km = distanceKm(click, p.dot);
    if (km < bestKm) [best, bestKm] = [p, km];
  }
  return best === target && bestKm < NEAR_DOT_KM;
}

/** Fewer misses, a fast answer and a first-try streak all pay. `streak` = first-try finds just before this one. */
export function scoreFor({ misses, seconds, streak }) {
  const base = Math.max(100, 1000 - 250 * misses);
  const speed = Math.max(0, Math.round((15 - seconds) * 20)); // up to +300 under 15 s
  const combo = misses ? 1 : 1 + Math.min(streak, 10) * 0.2; // x1 .. x3
  return Math.round(((base + speed) * combo) / 10) * 10;
}

export const comboOf = (streak) => 1 + Math.min(streak, 10) * 0.2;

export function grade({ found, firstTry, skipped }) {
  const ratio = firstTry / Math.max(1, found + skipped);
  if (ratio >= 0.9) return { letter: 'S', title: 'Cartographe légendaire', emoji: '🏆' };
  if (ratio >= 0.7) return { letter: 'A', title: 'Explorateur chevronné', emoji: '🧭' };
  if (ratio >= 0.4) return { letter: 'B', title: 'Voyageur curieux', emoji: '🎒' };
  return { letter: 'C', title: 'Touriste égaré', emoji: '🗺️' };
}

export function shuffle(items) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
