import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import { geoArea, geoAzimuthalEqualArea, geoCentroid, geoDistance, geoPath } from 'd3-geo';
import GlobeView from './GlobeView.jsx';
import { burst, fireworks, isMuted, setMuted, sfx } from './fx.js';
import {
  CHRONO_BONUS_MS, CHRONO_MS, HINT_COUNTRY, HINT_ZONE, PALETTE, QUICK_COUNT,
  bearing, comboOf, compass, distanceKm, grade, heat, isHit, scoreFor, shuffle,
} from './game.js';

const fmt = (n) => Math.round(n).toLocaleString('fr-FR');
const colorOf = (id) => PALETTE[id % PALETTE.length];
const load = (key) => {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
};
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NONE = [];
const DOT_PX = 14;
const WORLD_ALT = 2.4;

function useData() {
  const [state, setState] = useState({});
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}provinces.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((topo) => {
        const provinces = feature(topo, topo.objects.all).features.map((f, id) =>
          Object.assign(f, { id, name: f.properties.n, country: f.properties.c, dot: [f.properties.x, f.properties.y] }));
        setState({ data: { topo, provinces, byCountry: Map.groupBy(provinces, (p) => p.country), flags: topo.flags } });
      })
      .catch((error) => setState({ error }));
  }, []);
  return state;
}

function reducer(s, a) {
  switch (a.type) {
    case 'start':
      return {
        screen: 'play', mode: a.mode, country: a.country, queue: a.queue, total: a.total,
        placed: a.placed ?? [], score: a.score ?? 0, found: a.found ?? 0, firstTry: a.firstTry ?? 0, bestStreak: a.bestStreak ?? 0,
        streak: 0, skipped: 0, misses: 0, lastMiss: null, shownAt: a.now, endsAt: a.mode === 'chrono' ? a.now + CHRONO_MS : null,
      };
    case 'hit': {
      const [id, ...queue] = s.queue;
      const perfect = s.misses === 0;
      const streak = perfect ? s.streak + 1 : 0;
      return {
        ...s, queue, screen: queue.length ? 'play' : 'end', placed: [...s.placed, id], score: s.score + a.points,
        found: s.found + 1, firstTry: s.firstTry + perfect, streak, bestStreak: Math.max(s.bestStreak, streak),
        misses: 0, lastMiss: null, shownAt: a.now, endsAt: s.endsAt && s.endsAt + CHRONO_BONUS_MS,
      };
    }
    case 'miss':
      return { ...s, misses: s.misses + 1, streak: 0, lastMiss: a.miss ?? s.lastMiss };
    case 'skip':
      return { ...s, queue: [...s.queue.slice(1), s.queue[0]], skipped: s.skipped + 1, streak: 0, misses: 0, lastMiss: null, shownAt: a.now };
    case 'end':
      return { ...s, screen: 'end' };
    default:
      return { screen: 'menu' };
  }
}

function useCountUp(value, ms = 700) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const a = from.current;
    const t0 = performance.now();
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      from.current = a + (value - a) * (1 - (1 - k) ** 3);
      setShown(from.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return fmt(shown);
}

function useClock(on) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

