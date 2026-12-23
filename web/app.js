import { reviewCsv } from "./oxygen.js";

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const make = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};
const html = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const day = (d) => new Date(d.length === 10 ? `${d}T00:00Z` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

function legend(el, items) {
  el.replaceChildren(...items.map(([name, color, cls]) => {
    const s = html("span", name, cls);
    s.style.setProperty("--key", color);
    return s;
  }));
}

/** Líneas sobre un eje común, con cursor que muestra todas las series del día. */
function lineChart(el, { labels, series, band, split, digits = 1, unit, title }) {
  const W = Math.max(320, el.clientWidth), H = 270, L = 38, R = 14, T = 12, B = 28;
  const all = [...series.flatMap((s) => s.values), ...(band ? [...band.low, ...band.high] : [])].filter((v) => v !== null);
  let low = Math.min(...all), high = Math.max(...all);
  const step = [0.2, 0.5, 1, 2, 5].find((k) => (high - low) / k <= 6) ?? 10;
  low = Math.floor(low / step) * step; high = Math.ceil(high / step) * step;
  if (low === high) high += step;
  const x = (i) => L + (i / (labels.length - 1)) * (W - L - R), y = (v) => T + ((high - v) / (high - low)) * (H - T - B);
  const svg = make("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", tabindex: 0, "aria-label": title });
  for (let v = low; v <= high + 1e-9; v += step) {
    svg.append(make("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "var(--grid)" }),
      make("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end" }, Number(v.toFixed(1))));
  }
  const ticks = Math.min(labels.length - 1, Math.floor((W - L - R) / 95));
  for (let k = 0; k <= ticks; k++) {
    const i = Math.round((k / ticks) * (labels.length - 1));
    svg.append(make("text", { x: x(i), y: H - 6, "text-anchor": k === 0 ? "start" : k === ticks ? "end" : "middle" }, day(labels[i])));
  }
  const path = (values) => {
    let d = "", pen = false;
    values.forEach((v, i) => { if (v === null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; });
    return d;
  };
  if (band) {
    const at = band.low.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0);
    svg.append(make("path", { fill: "var(--band)", d: `M${at.map((i) => `${x(i)} ${y(band.high[i])}`).join("L")}L${[...at].reverse().map((i) => `${x(i)} ${y(band.low[i])}`).join("L")}Z` }));
  }
  if (split !== undefined) {
    svg.append(make("line", { x1: x(split), x2: x(split), y1: T, y2: H - B, stroke: "var(--muted)", "stroke-dasharray": "2 4" }));
    svg.append(make("text", { x: x(split) - 6, y: T + 10, "text-anchor": "end" }, "past days"));
  }
  for (const s of series) svg.append(make("path", { d: path(s.values), fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": s.dash ? "6 5" : "none" }));
  const cross = make("line", { y1: T, y2: H - B, stroke: "var(--muted)", visibility: "hidden" });
  const dots = series.map((s) => make("circle", { r: 4.5, fill: s.color, stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }));
  svg.append(cross, ...dots);
  const tip = html("div", undefined, "tip");
  tip.hidden = true;
  let now = labels.length - 1;
  const show = (i) => {
    now = Math.min(labels.length - 1, Math.max(0, i));
    cross.setAttribute("x1", x(now)); cross.setAttribute("x2", x(now)); cross.setAttribute("visibility", "visible");
    tip.replaceChildren(html("div", labels[now].length === 10 ? day(labels[now]) : labels[now].replace("T", " ").slice(0, 16)));
    series.forEach((s, k) => {
      const v = s.values[now];
      dots[k].setAttribute("visibility", v === null ? "hidden" : "visible");
      if (v === null) return;
      dots[k].setAttribute("cx", x(now)); dots[k].setAttribute("cy", y(v));
      const row = html("div");
      row.append(html("b", `${v.toFixed(digits)} ${unit}`), s.name);
      tip.append(row);
    });
    if (band && band.low[now] !== null) tip.append(html("div", `80% band: ${band.low[now].toFixed(digits)} to ${band.high[now].toFixed(digits)} ${unit}`));
    tip.hidden = false;
    const px = (x(now) / W) * el.clientWidth;
    tip.style.left = `${px > el.clientWidth / 2 ? Math.max(0, px - tip.offsetWidth - 14) : px + 14}px`;
  };
  const hide = () => { tip.hidden = true; [cross, ...dots].forEach((m) => m.setAttribute("visibility", "hidden")); };
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    show(Math.round((((e.clientX - r.left) / r.width) * W - L) / (W - L - R) * (labels.length - 1)));
  });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("focus", () => show(now));
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { e.preventDefault(); show(now + move * Math.max(1, Math.round(labels.length / 200))); }
  });
  el.replaceChildren(svg, tip);
}

