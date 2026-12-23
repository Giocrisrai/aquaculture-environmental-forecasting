// Las mismas fórmulas que fjordwatch/oxigeno.py; una prueba comprueba que coincidan.
const A = [5.80871, 3.20291, 4.17887, 5.10006, -9.86643e-2, 3.80369];
const B = [-7.01577e-3, -7.70028e-3, -1.13864e-2, -9.51519e-3];
const poly = (c, x) => c.reduceRight((sum, k) => sum * x + k, 0);

function density(t, s) {
  return poly([999.842594, 6.793952e-2, -9.09529e-3, 1.001685e-4, -1.120083e-6, 6.536332e-9], t)
    + s * poly([0.824493, -4.0899e-3, 7.6438e-5, -8.2467e-7, 5.3875e-9], t)
    + s ** 1.5 * poly([-5.72466e-3, 1.0227e-4, -1.6546e-6], t) + 4.8314e-4 * s * s;
}
export function solubility(t, s) {
  const ts = Math.log((298.15 - t) / (273.15 + t));
  return Math.exp(poly(A, ts) + s * poly(B, ts) - 2.75915e-7 * s * s) * 31.998e-6 * density(t, s);
}
export const minimumSaturation = (t) => 42 + (76 - 42) * Math.min(1, Math.max(0, (t - 7) / 12));
export const minimumOxygen = (t, s) => (minimumSaturation(t) / 100) * solubility(t, s);

/** Revisa el CSV de un centro. Todo ocurre en el navegador: el archivo no se envía. */
export function reviewCsv(text) {
  const lines = text.replace(/^\ufeff/, "").trim().split(/\r?\n/);
  const names = lines[0].split(",").map((n) => n.trim().replace(/^"|"$/g, ""));
  const at = Object.fromEntries(["time", "temperature_c", "salinity_psu", "oxygen_mg_l"].map((n) => [n, names.indexOf(n)]));
  const missing = Object.keys(at).filter((n) => at[n] < 0);
  if (missing.length) throw new Error(`Missing columns: ${missing.join(", ")}`);
  const number = (cell, low, high) => {
    const v = cell === undefined || cell.trim() === "" ? NaN : Number(cell);
    return v >= low && v <= high ? v : NaN;
  };
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    const t = number(c[at.temperature_c], -2, 35), s = number(c[at.salinity_psu], 0, 42), o = number(c[at.oxygen_mg_l], 0, 25);
    if (Number.isFinite(t + s + o)) rows.push({ time: c[at.time].replace(/"/g, ""), oxygen: o, minimum: minimumOxygen(t, s) });
  }
  if (!rows.length) throw new Error("No complete readings in the file");
  return { total: lines.length - 1, rows, below: rows.filter((r) => r.oxygen < r.minimum).length };
}