export default function App() {
  const { data, error } = useData();
  const [s, dispatch] = useReducer(reducer, { screen: 'menu' });
  const [muted, setMutedState] = useState(isMuted);
  const [best, setBest] = useState(() => load('pg-best') ?? {});
  const [record, setRecord] = useState(false);
  const [popups, setPopups] = useState([]);
  const globe = useRef();
  const card = useRef();
  const now = useClock(s.screen === 'play' && s.mode === 'chrono');

  const playing = s.screen === 'play';
  const target = playing ? data.provinces[s.queue[0]] : null;
  const scope = useMemo(() => (data && s.country ? data.byCountry.get(s.country) : data?.provinces), [data, s.country]);
  const pool = useMemo(() => {
    if (!playing) return NONE;
    const placed = new Set(s.placed);
    return scope.filter((p) => !placed.has(p.id));
  }, [playing, scope, s.placed]);

  // Marathon progress survives reloads.
  useEffect(() => {
    if (playing && s.mode === 'world') {
      save('pg-world', { n: data.provinces.length, placed: s.placed, score: s.score, found: s.found, firstTry: s.firstTry, bestStreak: s.bestStreak });
    }
  }, [playing, s.mode, s.placed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (s.endsAt && now >= s.endsAt) dispatch({ type: 'end' });
  }, [now, s.endsAt]);

  useEffect(() => {
    // closer for small provinces: radius of a disc of the same area, in radians
    if (playing && s.misses === HINT_ZONE) globe.current.flyTo(target.dot, Math.min(1.2, Math.max(0.25, 8 * Math.sqrt(geoArea(target) / Math.PI))));
  }, [playing, s.misses, target]);

  useEffect(() => {
    if (s.screen !== 'end') return;
    const key = s.mode === 'country' ? `country:${s.country}` : s.mode;
    const isRecord = s.score > (best[key] ?? 0);
    setRecord(isRecord);
    if (isRecord) {
      const next = { ...best, [key]: s.score };
      setBest(next);
      save('pg-best', next);
    }
    if (s.mode === 'world') localStorage.removeItem('pg-world');
    sfx('end');
    if (isRecord || 'SA'.includes(grade(s).letter)) fireworks();
  }, [s.screen]); // eslint-disable-line react-hooks/exhaustive-deps

  function start(mode, country = null, resume = null) {
    const ids = (country ? data.byCountry.get(country) : data.provinces).map((p) => p.id);
    const done = new Set(resume?.placed);
    let queue = shuffle(ids.filter((id) => !done.has(id)));
    if (mode === 'quick') queue = queue.slice(0, QUICK_COUNT);
    dispatch({ type: 'start', mode, country, queue, total: queue.length + done.size, now: Date.now(), ...resume });
    sfx('start');
    if (country) {
      const ps = data.byCountry.get(country);
      const center = geoCentroid({ type: 'FeatureCollection', features: ps });
      const spread = Math.max(...ps.map((p) => geoDistance(center, p.dot)));
      globe.current.flyTo(center, Math.min(2.4, Math.max(0.35, spread * 3.5)), 1600);
    } else {
      globe.current.flyTo(null, WORLD_ALT);
    }
  }

  function toMenu() {
    dispatch({ type: 'menu' });
    globe.current.flyTo(null, WORLD_ALT);
  }

  function popup(at, text, sub) {
    const id = Math.random();
    setPopups((p) => [...p, { id, ...at, text, sub }]);
    setTimeout(() => setPopups((p) => p.filter((q) => q.id !== id)), 1500);
  }

  function onPick(click, mouse) {
    if (!playing) return;
    // clicking right on the target's dot always counts (tiny provinces packed with neighbours)
    const dot = globe.current.screen(target.dot);
    const onDot = Math.hypot(dot.x - mouse.x, dot.y - mouse.y) < DOT_PX && distanceKm(click, target.dot) < 1000;
    if (onDot || isHit(target, click, pool)) {
      const points = scoreFor({ misses: s.misses, seconds: (Date.now() - s.shownAt) / 1000, streak: s.streak });
      const streak = s.misses ? 0 : s.streak + 1;
      dispatch({ type: 'hit', points, now: Date.now() });
      globe.current.celebrate(target, colorOf(target.id));
      const at = globe.current.screen(target.dot);
      burst(at.x, at.y, 1 + Math.min(streak, 8) * 0.3);
      sfx(streak >= 3 ? 'combo' : 'win');
      popup(at, `+${fmt(points)}`, streak >= 2 ? `Série ×${streak} !` : s.mode === 'chrono' ? '+3 s' : null);
    } else {
      const km = distanceKm(click, target.dot);
      const deg = bearing(click, target.dot);
      dispatch({ type: 'miss', miss: { km, deg, dir: compass(deg), ...heat(km) } });
      globe.current.ripple(click, '255,61,110');
      sfx('miss');
      if (!reducedMotion) {
        card.current?.animate(
          ['translateX(0)', 'translateX(-14px) rotate(-2deg)', 'translateX(11px) rotate(2deg)', 'translateX(-6px)', 'translateX(0)'].map((transform) => ({ transform })),
          { duration: 450, easing: 'ease-out' },
        );
      }
    }
  }

  const hint = () => playing && s.misses < HINT_ZONE && dispatch({ type: 'miss' });
  const skip = () => {
    if (!playing || s.queue.length < 2) return;
    dispatch({ type: 'skip', now: Date.now() });
    sfx('skip');
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest('input, select, textarea')) return;
      if (e.key === 'i') hint();
      if (e.key === 'p') skip();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  return (
    <div className="app">
      <div className="sky" aria-hidden="true" />
      {data && (
        <GlobeView
          ref={globe}
          data={data}
          placed={s.placed ?? NONE}
          colorOf={colorOf}
          pool={pool}
          zone={playing && s.misses >= HINT_ZONE ? target : null}
          spinning={s.screen === 'menu' && !reducedMotion}
          onPick={onPick}
        />
      )}
      <div className="ui">
        {!data && (
          <div className="loader glass" role="status">
            {error ? '😢 Impossible de charger les provinces.' : <><span className="spinner" /> Chargement des provinces…</>}
          </div>
        )}
        {data && s.screen === 'menu' && <Menu data={data} best={best} onStart={start} />}
        {playing && (
          <>
            <Hud s={s} now={now} muted={muted} onMute={() => { setMuted(!muted); setMutedState(!muted); }} onQuit={toMenu} />
            <Card ref={card} key={target.id} s={s} target={target} flag={data.flags[target.country]} onHint={hint} onSkip={skip} />
          </>
        )}
        {s.screen === 'end' && <EndScreen s={s} record={record} onReplay={() => start(s.mode, s.country)} onMenu={toMenu} />}
      </div>
      {popups.map((p) => (
        <div key={p.id} className="popup" style={{ left: p.x, top: p.y }} aria-hidden="true">
          {p.text}
          {p.sub && <small>{p.sub}</small>}
        </div>
      ))}
    </div>
  );
}