function table(el, head, rows) {
  const thead = html("thead"), tbody = html("tbody"), tr = html("tr");
  head.forEach((h) => { const th = html("th", h); th.scope = "col"; tr.append(th); });
  thead.append(tr);
  rows.forEach(({ cells, chosen }) => {
    const r = html("tr", undefined, chosen ? "chosen" : "");
    cells.forEach((c) => r.append(html("td", c)));
    tbody.append(r);
  });
  el.replaceChildren(thead, tbody);
}
function tile(label, value, detail) {
  const t = html("div", undefined, "tile");
  t.append(html("p", label), html("strong", value), html("p", detail));
  return t;
}
const LABELS = { persistence: "Same as today (baseline)", "damped anomaly": "Season plus fading anomaly", ridge: "Linear model on recent days", "Chronos-3 mini": "Chronos-3 mini, not trained here" };

let data, zone, sensors;
function draw() {
  const p = zone.forecast, h = zone.history, e = zone.evaluation, n = h.date.length;
  const top = p.temperature_c.indexOf(Math.max(...p.temperature_c));
  const change = p.temperature_c.at(-1) - zone.last_observed.temperature_c;
  $("tiles").replaceChildren(
    tile(`Latest day, ${day(zone.last_observed.date)}`, `${f1(zone.last_observed.temperature_c)} °C`, "sea surface, satellite and model estimate"),
    tile("Warmest day ahead", `${f1(p.temperature_c[top])} °C`, `${day(p.date[top])}, between ${f1(p.low[top])} and ${f1(p.high[top])}`),
    tile("Change in seven days", `${change >= 0 ? "+" : "−"}${f1(Math.abs(change))} °C`, "from the latest day to the last one ahead"),
    tile("Oxygen the fish will need", `${f1(Math.max(...p.minimum_oxygen_mg_l))} mg/L`, "minimum to eat at their maximum"));

  const blank = Array(n - 1).fill(null), last = h.temperature_c.at(-1), gap = Array(p.date.length).fill(null);
  legend($("legend-t"), [["Past days, then our forecast (dashed)", "var(--s1)"], ["80% band", "var(--band)", "area"], ["Provider's own forecast", "var(--s2)", "dash"]]);
  lineChart($("chart-t"), {
    title: `Sea surface temperature at ${zone.name}: ${n} past days and 7 days ahead. Values are in the table below.`,
    labels: [...h.date, ...p.date], unit: "°C", split: n - 1,
    series: [
      { name: "satellite and model estimate", color: "var(--s1)", values: [...h.temperature_c, ...gap] },
      { name: "our forecast", color: "var(--s1)", dash: true, values: [...blank, last, ...p.temperature_c] },
      { name: "provider's forecast", color: "var(--s2)", dash: true, values: [...blank, last, ...p.provider_temperature_c] }],
    band: { low: [...blank, last, ...p.low], high: [...blank, last, ...p.high] },
  });
  $("oxygen-sub").textContent = `mg/L for the next seven days, with salinity ${zone.salinity_psu} psu. The need is worked out for the warm end of the band, to stay on the safe side.`;
  legend($("legend-o"), [["Water in balance with the air holds", "var(--s1)"], ["Fish need at least", "var(--s2)"]]);
  lineChart($("chart-o"), {
    title: `Oxygen the water can hold and oxygen salmon need at ${zone.name}, next 7 days`, labels: p.date, unit: "mg/L", digits: 2,
    series: [{ name: "water in balance with the air", color: "var(--s1)", values: p.oxygen_at_saturation_mg_l },
             { name: "fish need at least", color: "var(--s2)", values: p.minimum_oxygen_mg_l }],
  });

  const base = mean(e.mae.persistence), gain = 100 * (1 - mean(e.mae[e.model]) / base);
  $("skill-sub").textContent = `Mean absolute error in °C over ${e.test_origins} past start days that were not used to choose the model. The model in use (bold) ${gain >= 0 ? `is ${gain.toFixed(0)}% better` : `is ${(-gain).toFixed(0)}% worse`} than assuming no change. Its 80% band held ${(100 * e.coverage).toFixed(0)}% of the time.`;
  table($("skill"), ["Method", "1 day", "3 days", "7 days", "Average"], Object.entries(e.mae).map(([k, v]) => ({
    chosen: k === e.model, cells: [LABELS[k] ?? k, f2(v[0]), f2(v[2]), f2(v[6]), f2(mean(v))] })));
  const live = zone.live;
  $("live").textContent = live.checked
    ? `Since this page went live: ${live.checked} daily forecasts checked against the value published later. Error ${f2(live.mae)} °C, against ${f2(live.persistence_mae)} °C for “no change”${live.provider_mae === null ? "" : ` and ${f2(live.provider_mae)} °C for the provider's own forecast`}.`
    : "Every forecast published here is stored and checked against the value published later. The first results appear a day after launch.";
  table($("values"), ["Day", "Forecast °C", "Low", "High", "Provider °C", "Oxygen needed mg/L"], p.date.map((d, i) => ({
    cells: [day(d), f1(p.temperature_c[i]), f1(p.low[i]), f1(p.high[i]), p.provider_temperature_c[i] === null ? "no data" : f1(p.provider_temperature_c[i]), f2(p.minimum_oxygen_mg_l[i])] })));
  if (sensors) drawSensors();
}
function drawSensors() {
  const { rows, below, total } = sensors, share = (100 * below) / rows.length;
  const out = $("sensor-result");
  out.className = below ? "low" : "ok";
  out.textContent = `${below ? "▼ Low oxygen" : "✓ Enough oxygen"}: ${below} of ${rows.length} complete readings (${share.toFixed(1)}%) were below what the fish need.`
    + (total > rows.length ? ` ${total - rows.length} incomplete readings were left out.` : "") + (sensors.note ?? "");
  // Con varias profundidades hay varias lecturas por hora: se dibuja la peor.
  const byTime = new Map();
  for (const r of rows) { const o = byTime.get(r.time); if (!o || r.oxygen - r.minimum < o.oxygen - o.minimum) byTime.set(r.time, r); }
  const line = [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time));
  const k = Math.max(1, Math.ceil(line.length / 1500));
  // Al reducir puntos se conserva la peor lectura de cada tramo: es la que importa.
  const kept = [];
  for (let i = 0; i < line.length; i += k) kept.push(line.slice(i, i + k).reduce((a, b) => (b.oxygen - b.minimum < a.oxygen - a.minimum ? b : a)));
  if (kept.length < 2) { $("chart-s").replaceChildren(); return; }
  legend($("legend-s"), [["Your oxygen readings", "var(--s1)"], ["Fish need at least", "var(--s2)"]]);
  lineChart($("chart-s"), { title: "Oxygen readings and the minimum salmon need", labels: kept.map((r) => r.time), unit: "mg/L", digits: 2,
    series: [{ name: "measured", color: "var(--s1)", values: kept.map((r) => r.oxygen) }, { name: "needed", color: "var(--s2)", values: kept.map((r) => r.minimum) }] });
}
function review(text, note) {
  try { sensors = { ...reviewCsv(text), note }; drawSensors(); }
  catch (error) { sensors = undefined; $("chart-s").replaceChildren(); $("legend-s").replaceChildren(); $("sensor-result").className = "low"; $("sensor-result").textContent = error.message; }
}
$("file").addEventListener("change", async (e) => { const [file] = e.target.files; if (file) review(await file.text()); });
$("sample").addEventListener("click", async () => review(await (await fetch("sample_sensors.csv")).text(),
  " This sample comes from an ocean model run (CROCO, summer 2020), not from a real farm sensor."));

function choose(id) {
  zone = data.zones.find((z) => z.id === id) ?? data.zones[0];
  for (const b of $("zones").children) b.setAttribute("aria-pressed", b.dataset.id === zone.id);
  history.replaceState(null, "", `#${zone.id}`);
  draw();
}
try {
  const answer = await fetch("data.json");
  if (!answer.ok) throw new Error(answer.status);
  data = await answer.json();
  for (const z of data.zones) {
    const b = html("button", z.name);
    b.type = "button"; b.dataset.id = z.id;
    b.addEventListener("click", () => choose(z.id));
    $("zones").append(b);
  }
  $("notice").textContent = data.notice;
  $("source").textContent = `Data: ${data.attribution}. Updated ${data.generated.replace("T", " ").slice(0, 16)} UTC.`;
  const age = (Date.now() - new Date(data.generated)) / 36e5;
  $("message").textContent = age > 48 ? `This forecast is ${Math.round(age / 24)} days old: the daily update has not run.` : "";
  $("content").hidden = false;
  choose(location.hash.slice(1));
  let wait;
  new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(draw, 120); }).observe($("content"));
} catch { $("message").textContent = "The forecast could not be loaded. Try again in a few minutes."; }
