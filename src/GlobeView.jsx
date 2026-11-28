import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import Globe from 'react-globe.gl';
import * as THREE from 'three';
import { geoEquirectangular, geoGraticule10, geoPath } from 'd3-geo';
import { mesh } from 'topojson-client';

// The map is painted on ONE canvas texture, borders are ONE line object and dots ONE point cloud:
// 3 draw calls however many provinces are on the globe (the Cesium version had one entity each).
const W = 4096;
const H = 2048;
const LAND = '#f6ecd6';
const BORDER = '#3b2a7a';
const RISE_MS = 650;
const NONE = [];

// Accessors at module scope so react-globe.gl does not re-digest layers on every render.
const ringColor = (d) => (t) => `rgba(${d.rgb},${1 - t})`;
const sideColor = (d) => `${d.color}cc`;
const white = () => '#ffffff';

function paintBase({ ctx, path }, provinces) {
  const ocean = ctx.createLinearGradient(0, 0, 0, H);
  ocean.addColorStop(0, '#221a6b');
  ocean.addColorStop(0.5, '#2f5ce6');
  ocean.addColorStop(1, '#221a6b');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, W, H);
  ctx.beginPath();
  path(geoGraticule10());
  ctx.strokeStyle = 'rgba(255,255,255,0.13)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // one fill per province: a single 400k-point path takes ~8 s to fill in Chrome, this ~0.7 s
  for (const p of provinces) paintProvince({ ctx, path }, p, LAND);
}

function paintProvince({ ctx, path }, province, color) {
  ctx.beginPath();
  path(province);
  ctx.fillStyle = color;
  ctx.fill();
}

function lines(globe, multiLine, opacity) {
  const pos = [];
  // point at t on chord a-b, pushed back onto the sphere
  const onSphere = (a, b, t) => {
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    const s = Math.hypot(a.x, a.y, a.z) / Math.hypot(x, y, z);
    pos.push(x * s, y * s, z * s);
  };
  for (const line of multiLine.coordinates) {
    let a = null;
    for (const [lng, lat] of line) {
      const b = globe.getCoords(lat, lng, 0.001);
      if (a) {
        // long straight borders (49th parallel...) must bend with the sphere: split chords over ~1°
        const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 2);
        for (let k = 0; k < n; k++) {
          onSphere(a, b, k / n);
          onSphere(a, b, (k + 1) / n);
        }
      }
      a = b;
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const obj = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: BORDER, transparent: true, opacity }));
  obj.raycast = () => {}; // never steal globe clicks
  return obj;
}

function dotCloud() {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const ctx = c.getContext('2d');
  ctx.arc(32, 32, 23, 0, 2 * Math.PI);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#ff4d8d';
  ctx.stroke();
  const material = new THREE.PointsMaterial({ size: 11, sizeAttenuation: false, map: new THREE.CanvasTexture(c), transparent: true, alphaTest: 0.5, depthWrite: false });
  const obj = new THREE.Points(new THREE.BufferGeometry(), material);
  obj.raycast = () => {};
  return obj;
}

