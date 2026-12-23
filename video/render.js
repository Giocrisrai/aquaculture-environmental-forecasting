// Dibuja el video explicativo cuadro a cuadro. `?at=12.5` muestra solo ese segundo.
// La escena 3D es una ilustración; las cifras salen de data.json y de web/oxygen.js.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { solubility, minimumOxygen } from "/web/oxygen.js";

const FPS = 60, W = 2560, H = 1440;
const T = { title: 0, sensors: 7, squeeze: 18, forecast: 33, skill: 50, use: 63, limits: 76, end: 87, total: 94 };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { const u = clamp(x); return u * u * (3 - 2 * u); };
const mix = (a, b, u) => a + (b - a) * u;
const status = document.getElementById("status");
const out = document.getElementById("out"), g = out.getContext("2d");
function seeded(s) { return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ------------------------------------------------------------------ escena
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 3000);
const AIR = new THREE.Color("#b9cbd6"), DEEP = new THREE.Color("#0b4a5e");
scene.fog = new THREE.FogExp2(AIR.clone(), 0.0016);
const sun = new THREE.DirectionalLight("#fff0d8", 2.6);
sun.position.set(-60, 70, -90);
const hemi = new THREE.HemisphereLight("#d9ecf5", "#24434a", 1.5);
scene.add(sun, hemi);

