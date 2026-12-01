// node tests/frases.test.js — WSOLA keeps the pitch while changing the length
const assert = require("node:assert/strict");
const F = require("../frases.js");
const sr = 24000, f0 = 440, x = new Float32Array(sr * 2);
for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * f0 * i / sr);
// dominant frequency by zero crossings
const freq = y => { let z = 0; const a = Math.floor(y.length * 0.2), b = Math.floor(y.length * 0.8); for (let i = a + 1; i < b; i++) if (y[i - 1] < 0 && y[i] >= 0) z++; return z / ((b - a) / sr); };
for (const fator of [0.75, 1.25, 1.5]) {
  const y = F.estica(x, fator, sr);
  assert.ok(Math.abs(y.length - x.length * fator) < 2, `comprimento ×${fator}`);
  const f = freq(y);
  assert.ok(Math.abs(f - f0) / f0 < 0.02, `altura mantida ×${fator}: ${f.toFixed(1)} Hz`);
  console.log(`×${fator}: ${y.length} amostras, ${f.toFixed(1)} Hz (era ${f0})`);
}
// pitch shift as the player does it: stretch by p, play p times faster → length same, pitch × p
const p = 2 ** (2 / 12), y = F.estica(x, p, sr);
const tocado = new Float32Array(Math.floor(y.length / p)); for (let i = 0; i < tocado.length; i++) tocado[i] = y[Math.floor(i * p)];
console.log(`+2 semitons: ${tocado.length} amostras (era ${x.length}), ${freq(tocado).toFixed(1)} Hz (esperado ${(f0 * p).toFixed(1)})`);
assert.ok(Math.abs(tocado.length - x.length) < 3 && Math.abs(freq(tocado) - f0 * p) / (f0 * p) < 0.02);
const i16 = F.paraInt16(x), back = F.paraFloat(i16); assert.ok(Math.abs(back[1000] - x[1000]) < 1e-4);
console.log("frases: estica e transpõe ok");
