import * as T from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { CELL, COLUMNS, FALLEN, SIDE, SPAN, type Turn } from "../../../lib/turn.ts";

type Who = "twin" | "worker" | "agent";
type Tone = "live" | "rain" | "amber" | "grey";
type Look = "glass" | "candy";

const RAIN: [number, string][] = [[0, "#ff4d62"], [0.18, "#ff9f1f"], [0.34, "#ffe03a"], [0.5, "#36d977"], [0.66, "#2f9dff"], [0.83, "#7a55ff"], [1, "#ee55d2"]];
const rainAt = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  const i = Math.max(1, RAIN.findIndex(([at]) => at >= k));
  const [a, b] = [RAIN[i - 1]!, RAIN[i]!];
  return new T.Color(a[1]).lerp(new T.Color(b[1]), (k - a[0]) / (b[0] - a[0]));
};

const gl = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
gl.setPixelRatio(1);
gl.toneMapping = T.NeutralToneMapping;
gl.toneMappingExposure = 1.05;

function studio() {
  const s = new T.Scene();
  s.background = new T.Color(0x07080c);
  const box = (w: number, h: number, at: [number, number, number], power: number, colour = 0xffffff) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(colour).multiplyScalar(power), side: T.DoubleSide }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  box(7, 3.4, [-2, 7, 4.5], 13);
  box(1.6, 7, [-7.5, 1, 3], 8, 0xdfeaff);
  box(1.2, 7, [7.5, 0.5, 2.5], 7, 0xffeedd);
  box(9, 2, [0, -6.5, 4], 1.8, 0x8fb8ff);
  box(6, 3, [0, 4, -7], 5, 0xa9c8ff);
  return new T.PMREMGenerator(gl).fromScene(s, 0.018).texture;
}
const env = studio();