export default function GlobeView({ ref, data, placed = NONE, colorOf, pool = NONE, zone, spinning, onPick }) {
  const globe = useRef();
  const dots = useRef();
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState([innerWidth, innerHeight]);
  const [rings, setRings] = useState(NONE);
  const [rising, setRising] = useState(NONE);
  const [tex] = useState(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const path = geoPath(geoEquirectangular().scale(W / (2 * Math.PI)).translate([W / 2, H / 2]), ctx);
    const material = new THREE.MeshPhongMaterial({ map: texture, shininess: 4 });
    return { ctx, path, texture, material, painted: new Set(), fresh: true };
  });

  useEffect(() => {
    const onResize = () => setSize([innerWidth, innerHeight]);
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);

  // Paint placed provinces incrementally; repaint from scratch when a new game drops them.
  useEffect(() => {
    const ids = new Set(placed);
    const reset = tex.fresh || [...tex.painted].some((id) => !ids.has(id));
    if (reset) {
      paintBase(tex, data.provinces);
      tex.painted.clear();
      tex.fresh = false;
    }
    const todo = placed.filter((id) => !tex.painted.has(id));
    for (const id of todo) {
      paintProvince(tex, data.provinces[id], colorOf(id));
      tex.painted.add(id);
    }
    if (reset || todo.length) tex.texture.needsUpdate = true;
  }, [tex, data, placed, colorOf]);

  useEffect(() => {
    if (!ready) return;
    const g = globe.current;
    const obj = data.topo.objects.all;
    const coast = lines(g, mesh(data.topo, obj, (a, b) => a === b || a.properties.c !== b.properties.c), 0.85);
    const inner = lines(g, mesh(data.topo, obj, (a, b) => a !== b && a.properties.c === b.properties.c), 0.28);
    dots.current = dotCloud();
    g.scene().add(coast, inner, dots.current);
    const controls = g.controls();
    controls.minDistance = 108;
    controls.maxDistance = 600;
    return () => {
      g.scene().remove(coast, inner, dots.current);
      for (const o of [coast, inner, dots.current]) o.geometry.dispose();
    };
  }, [ready, data]);

  useEffect(() => {
    if (!ready) return;
    const g = globe.current;
    const pos = new Float32Array(pool.length * 3);
    pool.forEach((p, i) => {
      const c = g.getCoords(p.dot[1], p.dot[0], 0.004);
      pos.set([c.x, c.y, c.z], i * 3);
    });
    dots.current.geometry.dispose();
    dots.current.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
  }, [ready, pool]);

  useEffect(() => {
    if (!ready) return;
    const controls = globe.current.controls();
    controls.autoRotate = spinning;
    controls.autoRotateSpeed = 0.6;
  }, [ready, spinning]);

  const allRings = useMemo(
    () => (zone ? [...rings, { lat: zone.dot[1], lng: zone.dot[0], rgb: '255,214,10', r: 9, speed: 4, period: 900 }] : rings),
    [rings, zone],
  );

  useImperativeHandle(ref, () => {
    const ripple = ([lng, lat], rgb, { r = 5, ms = 1400, speed = 6, period = 450 } = {}) => {
      const d = { lat, lng, rgb, r, speed, period };
      setRings((rs) => [...rs, d]);
      setTimeout(() => setRings((rs) => rs.filter((x) => x !== d)), ms);
    };
    return {
      ripple,
      /** The province pops out of the globe, then settles onto its freshly painted spot. */
      celebrate(province, color) {
        const d = { geometry: province.geometry, color, alt: 0.06 };
        setRising((rs) => [...rs, d]);
        setTimeout(() => {
          d.alt = 0.003; // same object: three-globe tweens the altitude instead of recreating the mesh
          setRising((rs) => [...rs]);
        }, RISE_MS + 150);
        setTimeout(() => setRising((rs) => rs.filter((x) => x !== d)), 2 * RISE_MS + 300);
        ripple(province.dot, '255,214,10', { r: 7, ms: 1600, speed: 7, period: 380 });
      },
      /** `dot` null keeps the current centre and only changes the zoom. */
      flyTo(dot, altitude, ms = 1300) {
        globe.current.pointOfView(dot ? { lat: dot[1], lng: dot[0], altitude } : { altitude }, ms);
      },
      /** Viewport coordinates of a point on the globe. */
      screen([lng, lat]) {
        const { x, y } = globe.current.getScreenCoords(lat, lng, 0.03);
        const rect = globe.current.renderer().domElement.getBoundingClientRect();
        return { x: x + rect.left, y: y + rect.top };
      },
    };
  }, []);

  return (
    <div className={`globe ${spinning ? 'globe-aside' : ''}`}>
      <Globe
        ref={globe}
        width={size[0]}
        height={size[1]}
        backgroundColor="rgba(0,0,0,0)"
        globeMaterial={tex.material}
        atmosphereColor="#c084fc"
        atmosphereAltitude={0.25}
        onGlobeReady={() => setReady(true)}
        onGlobeClick={(hover, ev) => {
          // globe.gl passes coords from a throttled hover raycast that lags quick taps: recompute from the event
          const rect = globe.current.renderer().domElement.getBoundingClientRect();
          const { lat, lng } = globe.current.toGlobeCoords(ev.clientX - rect.left, ev.clientY - rect.top) ?? hover;
          onPick?.([lng, lat], { x: ev.clientX, y: ev.clientY });
        }}
        polygonsData={rising}
        polygonGeoJsonGeometry="geometry"
        polygonCapColor="color"
        polygonSideColor={sideColor}
        polygonStrokeColor={white}
        polygonAltitude="alt"
        polygonsTransitionDuration={RISE_MS}
        ringsData={allRings}
        ringColor={ringColor}
        ringMaxRadius="r"
        ringPropagationSpeed="speed"
        ringRepeatPeriod="period"
      />
    </div>
  );
}
