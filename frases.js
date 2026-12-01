// Recorded phrases (a cavaco line, a violão 7 baixaria…) attached to a convention: recorded against the backing,
// kept in this browser (IndexedDB, 16-bit PCM), and played at the right bar following the current speed and key:
// time-stretched without changing pitch (WSOLA) and pitch-shifted without changing length (stretch + resample).
//
// record = {id, musica, instrumento, autor, bpm (speed it was recorded at), st (key shift while recording),
//           sr, antes (s of audio before the convention's first beat), aj (s, the sync nudge), pcm (Int16Array), quando}
"use strict";

const FRASES = (() => {
  // ---------- storage ----------
  let dbP = null;
  function db() {
    return dbP ||= new Promise((ok, falha) => {
      const r = indexedDB.open("sambagasse-editor", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("frases", { keyPath: "id" });
      r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error);
    });
  }
  async function tx(modo, fn) {
    const d = await db();
    return new Promise((ok, falha) => { const t = d.transaction("frases", modo), st = t.objectStore("frases"), req = fn(st); t.oncomplete = () => ok(req && req.result); t.onerror = () => falha(t.error); });
  }
  const salva = rec => tx("readwrite", st => st.put(rec));
  const carrega = id => tx("readonly", st => st.get(id));
  const todas = () => tx("readonly", st => st.getAll());
  const novoId = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ---------- recording: the microphone in the same audio clock as the backing ----------
  // returns {para(): Promise<{pcm Float32Array, sr, t0}>}: t0 = audio time of the first recorded sample
  async function abreMicrofone(ctx) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const fonte = ctx.createMediaStreamSource(stream), N = 4096;
    const proc = ctx.createScriptProcessor(N, 1, 1), mudo = ctx.createGain(); mudo.gain.value = 0;
    const blocos = []; let t0 = null;
    proc.onaudioprocess = e => {
      const x = e.inputBuffer.getChannelData(0);
      if (t0 === null) t0 = ctx.currentTime - N / ctx.sampleRate;
      blocos.push(new Float32Array(x));
      e.outputBuffer.getChannelData(0).fill(0);
    };
    fonte.connect(proc).connect(mudo).connect(ctx.destination);
    const nivel = () => { const b = blocos[blocos.length - 1]; if (!b) return 0; let m = 0; for (let i = 0; i < b.length; i += 8) m = Math.max(m, Math.abs(b[i])); return m; };
    return {
      nivel,
      async para() {
        proc.disconnect(); fonte.disconnect(); stream.getTracks().forEach(t => t.stop());
        const n = blocos.reduce((s, b) => s + b.length, 0), pcm = new Float32Array(n); let o = 0;
        for (const b of blocos) { pcm.set(b, o); o += b.length; }
        return { pcm, sr: ctx.sampleRate, t0: t0 ?? ctx.currentTime };
      },
    };
  }
  // the device's round trip (we hear the backing late and the microphone hears us late): a first guess, nudged by hand
  const latencia = ctx => (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + 0.012;

  const paraInt16 = f => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) o[i] = Math.max(-1, Math.min(1, f[i])) * 32767; return o; };
  const paraFloat = s => { const o = new Float32Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s[i] / 32767; return o; };

  // ---------- WSOLA: change length, keep pitch ----------
  // F = output length / input length. Windows of 40 ms, 50 % overlap, each one placed where it best continues the last.
  function estica(x, F, sr) {
    if (Math.abs(F - 1) < 0.002) return x;
    const N = Math.round(0.04 * sr) & ~1, Hs = N / 2, Ha = Hs / F, tol = Math.round(0.012 * sr);
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    const total = Math.ceil(x.length * F) + N, out = new Float32Array(total), peso = new Float32Array(total);
    let ant = 0;                                                    // where the last copied window started in x
    for (let k = 0, o = 0; o + N < total; k++, o += Hs) {
      const ideal = Math.round(k * Ha);
      let melhor = ideal;
      if (k > 0) {
        const nat = ant + Hs; let best = -Infinity;            // natural continuation of the last window
        for (let d = -tol; d <= tol; d += 2) {
          const p = ideal + d; if (p < 0 || p + N >= x.length) continue;
          let c = 0; for (let i = 0; i < Hs; i += 3) c += x[p + i] * x[nat + i];
          if (c > best) { best = c; melhor = p; }
        }
      }
      if (melhor + N >= x.length) break;
      for (let i = 0; i < N; i++) { out[o + i] += x[melhor + i] * win[i]; peso[o + i] += win[i]; }
      ant = melhor;
    }
    for (let i = 0; i < total; i++) if (peso[i] > 1e-3) out[i] /= peso[i];
    return out.subarray(0, Math.ceil(x.length * F));
  }

  // ready to play at the current speed and key: {buf, rate, antes, vol}
  const cache = new Map();
  async function prepara(ctx, id, bpm, st) {
    const rec = await carrega(id); if (!rec) return null;
    const chave = `${id}|${bpm}|${st}|${rec.aj}`;
    if (cache.has(chave)) return cache.get(chave);
    const x = paraFloat(rec.pcm), dur = rec.bpm / bpm, semis = st - (rec.st || 0), p = 2 ** (semis / 12);
    const y = estica(x, dur * p, rec.sr);                         // longer by p, then played p times faster: pitch × p, length × dur
    const buf = ctx.createBuffer(1, y.length, rec.sr); buf.copyToChannel(y instanceof Float32Array ? y : new Float32Array(y), 0);
    const pronto = { buf, rate: p, antes: (rec.antes + (rec.aj || 0)) * dur, vol: 1 };
    cache.set(chave, pronto);
    return pronto;
  }
  function esquece(id) { for (const k of [...cache.keys()]) if (k.startsWith(id + "|")) cache.delete(k); }

  // ---------- export / import (base64 of the 16-bit audio) ----------
  function paraBase64(i16) { const b = new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  function deBase64(t) { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Int16Array(b.buffer); }
  async function exporta(ids) { const out = []; for (const id of ids) { const r = await carrega(id); if (r) out.push({ ...r, pcm: paraBase64(r.pcm) }); } return out; }
  async function importa(lista) { for (const r of lista || []) await salva({ ...r, pcm: deBase64(r.pcm) }); }

  return { salva, carrega, todas, novoId, abreMicrofone, latencia, paraInt16, paraFloat, estica, prepara, esquece, exporta, importa };
})();

if (typeof module !== "undefined") module.exports = FRASES;