function outline(who: Who, inset = 0): T.Vector2[] {
  const pts: T.Vector2[] = [];
  const arc = (cx: number, cy: number, r: number, from: number, to: number, n = 40) => {
    for (let i = 0; i < n; i++) {
      const a = from + ((to - from) * i) / (n - 1);
      pts.push(new T.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
  };
  const P = Math.PI;
  if (who === "agent") arc(0, 0, 1 - inset, 0, 2 * P * (1 - 1 / 160), 160);
  if (who === "worker") {
    const r = 0.52 - inset * 0.75;
    const w = 1 - inset - r;
    const h = 0.95 - inset - r;
    arc(w, h, r, 0, P / 2);
    arc(-w, h, r, P / 2, P);
    arc(-w, -h, r, P, 1.5 * P);
    arc(w, -h, r, 1.5 * P, 2 * P);
  }
  if (who === "twin") {
    const r = 0.534 - inset;
    const R = 0.452;
    for (let i = 0; i < 3; i++) {
      const a = P / 2 + (i * 2 * P) / 3;
      arc(R * Math.cos(a), R * Math.sin(a) - 0.24, r, a - P / 3, a + P / 3);
    }
  }
  return pts;
}

function grown(pts: T.Vector2[], by: number) {
  return pts.map((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length]!;
    const b = pts[(i + 1) % pts.length]!;
    const d = b.clone().sub(a).normalize();
    return new T.Vector2(p.x + d.y * by, p.y - d.x * by);
  });
}

class Closed extends T.Curve<T.Vector3> {
  constructor(private pts: T.Vector2[]) {
    super();
  }
  override getPoint(t: number, to = new T.Vector3()) {
    const all = [...this.pts, this.pts[0]!];
    const len = all.map((_, i) => (i ? all[i]!.distanceTo(all[i - 1]!) : 0));
    const sum = len.reduce((a, b) => a + b);
    let left = (t % 1) * sum;
    for (let i = 1; i < all.length; i++) {
      if (left <= len[i]!) {
        const p = all[i - 1]!.clone().lerp(all[i]!, len[i]! ? left / len[i]! : 0);
        return to.set(p.x, p.y, 0);
      }
      left -= len[i]!;
    }
    return to.set(all[0]!.x, all[0]!.y, 0);
  }
}

function puff(who: Who, inset: number, depth: number, round: number) {
  const g = new T.ExtrudeGeometry(new T.Shape(outline(who, inset + round)), { depth, bevelEnabled: true, bevelSize: round, bevelThickness: round * 0.92, bevelSegments: 28, curveSegments: 40, steps: 1 });
  g.translate(0, 0, -depth / 2);
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

function paint(g: T.BufferGeometry, colourAt: (x: number, y: number) => T.Color) {
  const p = g.getAttribute("position");
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) colourAt(p.getX(i), p.getY(i)).toArray(c, i * 3);
  g.setAttribute("color", new T.BufferAttribute(c, 3));
  return g;
}

function rainMap() {
  const n = 512;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  const img = g.createImageData(n, n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2.6 - 1.3;
      const y = 1.3 - (j / (n - 1)) * 2.6;
      const w = Math.max(0, 1 - Math.hypot(x, y + 0.08) / 1.05);
      const wide = 0.03 + 0.42 * w * w * (3 - 2 * w);
      const k = new T.Color(0, 0, 0);
      for (let q = -10; q <= 10; q++) k.add(rainAt((x + y) / 3.1 + 0.5 + (q / 10) * wide));
      k.multiplyScalar(1 / 21).convertLinearToSRGB();
      img.data.set([k.r * 255, k.g * 255, k.b * 255, 255], (j * n + i) * 4);
    }
  g.putImageData(img, 0, 0);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
const RAIN_MAP = rainMap();

function planar(g: T.BufferGeometry) {
  const p = g.getAttribute("position");
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) uv.set([(p.getX(i) + 1.3) / 2.6, (p.getY(i) + 1.3) / 2.6], i * 2);
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  return g;
}

function smoothPuff(who: Who, depth: number, round: number) {
  const ring = outline(who, round);
  const steps = 48;
  const cap = 24;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const dirs = grown(ring, 1).map((p, i) => p.clone().sub(ring[i]!).normalize());
  const centre = new T.Vector2(0, who === "twin" ? -0.24 : 0);
  const rows = steps + cap;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i < ring.length; i++) {
      const at = ring[i]!;
      const d = dirs[i]!;
      if (j <= steps) {
        const a = (j / steps) * (Math.PI / 2);
        pos.push(at.x + d.x * Math.cos(a) * round, at.y + d.y * Math.cos(a) * round, depth / 2 + Math.sin(a) * round * 0.92);
        nor.push(d.x * Math.cos(a), d.y * Math.cos(a), Math.sin(a));
      } else {
        const q = at.clone().lerp(centre, (j - steps) / cap);
        pos.push(q.x, q.y, depth / 2 + round * 0.92);
        nor.push(0, 0, 1);
      }
    }
  const n = ring.length;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      idx.push(j * n + i, j * n + k, (j + 1) * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i);
    }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

const FLAT: Record<Exclude<Tone, "rain">, Record<Who, string>> = {
  live: { twin: "#4fb3ff", worker: "#2f9dff", agent: "#9ed4ff" },
  amber: { twin: "#ffb347", worker: "#ffa52e", agent: "#ffb347" },
  grey: { twin: "#565c6b", worker: "#565c6b", agent: "#565c6b" },
};

function build(who: Who, tone: Tone, look: Look) {
  const all = new T.Group();
  const flat = tone === "rain" ? null : new T.Color(FLAT[tone][who]);
  const colourAt = (x: number, y: number) => flat ?? rainAt((x + y) / 3.1 + 0.5);
  const gloss = (o: T.MeshPhysicalMaterialParameters) => new T.MeshPhysicalMaterial({ envMap: env, clearcoat: 1, clearcoatRoughness: 0.03, roughness: 0.22, metalness: 0, ...o });
  const add = (g: T.BufferGeometry, m: T.Material, z = 0) => {
    const o = new T.Mesh(g, m);
    o.position.z = z;
    all.add(o);
  };
  if (look === "glass") {
    const r = who === "twin" ? 0.15 : 0.145;
    add(paint(new T.TubeGeometry(new Closed(outline(who, r)), 420, r, 40, true), colourAt), gloss({ vertexColors: true, roughness: 0.28, envMapIntensity: 1.05 }));
    add(puff(who, r * 1.1, 0.02, 0.17), gloss({ color: 0x0a0c12, emissive: 0x2d2b2c, roughness: 0.12, envMapIntensity: 0.75 }), -0.03);
  } else add(planar(smoothPuff(who, 0.12, who === "twin" ? 0.36 : 0.5)), gloss({ ...(flat ? { color: flat } : { map: RAIN_MAP }), side: T.DoubleSide, roughness: 0.3, sheen: 0.4, envMapIntensity: 1.05 }));
  return all;
}