function Menu({ data, best, onStart }) {
  const countries = useMemo(
    () => [...data.byCountry].filter(([, ps]) => ps.length > 1).sort(([a], [b]) => a.localeCompare(b, 'fr')),
    [data],
  );
  const [country, setCountry] = useState('France');
  const saved = load('pg-world');
  const resume = saved?.n === data.provinces.length && saved.placed.length ? saved : null;
  const total = fmt(data.provinces.length);
  const restart = () => (!resume || confirm('Effacer ta progression du marathon ?')) && onStart('world');

  return (
    <main className="menu">
      <header>
        <h1 className="logo">Puzzle<span>Globe</span></h1>
        <p className="tagline">Replace les <b>{total}</b> provinces du monde sur le globe, une pièce à la fois.</p>
      </header>
      <div className="modes">
        <button className="mode glass pink" onClick={() => onStart('quick')}>
          <span className="mode-emoji">⚡</span>
          <h2>Partie rapide</h2>
          <p>{QUICK_COUNT} provinces tirées au hasard</p>
          {best.quick > 0 && <p className="best">🏆 {fmt(best.quick)}</p>}
        </button>
        <button className="mode glass orange" onClick={() => onStart('chrono')}>
          <span className="mode-emoji">⏱️</span>
          <h2>Contre-la-montre</h2>
          <p>{CHRONO_MS / 1000} s · +{CHRONO_BONUS_MS / 1000} s par province trouvée</p>
          {best.chrono > 0 && <p className="best">🏆 {fmt(best.chrono)}</p>}
        </button>
        <section className="mode glass teal">
          <span className="mode-emoji">🗺️</span>
          <h2>Tour d'un pays</h2>
          <label className="sr-only" htmlFor="country">Pays</label>
          <select id="country" value={country} onChange={(e) => setCountry(e.target.value)}>
            {countries.map(([c, ps]) => <option key={c} value={c}>{c} ({ps.length})</option>)}
          </select>
          {best[`country:${country}`] > 0 && <p className="best">🏆 {fmt(best[`country:${country}`])}</p>}
          <button className="btn" onClick={() => onStart('country', country)}>Jouer</button>
        </section>
        <section className="mode glass violet">
          <span className="mode-emoji">🌍</span>
          <h2>Marathon</h2>
          <p>Les {total} provinces · progression sauvegardée</p>
          <div className="row">
            {resume && <button className="btn" onClick={() => onStart('world', null, resume)}>Reprendre {fmt(resume.placed.length)}/{total}</button>}
            <button className={resume ? 'btn ghost' : 'btn'} onClick={restart}>{resume ? 'Recommencer' : 'Commencer'}</button>
          </div>
        </section>
      </div>
      <p className="howto">
        Fais tourner le globe et clique là où se trouve la province. Les <span className="dot" /> marquent les provinces encore libres.
        Raccourcis : <kbd>I</kbd> indice, <kbd>P</kbd> passer.
      </p>
    </main>
  );
}

function Hud({ s, now, muted, onMute, onQuit }) {
  const score = useCountUp(s.score);
  const left = s.endsAt ? Math.max(0, s.endsAt - now) : 0;
  return (
    <header className="hud">
      <button className="chip" onClick={onQuit}>✕ Menu</button>
      <div className="score glass">
        <strong>{score}</strong>
        <small>points</small>
        {s.streak >= 1 && <span className="combo" key={s.streak}>🔥 ×{comboOf(s.streak).toFixed(1)}</span>}
      </div>
      <div className="hud-right">
        {s.mode === 'chrono' ? (
          <div className={`chip timer ${left < 10_000 ? 'danger' : ''}`} role="timer">
            ⏱️ {Math.floor(left / 60_000)}:{String(Math.floor(left / 1000) % 60).padStart(2, '0')}
          </div>
        ) : (
          <div className="chip progress" title="Provinces placées">
            <span>{fmt(s.placed.length)}/{fmt(s.total)}</span>
            <i style={{ width: `${(100 * s.placed.length) / s.total}%` }} />
          </div>
        )}
        <button className="chip" onClick={onMute} aria-label={muted ? 'Activer le son' : 'Couper le son'}>{muted ? '🔇' : '🔊'}</button>
      </div>
    </header>
  );
}

