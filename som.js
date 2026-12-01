// Sound for the editor: the same synthesized backing as the player (musica/tocador_modelo.html): cavaco
// (Karplus–Strong plucked strings, 4-note voicings with voice leading), bass (root, fifth below, chromatic approach)
// and the samba groove of bpm.html. Plays MOD.tocar(song) events, with a loop, a count-in and a click.
"use strict";

const SOM = (() => {
  // ---------- chord symbols → pitch classes (Brazilian cifra: º dim7, 7M maj7, 4 sus4, (b5), 9 add9) ----------
  const CHORD = /^[(\[]?([A-G](?:#|b|♯|♭)?)(.*?)[)\]]?$/;
  const GRAU = { 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 10, 9: 2, 11: 5, 13: 9 };
  function analisa(sym) {
    const m = String(sym).match(CHORD); if (!m) return null;
    const raiz = MOD.pc(m[1]); let q = m[2], baixo = raiz;
    const bm = q.match(/\/([A-G](?:#|b|♯|♭)?)$/); if (bm) { baixo = MOD.pc(bm[1]); q = q.slice(0, -bm[0].length); }
    const iv = new Set([0, 4, 7]);
    if (/^(m(?!aj)|min)/.test(q)) { iv.delete(4); iv.add(3); q = q.replace(/^(min|m)/, ""); }
    if (/^(º|°|dim)/.test(q)) { iv.clear(); [0, 3, 6, 9].forEach(x => iv.add(x)); q = q.replace(/^(º|°|dim)/, ""); }
    if (/^ø/.test(q)) { iv.clear(); [0, 3, 6, 10].forEach(x => iv.add(x)); q = q.slice(1); }
    if (/^(\+|aug)(?!\d)/.test(q)) { iv.delete(7); iv.add(8); q = q.replace(/^(\+|aug)/, ""); }
    const toks = q.match(/7M|maj7|M7|7\+(?!\d)|sus4|sus2|sus|add\d+|[#b+\-]?\d+[+\-]?|º|°/g) || [];
    for (let t of toks) {
      if (/^(7M|maj7|M7|7\+)$/.test(t)) { iv.add(11); continue; }
      if (t === "º" || t === "°") { iv.delete(4); iv.add(3); iv.delete(7); iv.add(6); iv.add(9); continue; }
      if (t.startsWith("sus")) { iv.delete(3); iv.delete(4); iv.add(t === "sus2" ? 2 : 5); continue; }
      t = t.replace(/^add/, "");
      let alt = 0; if (/^[b\-]/.test(t) || /-$/.test(t)) alt = -1; if (/^[#+]/.test(t) || /\+$/.test(t)) alt = 1;
      const n = +t.replace(/[^0-9]/g, ""); if (!(n in GRAU)) continue;
      if (n === 5) { iv.delete(7); iv.add(7 + alt); continue; }
      if (n === 4 && !alt) { iv.delete(3); iv.delete(4); iv.add(5); continue; }
      if (n === 6 && !alt) { iv.add(9); continue; }
      iv.add((GRAU[n] + alt + 12) % 12);
    }
    return { raiz, baixo, iv: [...iv] };
  }
  function voicing(a, ant) {
    let iv = [...a.iv];
    if (iv.length > 4 && iv.includes(7)) iv = iv.filter(x => x !== 7);
    if (iv.length > 4) iv = iv.filter(x => x !== 0);
    const centro = ant ? ant.reduce((s, v) => s + v, 0) / ant.length : 67;
    return iv.map(x => { const p = (a.raiz + x) % 12; let best = 0, d = 1e9; for (let n = 57; n <= 79; n++) if (n % 12 === p && Math.abs(n - centro) < d) { d = Math.abs(n - centro); best = n; } return best; }).sort((p, q) => p - q);
  }

  // ---------- synthesis ----------
  let ctx, mix;
  const ks = new Map();
  function garante() {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (!mix) { mix = ctx.createGain(); mix.gain.value = 0.55; const comp = ctx.createDynamicsCompressor(); mix.connect(comp).connect(ctx.destination); }
    return ctx.resume();
  }
  function corda(midi, dur, brilho) {
    const k = midi + "|" + brilho; if (ks.has(k)) return ks.get(k);
    const sr = ctx.sampleRate, f = 440 * 2 ** ((midi - 69) / 12), N = Math.max(2, Math.round(sr / f)), len = Math.round(sr * dur);
    const b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0);
    for (let i = 0; i < N; i++) d[i] = Math.random() * 2 - 1;
    for (let p = 0; p < (brilho ? 1 : 3); p++) for (let i = 1; i < N; i++) d[i] = 0.5 * (d[i] + d[i - 1]);
    const perda = brilho ? 0.996 : 0.9985;
    for (let i = N; i < len; i++) d[i] = perda * 0.5 * (d[i - N] + d[i - N + 1 < i ? i - N + 1 : i - N]);
    let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(d[i])); for (let i = 0; i < len; i++) d[i] /= pk || 1;
    ks.set(k, b); return b;
  }
  function toca1(buf, t, vol, abafa) {
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf;
    g.gain.setValueAtTime(vol, t); if (abafa) g.gain.exponentialRampToValueAtTime(0.0001, t + abafa);
    s.connect(g).connect(mix); s.start(t); s.stop(t + (abafa ? abafa + 0.02 : buf.duration));
  }
  const cavaco = (notas, t, vol, desce, abafa) => (desce ? notas : [...notas].reverse()).forEach((n, j) => toca1(corda(n, 1.2, true), t + j * 0.008, vol * 0.22, abafa));
  const baixo = (n, t, vol, dur) => toca1(corda(n, 2.0, false), t, vol * 0.55, dur);
  function notaBaixo(p) { let best = 40, d = 1e9; for (let n = 38; n <= 50; n++) if (n % 12 === p && Math.abs(n - 44) < d) { d = Math.abs(n - 44); best = n; } return best; }
  let ruidoBuf = null;
  function ruidoBuffer() { if (!ruidoBuf) { const n = ctx.sampleRate; ruidoBuf = ctx.createBuffer(1, n, n); const d = ruidoBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; } return ruidoBuf; }
  function envelope(g, t, a, pico, q) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(pico, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + q); }
  function tom(t, tipo, f0, f1, dur, pico, q) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = tipo; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); envelope(g, t, 0.003, pico * 0.6, q); o.connect(g).connect(mix); o.start(t); o.stop(t + q + 0.05); }
  function ruido(t, filtro, f, Q, pico, q, a = 0.002) { const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = ruidoBuffer(); fl.type = filtro; fl.frequency.value = f; fl.Q.value = Q; envelope(g, t, a, pico * 0.6, q); s.connect(fl).connect(g).connect(mix); s.start(t, Math.random() * 0.8); s.stop(t + a + q + 0.05); }
  const GROOVE = {
    surdo: [{ 0: "m", 4: "a", 8: "m", 12: "a" }, (t, v) => { const a = v === "a"; tom(t, "sine", a ? 75 : 82, a ? 50 : 62, 0.2, a ? 0.95 : 0.5, a ? 0.75 : 0.13); ruido(t, "lowpass", 700, 0.8, a ? 0.25 : 0.35, 0.03); }],
    tamborim: [{ 0: 1, 2: 1, 3: 1, 5: 1, 7: 1, 9: 1, 10: 1, 12: 1, 14: 1 }, t => { tom(t, "triangle", 1250, 980, 0.04, 0.3, 0.06); ruido(t, "bandpass", 3800, 2.5, 0.4, 0.035); }],
    ganza: [Object.fromEntries([...Array(16)].map((_, i) => [i, [0.55, 0.25, 0.35, 0.8][i % 4]])), (t, v) => ruido(t, "bandpass", 7000, 1.1, 0.22 * v, 0.05, 0.01)],
    pandeiro: [{ 3: 1, 7: 1, 11: 1, 15: 1 }, t => { tom(t, "sine", 200, 150, 0.08, 0.45, 0.16); ruido(t, "highpass", 8000, 0.7, 0.12, 0.09); }],
  };
  const LEVADA = [[1.0, true, 0], [0.35, false, 0.05], [0.7, true, 0.12], [0.5, false, 0.06]];
  const clique = (t, forte) => tom(t, "square", forte ? 1800 : 1200, forte ? 1700 : 1100, 0.02, forte ? 0.5 : 0.3, 0.04);

  // ---------- transport ----------
  const P = { ativo: { cavaco: true, baixo: true, groove: true, frases: true, clique: false }, contagem: true };
  let timer = null, estado = null;

  // opts: {song, bpm, st (semitones), bemol, de (flat bar), ate (flat bar, loop end), loop, aoCompasso(flat), aoFim()}
  async function toca(opts) {
    await garante();
    para();
    const { eventos, cursor, compassos, total } = MOD.tocar(opts.song);
    const bpb = opts.song.compasso;
    const iniDe = flat => { const c = cursor.find(c => c.flat >= flat); return c ? c.ini : 0; };
    const fimAte = flat => { const c = [...cursor].reverse().find(c => c.flat <= flat); if (!c) return total; const p = cursor.find(x => x.ini > c.ini && x.flat !== c.flat); return p ? p.ini : total; };
    const t0 = opts.de != null ? iniDe(opts.de) : 0, t1 = opts.loop && opts.ate != null ? fimAte(opts.ate) : total;
    estado = { ...opts, eventos, cursor, compassos, total, bpb, t0, t1, beat: t0 - (P.contagem ? bpb : 0), proxT: ctx.currentTime + 0.12, voice: null, fila: [], ev: null };
    timer = setInterval(agenda, 25); agenda(); requestAnimationFrame(anima);
  }
  // a recorded phrase (already stretched/shifted by frases.js): f = {buf, rate, antes (s before the bar), vol}
  function frase(f, tBar) {
    const ini = tBar - f.antes, agora = ctx.currentTime + 0.01;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = f.buf; s.playbackRate.value = f.rate; g.gain.value = f.vol ?? 1;
    s.connect(g).connect(mix);
    if (ini >= agora) s.start(ini); else s.start(agora, (agora - ini) * f.rate);
    (estado.fontes ||= []).push(s);
  }
  // the whole bateria hitting together: open surdo, tamborim, a snare-like crack and the pandeiro slap
  function ataque(t, forte) {
    const v = forte ? 1 : 0.7;
    tom(t, "sine", 78, 50, 0.2, 0.95 * v, 0.45);
    tom(t, "triangle", 1250, 980, 0.04, 0.35 * v, 0.06); ruido(t, "bandpass", 3800, 2.5, 0.45 * v, 0.04);
    ruido(t, "highpass", 1800, 0.8, 0.55 * v, 0.12); ruido(t, "highpass", 8000, 0.7, 0.2 * v, 0.08);
  }
  function compassoEm(b) { const C = estado.compassos; let lo = 0, hi = C.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (C[m].ini <= b + 1e-9) { r = m; lo = m + 1; } else hi = m - 1; } return r >= 0 ? C[r] : null; }
  function chordAt(b) { const E = estado.eventos; let lo = 0, hi = E.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (E[m].ini <= b + 1e-9) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
  function agenda() {
    const E = estado; if (!E) return;
    const sx = 60 / E.bpm / 4;
    while (E.proxT < ctx.currentTime + 0.15) {
      const passo = Math.round(E.beat * 4), sub = ((passo % 4) + 4) % 4;
      const t = Math.max(ctx.currentTime, E.proxT + [0, 0, -0.06, -0.035][sub] * 0.5 * 4 * sx);
      if (E.beat < E.t0 - 1e-9) {                                  // count-in: clicks only
        if (sub === 0) clique(t, Math.round(E.beat - E.t0) % E.bpb === 0);
      } else {
        if (E.beat >= E.t1 - 1e-9) {
          if (E.loop) { E.beat = E.t0; continue; }
          E.fila.push({ t, fim: true }); clearInterval(timer); timer = null; return;
        }
        const k = chordAt(E.beat); const ev = E.eventos[k];
        // a convention on this bar? h/p: "toca" as usual · "para" silent · "conv" only on the rhythm's hits
        const bar = compassoEm(E.beat);
        // a convention set for one pass of a repeat (vez 1 or 2) is ignored on the other pass
        const cv = bar && bar.cv && (!bar.cv.vez || !bar.passada || bar.passada === bar.cv.vez) ? bar.cv : null;
        if (bar && Math.abs(E.beat - bar.ini) < 1e-9) {
          E.aoInicioCompasso && E.aoInicioCompasso(bar.flat, t, bar.passada);
          if (cv && cv.fr && P.ativo.frases && E.frases && E.frases[cv.fr]) frase(E.frases[cv.fr], t);
        }
        const ch = cv ? (cv.r || "")[Math.round((E.beat - bar.ini) / 0.25)] || "." : ".";
        const harm = cv ? cv.h : "toca", perc = cv ? cv.p : "toca";
        if (ev) {
          const a = analisa(MOD.transpoe(ev.c, E.st || 0, E.bemol)) || analisa(ev.c);
          if (a) {
            if (k !== E.ev) { E.voice = voicing(a, E.voice); E.ev = k; }
            if (harm === "conv" && ch !== ".") {                      // a stab: the whole chord, short, with the bass
              const forte = ch === "X" ? 1.35 : 1;
              if (P.ativo.cavaco) cavaco(E.voice, t, 1.1 * forte, true, 0.11);
              if (P.ativo.baixo) baixo(notaBaixo(a.baixo), t, 1.1 * forte, 0.16);
            }
            if (harm === "toca" && P.ativo.cavaco) { const [v, desce, abafa] = LEVADA[sub]; cavaco(E.voice, t, v, desce, abafa || 0.35); }
            if (harm === "toca" && P.ativo.baixo) {
              const s8 = ((passo % 8) + 8) % 8, prox = E.eventos[k + 1], noInicio = Math.abs(E.beat - ev.ini) < 1e-9;
              const vaiMudar = prox && E.beat + 0.25 >= prox.ini - 0.25 && E.beat < prox.ini;
              if (s8 === 0 || (noInicio && sub === 0)) baixo(notaBaixo(a.baixo), t, 1.0, 0.35);
              else if (s8 === 4 && !noInicio) {
                const q = a.iv.includes(7) ? 7 : a.iv.includes(6) ? 6 : a.iv.includes(8) ? 8 : 7;
                const r = notaBaixo(a.baixo); let n = notaBaixo((a.raiz + q) % 12); if (n > r) n -= 12; if (n < 36) n += 12;
                baixo(n, t, 0.9, 0.45);
              } else if (s8 === 7 && vaiMudar) { const b2 = analisa(MOD.transpoe(prox.c, E.st || 0, E.bemol)) || a; baixo(notaBaixo((b2.baixo + 11) % 12), t, 0.6, 0.15); }
            }
          }
        }
        if (P.ativo.groove && perc === "toca") for (const g in GROOVE) { const [pad, voz] = GROOVE[g]; const v = pad[((passo % 16) + 16) % 16]; if (v !== undefined) voz(t, v); }
        if (P.ativo.groove && perc === "conv" && ch !== ".") ataque(t, ch === "X");
        if (P.ativo.clique && sub === 0) clique(t, Math.abs((E.beat / E.bpb) - Math.round(E.beat / E.bpb)) < 1e-9);
        // which bar is under the cursor now
        const c = E.cursor; let lo = 0, hi = c.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m].ini <= E.beat + 1e-9) { r = m; lo = m + 1; } else hi = m - 1; }
        if (r >= 0 && sub === 0) E.fila.push({ t, flat: c[r].flat });
      }
      E.beat += 0.25; E.proxT += sx;
    }
  }
  function anima() {
    const E = estado; if (!E) return;
    while (E.fila.length && E.fila[0].t <= ctx.currentTime) {
      const f = E.fila.shift();
      if (f.fim) { const fim = E.aoFim; estado = null; fim && fim(); return; }
      if (f.flat !== E.ultimoFlat) { E.ultimoFlat = f.flat; E.aoCompasso && E.aoCompasso(f.flat); }
    }
    requestAnimationFrame(anima);
  }
  function para() {
    if (timer) clearInterval(timer); timer = null; const e = estado; estado = null;
    if (e && e.fontes) for (const s of e.fontes) { try { s.stop(); } catch {} }
    if (e && e.aoParar) e.aoParar();
  }
  async function contexto() { await garante(); return { ctx, mix }; }
  const tocando = () => !!estado;
  async function acorde(sym) {                                  // preview in the chord keyboard
    await garante(); const a = analisa(sym); if (!a) return;
    const t = ctx.currentTime + 0.03, v = voicing(a, null);
    baixo(notaBaixo(a.baixo), t, 1, 1.2); cavaco(v, t, 0.9, true, 1.2);
  }
  // metronome only (tap the changes): clicks at bpm, returns the audio time of beat 0
  async function metronomo(bpm, bpb, aoBatida) {
    await garante(); para();
    const sb = 60 / bpm, inicio = ctx.currentTime + 0.3; let n = 0;
    estado = { fila: [], aoParar: null };
    timer = setInterval(() => {
      while (inicio + n * sb < ctx.currentTime + 0.15) { clique(inicio + n * sb, n % bpb === 0); aoBatida && aoBatida(n); n++; }
    }, 25);
    return { inicio, sb, agora: () => ctx.currentTime };
  }
  return { P, toca, para, tocando, acorde, analisa, metronomo, contexto, agora: () => ctx ? ctx.currentTime : 0 };
})();
