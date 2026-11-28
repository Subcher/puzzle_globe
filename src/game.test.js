import test from 'node:test';
import assert from 'node:assert/strict';
import { bearing, compass, distanceKm, grade, heat, isHit, scoreFor } from './game.js';

const square = (lng, lat, size, dot) => ({
  type: 'Feature',
  // clockwise ring = d3 winding
  geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng, lat + size], [lng + size, lat + size], [lng + size, lat], [lng, lat]]] },
  dot,
});

test('score rewards first tries, speed and streaks', () => {
  assert.equal(scoreFor({ misses: 0, seconds: 30, streak: 0 }), 1000);
  assert.equal(scoreFor({ misses: 0, seconds: 0, streak: 0 }), 1300);
  assert.equal(scoreFor({ misses: 0, seconds: 30, streak: 5 }), 2000);
  assert.equal(scoreFor({ misses: 0, seconds: 30, streak: 50 }), 3000); // capped at x3
  assert.equal(scoreFor({ misses: 2, seconds: 30, streak: 5 }), 500); // a miss kills the combo
  assert.equal(scoreFor({ misses: 9, seconds: 30, streak: 0 }), 100); // never below 100
});

test('distance, bearing and heat', () => {
  assert.ok(Math.abs(distanceKm([2.35, 48.86], [-0.13, 51.51]) - 344) < 5); // Paris -> London
  assert.equal(compass(bearing([0, 0], [0, 10])), 'au nord');
  assert.equal(compass(bearing([0, 0], [10, 0])), "à l'est");
  assert.equal(compass(bearing([0, 0], [-10, -10])), 'au sud-ouest');
  assert.equal(heat(10).label, 'Brûlant !');
  assert.equal(heat(20000).label, 'Glacial');
});

test('a click hits inside the province or on its nearest dot', () => {
  const big = square(0, 0, 10, [5, 5]);
  const tiny = square(20, 0, 0.01, [20.005, 0.005]);
  const pool = [big, tiny];
  assert.ok(isHit(big, [1, 9], pool)); // inside, far from its dot
  assert.ok(isHit(tiny, [20.2, 0.2], pool)); // outside but nearest dot
  assert.ok(!isHit(tiny, [12, 5], pool)); // nearest dot is big's
  assert.ok(!isHit(tiny, [40, 0], pool)); // nearest dot but 2000 km away
});

test('grade follows the first-try ratio', () => {
  assert.equal(grade({ found: 10, firstTry: 10, skipped: 0 }).letter, 'S');
  assert.equal(grade({ found: 8, firstTry: 6, skipped: 2 }).letter, 'B');
  assert.equal(grade({ found: 0, firstTry: 0, skipped: 0 }).letter, 'C');
});