function Shape({ province, color }) {
  const d = useMemo(() => {
    const [lng, lat] = geoCentroid(province);
    // azimuthal view from above the province: the same silhouette the player sees on the globe
    return geoPath(geoAzimuthalEqualArea().rotate([-lng, -lat]).fitExtent([[14, 14], [186, 186]], province))(province);
  }, [province]);
  return (
    <svg className="shape" viewBox="0 0 200 200" role="img" aria-label={`Silhouette de ${province.name}`}>
      <defs>
        <linearGradient id="shape-fill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={color} />
          <stop offset="1" stopColor="#ffd60a" />
        </linearGradient>
      </defs>
      <path d={d} fill="url(#shape-fill)" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

function Card({ ref, s, target, flag, onHint, onSkip }) {
  const showCountry = s.country || s.misses >= HINT_COUNTRY;
  const miss = s.lastMiss;
  return (
    <aside className="card glass" ref={ref}>
      <p className="kicker">Où se trouve…</p>
      <Shape province={target} color={colorOf(target.id)} />
      <h2 className="name">{target.name}</h2>
      <p className="country">
        {showCountry ? <><img className="flag" src={flag} alt="" /> {target.country}</> : '❓ Pays mystère'}
      </p>
      <div aria-live="polite">
        {miss && (
          <p className="feedback" key={s.misses} style={{ '--heat': miss.color }}>
            <b>{miss.emoji} {miss.label}</b>
            <span>
              ≈ {fmt(miss.km)} km · cherche plus {miss.dir}{' '}
              <span className="arrow" style={{ transform: `rotate(${miss.deg}deg)` }} aria-hidden="true">↑</span>
            </span>
          </p>
        )}
      </div>
      <ol className="hints" aria-label="Indices">
        <li className={s.misses >= 1 ? 'on' : ''}>🌡️ Distance</li>
        {!s.country && <li className={s.misses >= HINT_COUNTRY ? 'on' : ''}>🏳️ Pays</li>}
        <li className={s.misses >= HINT_ZONE ? 'on' : ''}>🎯 Zone</li>
      </ol>
      <div className="row">
        <button className="btn ghost" onClick={onHint} disabled={s.misses >= HINT_ZONE} title="Coûte des points (touche I)">💡 Indice</button>
        <button className="btn ghost" onClick={onSkip} disabled={s.queue.length < 2} title="La province revient plus tard (touche P)">⏭ Passer</button>
      </div>
    </aside>
  );
}

function EndScreen({ s, record, onReplay, onMenu }) {
  const g = grade(s);
  const score = useCountUp(s.score, 1600);
  const [copied, setCopied] = useState(false);
  const pct = Math.round((100 * s.firstTry) / Math.max(1, s.found));
  const share = () =>
    navigator.clipboard
      .writeText(`🌍 Puzzle Globe — ${fmt(s.score)} pts · ${s.found} provinces · ${pct}% du premier coup · série max ${s.bestStreak} ${g.emoji}\n${location.href}`)
      .then(() => setCopied(true), () => {}); // clipboard refused: nothing to do
  return (
    <div className="overlay">
      <section className="end glass" role="dialog" aria-modal="true" aria-labelledby="end-title">
        <div className={`grade grade-${g.letter}`}>{g.letter}</div>
        <h2 id="end-title">{g.emoji} {g.title}</h2>
        <p className="end-score"><strong>{score}</strong> points</p>
        {record && <p className="record">🏆 Nouveau record !</p>}
        <dl className="stats">
          <div><dt>Trouvées</dt><dd>{s.found}</dd></div>
          <div><dt>Du 1er coup</dt><dd>{pct}%</dd></div>
          <div><dt>Meilleure série</dt><dd>{s.bestStreak}</dd></div>
          <div><dt>Passées</dt><dd>{s.skipped}</dd></div>
        </dl>
        <div className="row">
          <button className="btn" onClick={onReplay} autoFocus>Rejouer</button>
          <button className="btn ghost" onClick={share}>{copied ? 'Copié ✓' : 'Partager'}</button>
          <button className="btn ghost" onClick={onMenu}>Menu</button>
        </div>
      </section>
    </div>
  );
}