const NOISE = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }`;

const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: "varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `varying vec3 d; ${NOISE}
    void main(){ vec3 n=normalize(d); float y=max(n.y,0.);
      vec3 c=mix(vec3(.80,.80,.76),vec3(.25,.43,.60),pow(y,.45));
      float s=max(dot(n,normalize(vec3(-60.,34.,-90.))),0.); c+=vec3(1.,.72,.42)*(.35*pow(s,8.)+.5*pow(s,90.));
      float cl=smoothstep(.45,.85,fbm(n.xz/(y+.16)*1.6)); c=mix(c,vec3(.93,.92,.90),cl*.55*smoothstep(.02,.25,y));
      gl_FragColor=vec4(c,1.); #include <colorspace_fragment>
    }`.replace("#include", "\n#include"),
}));
scene.add(sky);

// Montañas a los dos lados del fiordo
{
  const r = seeded(4), P = Array.from({ length: 512 }, r);
  const v = (x, z) => { const X = Math.floor(x), Z = Math.floor(z), a = x - X, b = z - Z, s = (t) => t * t * (3 - 2 * t);
    const q = (i, j) => P[(((i * 57 + j * 131) % 512) + 512) % 512];
    return mix(mix(q(X, Z), q(X + 1, Z), s(a)), mix(q(X, Z + 1), q(X + 1, Z + 1), s(a)), s(b)); };
  const ridge = (x, z) => { let a = 1, f = 1, s = 0; for (let i = 0; i < 7; i++) { s += a * (1 - Math.abs(2 * v(x * f, z * f) - 1)); a *= 0.48; f *= 2.07; } return s; };
  const geo = new THREE.PlaneGeometry(2600, 2000, 520, 400).rotateX(-Math.PI / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i) - 500;
    const shore = 170 + 60 * Math.sin(z / 210) + 0.05 * Math.abs(z);
    const inland = Math.max(Math.abs(x + 30 * Math.sin(z / 330)) - shore, z < -1150 ? (-1150 - z) * 0.9 : -1e9);
    const y = inland < 0 ? -30 : -6 + Math.min(1, inland / 330) * (ridge(x / 260, z / 260) - 0.45) * 210 + 8 * ridge(x / 40, z / 40) * Math.min(1, inland / 60);
    p.setY(i, y); p.setZ(i, z);
    c.set("#22382c").lerp(new THREE.Color("#5a605c"), ease((y - 90) / 90)).lerp(new THREE.Color("#eef3f6"), ease((y - 165) / 45));
    c.multiplyScalar(0.75 + 0.5 * v(x / 9, z / 9)); c.toArray(col, i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const land = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  land.name = "land"; scene.add(land);
}

// Agua: olas suaves y dos caras, una vista desde el aire y otra desde abajo
const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 700, 700).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms: { t: { value: 0 }, fogC: { value: new THREE.Color() }, fogD: { value: 0 } },
  vertexShader: `uniform float t; varying vec3 w;
    void main(){ w=(modelMatrix*vec4(position,1.)).xyz;
      float k=exp(-length(w.xz)/260.);
      w.y+=k*(.16*sin(w.x*.21+t*.9)+.12*sin(w.z*.33-w.x*.12+t*1.2)+.05*sin(w.x*.8+w.z*.6+t*2.));
      gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
  fragmentShader: `uniform float t,fogD; uniform vec3 fogC; varying vec3 w; ${NOISE}
    float hh(vec2 p){ return fbm(p*.55+vec2(t*.10,t*.06))+.5*fbm(p*1.7-vec2(t*.16,-t*.1)); }
    vec3 skyc(vec3 r){ float y=max(r.y,0.); vec3 c=mix(vec3(.80,.80,.76),vec3(.25,.43,.60),pow(y,.45));
      float s=max(dot(r,normalize(vec3(-60.,34.,-90.))),0.); return c+vec3(1.,.72,.42)*(.35*pow(s,8.)+1.6*pow(s,220.)); }
    void main(){ vec3 v=w-cameraPosition; float d=length(v); v/=d; float e=.06+d*.0012;
      float a=hh(w.xz), amp=.42/(1.+d*.012);
      vec3 n=normalize(vec3(-(hh(w.xz+vec2(e,0.))-a)/e*amp,1.,-(hh(w.xz+vec2(0.,e))-a)/e*amp)); vec3 c;
      if(cameraPosition.y>0.){ vec3 r=reflect(v,n); r.y=abs(r.y); float f=.03+.97*pow(1.-max(dot(-v,n),0.),5.);
        float hill=smoothstep(.34,.10,r.y)*.62; vec3 s=mix(skyc(r),vec3(.12,.19,.18),hill);
        c=mix(vec3(.010,.085,.095),s,f); }
      else { float up=max(dot(v,n),0.); float win=smoothstep(.60,.74,up+.10*(a-.7));
        c=mix(vec3(.02,.20,.25),vec3(.62,.93,.92),win); c+=.10*pow(a,3.); }
      c=mix(c,fogC,1.-exp(-fogD*fogD*d*d)); gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
}));
scene.add(water);

// Jaula: anillos flotantes, barandas y red
const R = 9, DEPTH = 13, pen = new THREE.Group();
{
  const black = new THREE.MeshStandardMaterial({ color: "#1b2226", roughness: 0.55 });
  for (const [r, y, th] of [[R, 0.12, 0.2], [R + 0.75, 0.12, 0.2], [R, 1.15, 0.05]])
    pen.add(new THREE.Mesh(new THREE.TorusGeometry(r, th, 16, 160).rotateX(Math.PI / 2).translate(0, y, 0), black));
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    pen.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.1, 8).translate(R * Math.cos(a), 0.6, R * Math.sin(a)), black));
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.22), new THREE.MeshStandardMaterial({ color: "#e8a12a", roughness: 0.6 }));
    b.position.set((R + 0.37) * Math.cos(a), 0.36, (R + 0.37) * Math.sin(a)); b.rotation.y = -a; pen.add(b);
  }
  const pts = [], N = 150, M = 70, rad = (y) => R * (y > -10 ? 1 : 1 - 0.32 * ((-y - 10) / (DEPTH - 10)) ** 2);
  const at = (i, j) => { const a = (i / N) * Math.PI * 2, y = -(j / M) * DEPTH; return [rad(y) * Math.cos(a), y, rad(y) * Math.sin(a)]; };
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) pts.push(...at(i, j), ...at(i, j + 1), ...at(i, j), ...at(i + 1, j));
  const net = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  pen.add(new THREE.LineSegments(net, new THREE.LineBasicMaterial({ color: "#a9d6d6", transparent: true, opacity: 0.2 })));
}
scene.add(pen);

// Sensores a 5 y 10 m, colgados de un cable
const SENSOR = [6.2, 5.2];
{
  const [x, z] = SENSOR;
  pen.add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 10.6, 8).translate(x, -4.9, z), new THREE.MeshStandardMaterial({ color: "#d8e2e4" })));
  for (const y of [-5, -10]) {
    pen.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.5, 8, 20).translate(x, y, z), new THREE.MeshStandardMaterial({ color: "#f4b53f", roughness: 0.35, emissive: "#6b3f00" })));
    pen.add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12).translate(x, y - 0.5, z), new THREE.MeshBasicMaterial({ color: "#8dfbe0" })));
  }
}

// Salmones: cuerpo con aletas; el sombreador los hace ondular
const FISH = 520, swim = { value: 0 };
const fish = (() => {
  const body = new THREE.SphereGeometry(1, 28, 18), p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), k = x < 0 ? 1 - 0.66 * Math.pow(-x, 1.7) : 1;
    p.setXYZ(i, x * 0.42, p.getY(i) * 0.105 * k, p.getZ(i) * 0.055 * k);
  }
  const fin = (pts) => { const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); return new THREE.ShapeGeometry(s); };
  const parts = [body, fin([[-0.38, 0.03], [-0.56, 0.14], [-0.51, 0], [-0.56, -0.14], [-0.38, -0.03]]),
    fin([[0.06, 0.09], [-0.05, 0.17], [-0.10, 0.08]]), fin([[-0.12, -0.08], [-0.21, -0.13], [-0.2, -0.06]]), fin([[-0.24, 0.05], [-0.29, 0.085], [-0.29, 0.045]])]
    .map((x) => { const n = x.index ? x.toNonIndexed() : x; n.deleteAttribute("uv"); return n; });
  const geo = mergeGeometries(parts), q = geo.attributes.position, col = new Float32Array(q.count * 3), c = new THREE.Color(), r = seeded(9);
  for (let i = 0; i < q.count; i++) {
    const y = q.getY(i) / 0.1;
    c.set("#e9f1f2").lerp(new THREE.Color("#8fa9b0"), ease((y + 0.35) / 0.5)).lerp(new THREE.Color("#2b434c"), ease((y - 0.05) / 0.5));
    if (y > 0.1 && r() < 0.06) c.multiplyScalar(0.5);
    c.toArray(col, i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const rnd = seeded(21), ph = new Float32Array(FISH); for (let i = 0; i < FISH; i++) ph[i] = rnd() * 6.283;
  geo.setAttribute("ph", new THREE.InstancedBufferAttribute(ph, 1));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.swim = swim;
    s.vertexShader = "attribute float ph; uniform float swim;\n" + s.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n float u=.42-position.x; transformed.z+=.085*u*u*1.6*sin(swim*7.+ph-u*5.);");
  };
  const m = new THREE.InstancedMesh(geo, mat, FISH); m.frustumCulled = false; return m;
})();
scene.add(fish);
const school = (() => { const r = seeded(77); return Array.from({ length: FISH }, () => ({
  a: r() * 6.283, r: 2.2 + 5.7 * Math.sqrt(r()), y: -1.6 - 9.2 * r(), v: 0.75 + 0.35 * r(), s: 0.85 + 0.45 * r(), k: r() * 6.283 })); })();
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), EU = new THREE.Euler(), V3 = new THREE.Vector3(), SC = new THREE.Vector3();
function moveFish(t) {
  swim.value = t;
  school.forEach((f, i) => {
    const at = (u) => { const a = f.a + (f.v / f.r) * u, r = f.r + 0.45 * Math.sin(u * 0.31 + f.k); return [r * Math.cos(a), f.y + 0.35 * Math.sin(u * 0.23 + 2 * f.k), r * Math.sin(a)]; };
    const p = at(t), q = at(t + 0.05), dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
    EU.set(0, Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz)), "YXZ");
    fish.setMatrixAt(i, M4.compose(V3.set(...p), Q.setFromEuler(EU), SC.setScalar(f.s)));
  });
  fish.instanceMatrix.needsUpdate = true;
}

// Partículas en suspensión y rayos de luz bajo el agua
const motes = (() => { const r = seeded(5), p = []; for (let i = 0; i < 2600; i++) p.push((r() - 0.5) * 60, -r() * 20 - 0.4, (r() - 0.5) * 60);
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ color: "#cfeee9", size: 0.035, transparent: true, opacity: 0.5, depthWrite: false })); })();
const rays = new THREE.Group();
{ const r = seeded(31);
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.8 + 2.2 * r(), 22).translate(0, -11, 0), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { o: { value: 0 } },
      vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: "varying vec2 u; uniform float o; void main(){ float e=sin(u.x*3.1416); gl_FragColor=vec4(vec3(.55,.95,.90),o*e*e*u.y*u.y); }" }));
    m.position.set((r() - 0.5) * 46, 0, (r() - 0.5) * 46); m.rotation.set(0.16, r() * 0.6 - 0.3, 0.32); m.userData.k = r() * 6.3; rays.add(m);
  } }
scene.add(motes, rays);

// ------------------------------------------------------------------ cámara
const SHOTS = [ // segundo, posición, hacia dónde mira
  [0, [25, 4.6, 33], [-3, 3.2, 0]], [5.4, [19, 2.6, 25], [-1, 1.0, 0]], [7.4, [17, -3.2, 19], [1.5, -5.5, 4]],
  [12, [14.8, -6.6, 14.2], [3.6, -7.3, 7.2]], [17, [14.3, -6.8, 13.7], [3.7, -7.4, 7.2]], [20, [15.5, -6, 12], [1.5, -6, 0]], [33, [2, -7, 20], [0, -5.4, 0]],
  [50, [-17, -8, 11], [0, -5, 0]], [63, [-15, -5, -13], [0, -6, 0]], [76, [12, -9, -16], [0, -4.6, 0]], [86.2, [19, -3.4, 14], [0, -2, 0]],
  [88.6, [24, 3.4, 27], [-2, 1.8, 0]], [94, [28, 6, 33], [-4, 3.4, 0]]];
function aim(t) {
  let i = 0; while (i < SHOTS.length - 2 && t > SHOTS[i + 1][0]) i++;
  const [t0, p0, l0] = SHOTS[i], [t1, p1, l1] = SHOTS[i + 1], u = ease((t - t0) / (t1 - t0));
  camera.position.set(...p0.map((x, k) => mix(x, p1[k], u)));
  camera.lookAt(...l0.map((x, k) => mix(x, l1[k], u)));
  const under = camera.position.y < 0;
  scene.fog.color.copy(under ? DEEP : AIR); scene.fog.density = under ? 0.034 : 0.0011;
  scene.background = under ? DEEP : null; sky.visible = !under; scene.getObjectByName("land").visible = !under;
  motes.visible = rays.visible = under;
  hemi.color.set(under ? "#a8f0ea" : "#d9ecf5"); hemi.groundColor.set(under ? "#0c3f52" : "#24434a"); hemi.intensity = under ? 2.4 : 1.5;
  sun.intensity = under ? 2.9 : 2.6; renderer.toneMappingExposure = under ? 1.05 : 0.95;
  water.material.uniforms.t.value = t; water.material.uniforms.fogC.value.copy(scene.fog.color); water.material.uniforms.fogD.value = scene.fog.density;
  for (const m of rays.children) m.material.uniforms.o.value = 0.10 + 0.07 * Math.sin(t * 0.7 + m.userData.k);
  motes.position.set(0.12 * t, 0.15 * Math.sin(t * 0.2), 0);
}

// ------------------------------------------------------------------ textos y gráficos, en 1280 × 720
const FONT = '-apple-system, "SF Pro Display", Inter, system-ui, sans-serif', MONO = 'ui-monospace, "SF Mono", Menlo, monospace';
const INK = "#f3f8f9", SOFT = "#c9dade", BLUE = "#6fb4ff", ORANGE = "#ff9a5c";
function text(s, x, y, size, { weight = 500, color = INK, align = "left", font = FONT } = {}) {
  g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); return g.measureText(s).width;
}
function fade(a, draw) { if (a <= 0) return; g.save(); g.globalAlpha *= clamp(a); draw(); g.restore(); }
function panel(x, y, w, h, a = 0.78) { g.fillStyle = `rgba(5,27,36,${a})`; g.beginPath(); g.roundRect(x, y, w, h, 16); g.fill(); }
function line(pts, color, width = 3, dash = []) { g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineJoin = "round"; g.lineCap = dash.length ? "butt" : "round"; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]); }
function dot(x, y, color, r = 6) { g.fillStyle = "#06202a"; g.beginPath(); g.arc(x, y, r + 2.5, 0, 7); g.fill(); g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
const within = (t, a, b, f = 0.5) => Math.min(ease((t - a) / f), ease((b - t) / f));
function heading(title, sub) { text(title, 80, 92, 38, { weight: 700 }); if (sub) text(sub, 80, 126, 20, { color: SOFT }); }
function project(x, y, z) { V3.set(x, y, z).project(camera); return [(V3.x + 1) * 640, (1 - V3.y) * 360]; }
const day = (d) => new Date(`${d}T00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

function sceneTitle(t) {
  fade(within(t, 0.4, 6.2, 0.8), () => {
    const s = g.createLinearGradient(0, 0, 760, 0); s.addColorStop(0, "rgba(4,22,30,.72)"); s.addColorStop(1, "rgba(4,22,30,0)"); g.fillStyle = s; g.fillRect(0, 0, 800, 720);
    text("Fjordwatch", 80, 190, 76, { weight: 750 });
    text("Early warning of sea temperature and oxygen", 82, 240, 27, { color: INK });
    text("for salmon farms in southern Chile", 82, 276, 27, { color: INK });
  });
}
function sceneSensors(t) {
  const u = t - T.sensors;
  fade(within(u, 1.2, 10.8), () => {
    panel(56, 48, 620, 116); text("Chile asks salmon farms to measure", 80, 92, 28, { weight: 700 });
    text("oxygen, temperature and salinity in real time, at 5 and 10 metres.", 80, 130, 18.5, { color: SOFT });
  });
  for (const [y, label, at] of [[-5, "5 m", 3], [-10, "10 m", 3.8]]) fade(within(u, at, 10.8), () => {
    const [x, py] = project(SENSOR[0], y, SENSOR[1]);
    line([[x + 16, py], [x + 74, py]], "#8dfbe0", 2); panel(x + 76, py - 23, 92, 46, 0.86); text(label, x + 122, py + 8, 23, { weight: 700, align: "center" });
  });
  fade(within(u, 6, 10.8), () => { panel(56, 604, 690, 68); text("Sensors tell you about now. What about next week?", 80, 646, 25, { weight: 650 }); });
}
function sceneSqueeze(t) {
  const u = t - T.squeeze, X = (c) => 130 + ((c - 7) / 12) * 640, Y = (o) => 610 - ((o - 3) / 7) * 420, c = 7 + 12 * ease((u - 2.2) / 7.5);
  fade(within(u, 0.2, 14.8), () => {
    heading("Warm water squeezes the fish from both sides", "Oxygen in mg/L as the water warms from 7 to 19 °C, at salinity 32");
    panel(56, 150, 1168, 516);
    for (let o = 4; o <= 10; o += 2) { line([[130, Y(o)], [770, Y(o)]], "rgba(255,255,255,.12)", 1); text(o, 116, Y(o) + 6, 16, { color: SOFT, align: "right" }); }
    for (const k of [7, 10, 13, 16, 19]) text(`${k} °C`, X(k), 640, 16, { color: SOFT, align: "center" });
    const temps = Array.from({ length: 121 }, (_, i) => 7 + i / 10).filter((v) => v <= c + 1e-6);
    const top = temps.map((k) => [X(k), Y(solubility(k, 32))]), low = temps.map((k) => [X(k), Y(minimumOxygen(k, 32))]);
    g.fillStyle = "rgba(111,180,255,.13)"; g.beginPath(); [...top, ...[...low].reverse()].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill();
    line(top, BLUE, 4); line(low, ORANGE, 4); dot(...top.at(-1), BLUE); dot(...low.at(-1), ORANGE);
    const a = solubility(c, 32), b = minimumOxygen(c, 32);
    text(`${c.toFixed(0)} °C`, 830, 232, 50, { weight: 720 });
    dot(838, 283, BLUE, 5); text("the water can hold", 856, 290, 20, { color: SOFT }); text(`${a.toFixed(1)} mg/L`, 830, 332, 34, { weight: 700 });
    dot(838, 377, ORANGE, 5); text("the fish need, to eat fully", 856, 384, 20, { color: SOFT }); text(`${b.toFixed(1)} mg/L`, 830, 426, 34, { weight: 700 });
    text("room left", 830, 484, 20, { color: SOFT }); text(`${(a - b).toFixed(1)} mg/L`, 830, 536, 46, { weight: 740, color: "#8dfbe0" });
    text("Need: Remen et al. 2016, straight line between 7 and 19 °C.", 830, 606, 13.5, { color: SOFT }); text("Capacity: Garcia and Gordon 1992.", 830, 626, 13.5, { color: SOFT });
  });
}
function sceneForecast(t, data) {
  const u = t - T.forecast;
  const list = ["reloncavi", "aysen", "clarence"].map((id) => data.zones.find((z) => z.id === id)), each = 5.6;
  list.forEach((z, i) => fade(within(u, i * each + 0.1, (i + 1) * each + (i === 2 ? 0 : 0.1), 0.45), () => {
    const v = u - i * each, h = z.history, p = z.forecast, n = 45, past = h.temperature_c.slice(-n), dates = [...h.date.slice(-n), ...p.date];
    const all = [...past.filter((x) => x !== null), ...p.low, ...p.high], lo = Math.floor(Math.min(...all)), hi = Math.ceil(Math.max(...all));
    const X = (k) => 120 + (k / (dates.length - 1)) * 1060, Y = (c) => 590 - ((c - lo) / (hi - lo)) * 360;
    heading(z.name, "Sea surface temperature, daily mean: the last 45 days and the seven ahead"); panel(56, 150, 1168, 516);
    const st = hi - lo > 6 ? 2 : 1; for (let c = lo; c <= hi; c += st) { line([[120, Y(c)], [1180, Y(c)]], "rgba(255,255,255,.12)", 1); text(`${c} °C`, 108, Y(c) + 5, 15, { color: SOFT, align: "right" }); }
    for (const k of [0, 15, 30, n - 1, dates.length - 1]) text(day(dates[k]), X(k), 628, 15, { color: SOFT, align: "center" });
    const shown = ease(v / 1.6) * (n - 1), pts = past.map((c, k) => [X(k), Y(c), c]).filter((q, k) => q[2] !== null && k <= shown);
    line(pts, BLUE, 3.5);
    const f = ease((v - 1.7) / 1.2), last = past.at(-1), k0 = n - 1;
    if (f > 0) {
      g.save(); g.beginPath(); g.rect(X(k0) - 6, 150, (X(dates.length - 1) - X(k0)) * f + 12, 516); g.clip();
      const up = [[X(k0), Y(last)], ...p.high.map((c, k) => [X(k0 + 1 + k), Y(c)])], dn = [[X(k0), Y(last)], ...p.low.map((c, k) => [X(k0 + 1 + k), Y(c)])];
      g.fillStyle = "rgba(111,180,255,.26)"; g.beginPath(); [...up, ...dn.reverse()].forEach(([x, y], q) => (q ? g.lineTo(x, y) : g.moveTo(x, y))); g.fill();
      line([[X(k0), Y(last)], ...p.temperature_c.map((c, k) => [X(k0 + 1 + k), Y(c)])], INK, 3.5, [9, 6]); g.restore();
      line([[X(k0), 190], [X(k0), 600]], "rgba(255,255,255,.35)", 1.2, [3, 5]); text("latest day", X(k0) - 10, 204, 15, { color: SOFT, align: "right" });
    }
    fade((v - 2.7) / 0.5, () => { const w = Math.max(...p.minimum_oxygen_mg_l);
      panel(150, 172, 452, 88, 0.92); text(`${p.temperature_c.at(-1).toFixed(1)} °C in seven days`, 170, 206, 23, { weight: 700 });
      text(`between ${p.low.at(-1).toFixed(1)} and ${p.high.at(-1).toFixed(1)}. The fish will need ${w.toFixed(1)} mg/L.`, 170, 238, 17, { color: SOFT }); });
  }));
}
const NAMES = { persistence: "Same as today", "damped anomaly": "Season plus fading anomaly", ridge: "Linear model", "Chronos-3 mini": "Chronos-3 mini (pretrained AI)" };
function sceneSkill(t, data) {
  const u = t - T.skill, keys = Object.keys(data.zones[0].evaluation.mae);
  const rows = keys.map((k) => [NAMES[k] ?? k, mean(data.zones.map((z) => mean(z.evaluation.mae[k])))]).sort((a, b) => b[1] - a[1]);
  const base = rows.find((r) => r[0] === NAMES.persistence)[1], used = mean(data.zones.map((z) => mean(z.evaluation.mae[z.evaluation.model])));
  const origins = Math.min(...data.zones.map((z) => z.evaluation.test_origins)), cover = mean(data.zones.map((z) => z.evaluation.coverage));
  fade(within(u, 0.2, 12.8), () => {
    heading("The models compete, on days they have not seen", `Average error over seven days, in °C, five areas, ${origins} past start days in each`); panel(56, 150, 1168, 516);
    rows.forEach(([name, v], i) => { const y = 196 + i * 62, w = (v / rows[0][1]) * 600 * ease((u - 0.7 - i * 0.25) / 1);
      text(name, 88, y + 23, 19); g.fillStyle = name === NAMES.persistence ? "#8aa3ab" : BLUE; g.beginPath(); g.roundRect(410, y, Math.max(w, 1), 34, [0, 5, 5, 0]); g.fill();
      fade((u - 1.5 - i * 0.25) / 0.4, () => text(v.toFixed(2), 422 + w, y + 24, 20, { weight: 700 })); });
    fade((u - 3.6) / 0.6, () => { text(`${(100 * (1 - used / base)).toFixed(0)}% better`, 88, 520, 46, { weight: 740, color: "#8dfbe0" });
      text("than assuming nothing changes. A real gain, and a modest one.", 88, 556, 20, { color: SOFT }); });
    fade((u - 5.4) / 0.6, () => text(`The 80% band held the real value ${(100 * cover).toFixed(0)}% of the time.`, 88, 594, 20, { color: SOFT }));
    fade((u - 7) / 0.6, () => text("Every published forecast is stored and scored when the real value arrives.", 88, 632, 20, { color: SOFT }));
  });
}
function sceneUse(t) {
  const u = t - T.use, sat = 100 * 4.5 / solubility(15, 32), need = minimumOxygen(15, 32);
  const cards = [["On the web", "A daily dashboard. Drop your sensor", "CSV: it never leaves your browser.", "time,temperature_c,salinity_psu,oxygen_mg_l"],
    ["From your software", "A REST API for any point at sea,", "with Docker or plain Python.", "GET /oxygen?temperature=15&oxygen=4.5"],
    ["From an AI agent", "An MCP server with the same numbers,", "so an assistant does not guess.", `check_oxygen(temperature_c=15, oxygen_mg_l=4.5)`]];
  fade(within(u, 0.2, 12.8), () => {
    heading("Three ways to use it");
    cards.forEach(([a, b, c, d], i) => fade(ease((u - 0.5 - i * 1.1) / 0.6), () => { const y = 128 + i * 132;
      panel(56, y, 1168, 116); text(a, 84, y + 44, 26, { weight: 700 }); text(b, 84, y + 74, 17.5, { color: SOFT }); text(c, 84, y + 97, 17.5, { color: SOFT });
      g.fillStyle = "rgba(0,0,0,.38)"; g.beginPath(); g.roundRect(520, y + 28, 676, 60, 10); g.fill(); text(d, 544, y + 65, 19.5, { font: MONO, color: "#aef5e4" }); }));
    fade(ease((u - 4.6) / 0.6), () => { panel(56, 536, 1168, 130, 0.88); text("LOW", 84, 616, 52, { weight: 760, color: ORANGE });
      text(`4.5 mg/L at 15 °C is ${sat.toFixed(0)}% saturation.`, 240, 594, 23, { weight: 600 }); text(`The fish need at least ${need.toFixed(1)} mg/L to eat at their maximum.`, 240, 628, 21, { color: SOFT }); });
  });
}
function sceneLimits(t) {
  const u = t - T.limits, L = [["Not tested at a farm yet", "It supports a decision. It does not replace your sensors or your vet."],
    ["Surface temperature, in cells of about 8 km", "From satellite and models. Farms measure at 5 and 10 metres."],
    ["It does not forecast oxygen in the water", "It tells you how much the fish will need, to compare with what you measure."]];
  fade(within(u, 0.2, 10.2), () => { heading("What it does not do");
    L.forEach(([a, b], i) => fade(ease((u - 0.5 - i * 1.2) / 0.6), () => { const y = 140 + i * 158; panel(56, y, 1168, 138); text(a, 88, y + 60, 29, { weight: 700 }); text(b, 88, y + 98, 21, { color: SOFT }); })); });
}
function sceneEnd(t, data) {
  fade(ease((t - T.end - 1.2) / 0.8), () => {
    const s = g.createLinearGradient(0, 0, 900, 0); s.addColorStop(0, "rgba(4,22,30,.82)"); s.addColorStop(1, "rgba(4,22,30,0)"); g.fillStyle = s; g.fillRect(0, 0, 940, 720);
    text("See today's forecast", 80, 170, 54, { weight: 750 });
    text("giocrisrai.github.io/aquaculture-environmental-forecasting", 82, 220, 22, { font: MONO, color: "#aef5e4" });
    text("Open source, MIT licence. No account or key.", 82, 266, 23);
    text(`Figures of ${day(data.generated.slice(0, 10))} ${data.generated.slice(0, 4)}. Data: Open-Meteo, MeteoFrance and Copernicus Marine.`, 82, 640, 15, { color: SOFT });
    text("The 3D scene is an illustration, not a simulation.", 82, 662, 15, { color: SOFT });
  });
}

async function main() {
  const data = await (await fetch("data.json")).json();
  const draw = (t) => {
    aim(t); moveFish(t + 40); renderer.render(scene, camera);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.drawImage(renderer.domElement, 0, 0); g.setTransform(2, 0, 0, 2, 0, 0);
    const dim = Math.min(ease((t - T.squeeze) / 0.7), ease((T.end - t) / 0.7)); if (dim > 0) { g.fillStyle = `rgba(3,20,28,${0.42 * dim})`; g.fillRect(0, 0, 1280, 720); }
    if (t < T.sensors) sceneTitle(t); else if (t < T.squeeze) sceneSensors(t); else if (t < T.forecast) sceneSqueeze(t); else if (t < T.skill) sceneForecast(t, data);
    else if (t < T.use) sceneSkill(t, data); else if (t < T.limits) sceneUse(t); else if (t < T.end) sceneLimits(t); else sceneEnd(t, data);
    const black = Math.max(1 - t / 0.5, (t - T.total + 0.6) / 0.6); if (black > 0) { g.fillStyle = `rgba(0,0,0,${clamp(black)})`; g.fillRect(0, 0, 1280, 720); }
  };
  window.drawAt = draw;
  const at = new URLSearchParams(location.search).get("at");
  if (at !== null) { draw(Number(at)); status.textContent = `second ${at}`; return; }

  const total = Math.round(T.total * FPS), sends = [];
  let sent = 0, failure = null;
  const encoder = new VideoEncoder({
    output: (chunk) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
      sends.push(fetch(`/chunk/${sent++}/${total}`, { method: "POST", body: d }).then((r) => { if (!r.ok) throw new Error(`server said ${r.status}`); }).catch((e) => { failure = e; })); },
    error: (e) => { failure = e; } });
  encoder.configure({ codec: "avc1.640034", width: W, height: H, framerate: FPS, bitrate: 80_000_000, avc: { format: "annexb" }, hardwareAcceleration: "prefer-hardware" });
  const began = performance.now();
  for (let n = 0; n < total; n++) {
    draw(n / FPS);
    const photo = new VideoFrame(out, { timestamp: Math.round((n * 1e6) / FPS) }); encoder.encode(photo, { keyFrame: n % 120 === 0 }); photo.close();
    // Se espera por eventos y no con `setTimeout`, que una pestaña tapada frena.
    while (encoder.encodeQueueSize > 4) await new Promise((r) => encoder.addEventListener("dequeue", r, { once: true }));
    if (sends.length > 30) await sends.shift();
    if (failure) throw failure;
    if (n % 60 === 0) status.textContent = `${n}/${total}`;
  }
  await encoder.flush(); await Promise.all(sends); if (failure) throw failure;
  encoder.close(); status.textContent = `done in ${((performance.now() - began) / 1000).toFixed(0)} s`;
}
main().catch((e) => { status.textContent = `ERROR ${e?.stack ?? e}`; });