const UNIT = 26.5;
const LOW = -1 / UNIT;
const REST = { x: -0.1, y: 0.12 };
const BODIES: Record<Who, { eye: { gap: number; y: number }; bottom: number; middle: number; roll: number; tones: Tone[] }> = {
  twin: { eye: { gap: 5.5 / UNIT, y: -6 / UNIT }, bottom: 1, middle: -0.24, roll: 1.75, tones: ["rain", "grey"] },
  worker: { eye: { gap: 9 / UNIT, y: 0 }, bottom: 0.95, middle: 0, roll: 1.3, tones: ["live", "rain", "amber", "grey"] },
  agent: { eye: { gap: 9 / UNIT, y: 0 }, bottom: 1, middle: 0, roll: 1.3, tones: ["live", "grey"] },
};
const DEPTH: Record<Look, number> = { glass: 0.15, candy: 0.4 };

function stage(who: Who, tone: Tone, look: Look) {
  const scene = new T.Scene();
  const body = build(who, tone, look);
  const key = new T.DirectionalLight(0xffffff, 1.5);
  key.position.set(-2.5, 4, 5);
  scene.add(body, key, new T.AmbientLight(0xffffff, 0.35));
  const half = SPAN / UNIT / 2;
  const camera = new T.OrthographicCamera(-half, half, half, -half, 0.1, 40);
  camera.position.set(0, 0, 7.6);
  return { scene, body, camera };
}

function lieDown(body: T.Object3D, who: Who) {
  const { middle, roll } = BODIES[who];
  body.rotation.set(REST.x, -0.3, roll);
  const centre = new T.Vector3(0, middle, 0);
  body.position.copy(centre).sub(centre.clone().applyEuler(body.rotation));
  body.position.y += LOW;
}

function sheetOf(who: Who, tone: Tone, look: Look): string {
  const { scene, body, camera } = stage(who, tone, look);
  gl.setSize(CELL * 2, CELL * 2, false);
  const sheet = document.createElement("canvas");
  sheet.width = CELL * COLUMNS;
  sheet.height = CELL * Math.ceil((FALLEN + 1) / COLUMNS);
  const c = sheet.getContext("2d");
  if (!c) throw new Error("no canvas");
  c.imageSmoothingQuality = "high";
  for (let i = 0; i <= FALLEN; i++) {
    body.position.set(0, LOW, 0);
    body.rotation.set(REST.x, REST.y + T.MathUtils.degToRad(i - SIDE), 0);
    if (i === FALLEN) lieDown(body, who);
    gl.render(scene, camera);
    c.drawImage(gl.domElement, (i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL, CELL, CELL);
  }
  return sheet.toDataURL("image/webp", 0.8);
}

function turnOf(who: Who, look: Look): Turn {
  const { eye, bottom, roll } = BODIES[who];
  const body = new T.Object3D();
  lieDown(body, who);
  const fallen = (side: -1 | 1): [number, number] => {
    const at = new T.Vector3(side * eye.gap, eye.y, DEPTH[look]).applyEuler(body.rotation).add(body.position);
    return [Math.round((32 + at.x * UNIT) * 10) / 10, Math.round((32 - at.y * UNIT) * 10) / 10];
  };
  return { eye: [eye.gap, eye.y, DEPTH[look]], bend: 0, camera: null, scale: UNIT, floor: 33 + bottom * UNIT, rise: UNIT, fall: [fallen(-1), fallen(1)], roll: -roll };
}

const sheets: Record<string, string> = {};
const turns: Record<string, Turn> = {};
for (const look of ["glass", "candy"] as const)
  for (const who of ["twin", "worker", "agent"] as const)
    for (const tone of BODIES[who].tones) {
      sheets[`${look}-${who}-${tone}`] = sheetOf(who, tone, look);
      turns[`${look}-${who}-${tone}`] = turnOf(who, look);
    }
const out = document.createElement("pre");
out.id = "faces";
out.textContent = JSON.stringify({ sheets, turns });
document.body.append(out);
