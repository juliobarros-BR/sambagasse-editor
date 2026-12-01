// The song model of the editor, without any screen code (tested with node: tests/modelo.test.js).
//
// song = {id, titulo, tom, compasso (beats per bar: 2 = 2/4, 4 = 4/4), bpm, origem, linhas: [row], letra: [lines]}
// row  = {secao?, letra, bars: [bar]}              one row = one lyric line (or one of Douglas's staves)
// bar  = {a: [chords], ri?, rf?, v?, s?, f?, n?}    a: 1–4 chords splitting the bar equally; ["%"] = previous bar again.
//        ri/rf start/end repeat · v ending (1, 2) · s segno · f fermata · n note
//        cv convention (breque): {h, p, r, nome} — h harmony and p percussion: "toca" (plays as usual), "para" (stops),
//        "conv" (plays only the rhythm r) · r the rhythm of this bar, one character per sixteenth (2/4: 8, 4/4: 16):
//        "." rest, "x" hit, "X" accent. A convention over several bars = the same cv on consecutive bars.
//
// Every duration change (×2, ÷2, fit a row to N bars, count in 2 or 4, timeline drags, tap the changes) goes through
// the same two steps: row → events (chord, length in beats) → bars again, so repeat signs and notes stay on the bar
// where they were in time.
"use strict";

const MOD = (() => {
  const clone = o => JSON.parse(JSON.stringify(o));
  const ehPct = b => b.a.length === 1 && b.a[0] === "%";
  const MARCAS_INICIO = ["ri", "v", "s", "n"], MARCAS_FIM = ["rf", "f"];
  const EPS = 1e-6;

  // ---------- rows ↔ events ----------
  // events of one row in written order: {c, d (beats), cont (continues the previous row's chord), bar, slot}
  function eventosDaLinha(row, bpb, anterior) {
    const evs = [];
    row.bars.forEach((b, bi) => {
      const k = b.a.length, d = bpb / k;
      b.a.forEach((c, si) => {
        if (c === "%" || c === "") {
          if (evs.length) evs[evs.length - 1].d += d;
          else evs.push({ c: anterior || "%", d, cont: true, bar: bi, slot: si });
        } else evs.push({ c, d, cont: false, bar: bi, slot: si });
      });
    });
    return evs;
  }

  // the chord sounding at the end of each row (for "%" at the start of the next one)
  function ultimos(song) {
    const out = []; let ult = null;
    song.linhas.forEach(r => { out.push(ult); for (const b of r.bars) for (const c of b.a) if (c !== "%" && c !== "") ult = c; });
    return out;                                    // out[r] = chord sounding when row r starts
  }

  // events → bars: each bar holds 1, 2 or 4 equal slots (whatever the starts need)
  function compassosDeEventos(evs, bpb) {
    const total = evs.reduce((s, e) => s + e.d, 0);
    const nBars = Math.max(1, Math.ceil(total / bpb - EPS));
    const starts = []; let t = 0;
    for (const e of evs) { starts.push({ t, e }); t += e.d; }
    const soando = x => { let cur = null; for (const s of starts) { if (s.t <= x + EPS) cur = s; else break; } return cur; };
    const bars = [];
    for (let j = 0; j < nBars; j++) {
      const t0 = j * bpb, t1 = t0 + bpb;
      const dentro = starts.filter(s => s.t >= t0 - EPS && s.t < t1 - EPS && !s.e.cont);
      if (!dentro.length) { bars.push({ a: ["%"] }); continue; }
      if (dentro.length === 1 && Math.abs(dentro[0].t - t0) < EPS) { bars.push({ a: [dentro[0].e.c] }); continue; }
      let k = [2, 3, 4].find(k => dentro.every(s => Math.abs(((s.t - t0) / (bpb / k)) - Math.round((s.t - t0) / (bpb / k))) < EPS)) || 4;
      const a = [];
      for (let i = 0; i < k; i++) {
        const x = t0 + i * bpb / k, s = soando(x);
        a.push(s ? (s.e.cont && !a.length && j === 0 ? "%" : s.e.c) : "%");
      }
      bars.push({ a });
    }
    return bars;
  }

  // rebuild one row from new events, keeping repeat signs, endings, segno, fermata and notes in place (time × fator)
  function reconstroiLinha(row, evsNovos, bpbVelho, bpbNovo, fator) {
    const marcas = [];
    row.bars.forEach((b, i) => {
      const t0 = i * bpbVelho * fator, t1 = (i + 1) * bpbVelho * fator;
      for (const m of MARCAS_INICIO) if (b[m] !== undefined) marcas.push([m, b[m], t0]);
      for (const m of MARCAS_FIM) if (b[m] !== undefined) marcas.push([m, b[m], t1 - EPS * 10]);
    });
    // conventions: each one covers a time span and keeps its hits as times, so ×2 / ÷2 / fit stretch the rhythm too
    const cvs = [];
    row.bars.forEach((b, i) => {
      if (!b.cv) return;
      const ini = i * bpbVelho, hits = [];
      [...(b.cv.r || "")].forEach((ch, k) => { if (ch !== ".") hits.push([(ini + k * 0.25) * fator, ch]); });
      const ult = cvs[cvs.length - 1];
      if (ult && Math.abs(ult.fim - ini * fator) < EPS && mesmaConv(ult.cv, b.cv)) { ult.fim = (i + 1) * bpbVelho * fator; ult.hits.push(...hits); }
      else cvs.push({ cv: b.cv, ini: ini * fator, fim: (i + 1) * bpbVelho * fator, hits });
    });
    const bars = compassosDeEventos(evsNovos, bpbNovo);
    for (const [m, v, t] of marcas) {
      const j = Math.min(bars.length - 1, Math.max(0, Math.floor(t / bpbNovo + EPS)));
      if (m === "n" && bars[j].n) bars[j].n += " · " + v; else bars[j][m] = v;
    }
    const n = bpbNovo * 4;
    for (const c of cvs) {
      const { fr, ...resto } = c.cv;                // a recorded phrase starts on the convention's first bar only
      const j0 = Math.floor(c.ini / bpbNovo + EPS);
      for (let j = j0; j < bars.length && j * bpbNovo < c.fim - EPS; j++) {
        const r = Array(n).fill(".");
        for (const [t, ch] of c.hits) {
          const k = Math.round((t - j * bpbNovo) / 0.25);
          if (k >= 0 && k < n && t < (j + 1) * bpbNovo - EPS && (r[k] === "." || ch === "X")) r[k] = ch;
        }
        bars[j].cv = { ...resto, r: r.join(""), ...(j === j0 && fr ? { fr } : {}) };
      }
    }
    row.bars = bars;
  }
  // same convention = same harmony/percussion, name and repeat pass (a phrase sits only on the first bar)
  const mesmaConv = (a, b) => a && b && a.h === b.h && a.p === b.p && (a.nome || "") === (b.nome || "") && (a.vez || 0) === (b.vez || 0) && !b.fr;
  const passos = bpb => bpb * 4;

  // a convention on the selected bars: r spans the whole selection (passos per bar × bars) and is split per bar
  function poeConvencao(song, sel, cv) {
    const bpb = song.compasso, n = passos(bpb);
    sel.forEach(({ r, i }, k) => {
      const b = song.linhas[r].bars[i];
      if (!cv) { delete b.cv; return; }
      const parte = (cv.r || "").slice(k * n, (k + 1) * n).padEnd(n, ".");
      b.cv = { h: cv.h, p: cv.p, r: parte, ...(cv.nome ? { nome: cv.nome } : {}), ...(cv.vez ? { vez: cv.vez } : {}),
               ...(k === 0 && cv.fr ? { fr: cv.fr } : {}) };     // vez: only on the 1st or 2nd pass of a repeat · fr: recorded phrase
    });
    return sel;
  }
  // the song's conventions, consecutive bars with the same one grouped: [{de, ate (flat), cv, r (whole rhythm)}]
  function convencoes(song) {
    const out = [];
    lista(song).forEach(({ b }, f) => {
      if (!b.cv) return;
      const u = out[out.length - 1];
      if (u && u.ate === f - 1 && mesmaConv(u.cv, b.cv)) { u.ate = f; u.r += b.cv.r; }
      else out.push({ de: f, ate: f, cv: b.cv, r: b.cv.r });
    });
    return out;
  }

  const quant = (x, res) => Math.max(res, Math.round(x / res) * res);

  // ---------- whole-song and row operations ----------
  function linhasAlvo(song, linhas) { return linhas && linhas.length ? linhas : song.linhas.map((_, i) => i); }

  // ×2 (fator 2) or ÷2 (fator 0.5): every chord lasts double / half
  function escala(song, fator, linhas) {
    const bpb = song.compasso, res = bpb / 12, ant = ultimos(song);   // twelfths: halves, thirds and quarters of a bar
    for (const r of linhasAlvo(song, linhas)) {
      const row = song.linhas[r]; if (!row.bars.length) continue;
      const evs = eventosDaLinha(row, bpb, ant[r]).map(e => ({ ...e, d: quant(e.d * fator, res) }));
      reconstroiLinha(row, evs, bpb, bpb, fator);
    }
    return song;
  }

  // count in 2 (2/4) or in 4 (4/4): same durations, bars regrouped
  function mudaCompasso(song, novo) {
    // a row that doesn't fill whole bars of the new meter is padded at its end; the count goes back in song._completadas
    const velho = song.compasso; if (novo === velho) return song;
    const ant = ultimos(song);
    let completadas = 0;
    song.linhas.forEach((row, r) => {
      if (!row.bars.length) return;
      if ((row.bars.length * velho) % novo) completadas++;
      reconstroiLinha(row, eventosDaLinha(row, velho, ant[r]), velho, novo, 1);
    });
    song.compasso = novo;
    song._completadas = completadas;
    return song;
  }

  // each chosen row lasts exactly n bars: chords keep their proportions, rounded to whole beats
  function encaixa(song, n, linhas) {
    const bpb = song.compasso, ant = ultimos(song);
    for (const r of linhasAlvo(song, linhas)) {
      const row = song.linhas[r]; if (!row.bars.length) continue;
      const evs = eventosDaLinha(row, bpb, ant[r]);
      const alvo = n * bpb, total = evs.reduce((s, e) => s + e.d, 0);
      const res = evs.length <= alvo ? 1 : bpb / 4;
      let acc = 0;
      const novos = evs.map((e, i) => {
        const ini = quant(acc * alvo / total, res) * (acc ? 1 : 0); acc += e.d;
        const fim = i === evs.length - 1 ? alvo : Math.min(alvo, quant(acc * alvo / total, res));
        return { ...e, ini, fim };
      });
      for (let i = 1; i < novos.length; i++) novos[i].ini = Math.max(novos[i].ini, novos[i - 1].ini + res);
      for (let i = novos.length - 1; i > 0; i--) novos[i].ini = Math.min(novos[i].ini, alvo - (novos.length - i) * res,
        i + 1 < novos.length ? novos[i + 1].ini - res : alvo);              // and back: everything fits in the n bars
      novos.forEach((e, i) => { e.d = Math.max(res, (i + 1 < novos.length ? novos[i + 1].ini : alvo) - e.ini); });
      reconstroiLinha(row, novos, bpb, bpb, alvo / Math.max(total, EPS));
    }
    return song;
  }

  // set the lengths (in beats) of one row's events, e.g. from the timeline or from tapping the changes
  function duracoes(song, r, ds) {
    const bpb = song.compasso, row = song.linhas[r], ant = ultimos(song);
    const evs = eventosDaLinha(row, bpb, ant[r]);
    const total = evs.reduce((s, e) => s + e.d, 0);
    const novos = evs.map((e, i) => ({ ...e, d: Math.max(bpb / 4, ds[i] ?? e.d) }));
    const totalNovo = novos.reduce((s, e) => s + e.d, 0);
    reconstroiLinha(row, novos, bpb, bpb, totalNovo / Math.max(total, EPS));
    return song;
  }

  // ---------- bar selection: [{r, i}] in song order ----------
  function lista(song) { const out = []; song.linhas.forEach((row, r) => row.bars.forEach((b, i) => out.push({ r, i, b }))); return out; }
  function porLinha(sel) { const m = new Map(); for (const { r, i } of sel) { if (!m.has(r)) m.set(r, []); m.get(r).push(i); } for (const v of m.values()) v.sort((a, b) => a - b); return m; }

  function duplica(song, sel) {                     // copies go right after the selection, in its last row
    const ult = sel[sel.length - 1], copias = sel.map(({ r, i }) => clone(song.linhas[r].bars[i]));
    song.linhas[ult.r].bars.splice(ult.i + 1, 0, ...copias);
    return copias.map((_, k) => ({ r: ult.r, i: ult.i + 1 + k }));
  }
  function insere(song, sel, depois) {
    const alvo = depois ? sel[sel.length - 1] : sel[0];
    const i = depois ? alvo.i + 1 : alvo.i;
    song.linhas[alvo.r].bars.splice(i, 0, { a: ["%"] });
    return [{ r: alvo.r, i }];
  }
  function apaga(song, sel) {
    for (const [r, is] of porLinha(sel)) for (const i of [...is].reverse()) song.linhas[r].bars.splice(i, 1);
    song.linhas = song.linhas.filter(row => row.bars.length || (row.letra || "").trim() || row.secao);
    return [];
  }
  function divide(song, sel) {                      // one chord per bar → two (the second the same until changed)
    for (const { r, i } of sel) { const b = song.linhas[r].bars[i]; if (b.a.length < 4) b.a = b.a.length === 1 && b.a[0] !== "%" ? [b.a[0], b.a[0]] : b.a.concat(b.a.slice(-1)); }
    return sel;
  }
  function junta(song, sel) {                       // consecutive bars of one row → one bar with their chords
    const res = [];
    for (const [r, is] of porLinha(sel)) {
      if (is.length < 2) continue;
      const bars = song.linhas[r].bars, grupo = is.map(i => bars[i]);
      const a = [].concat(...grupo.map(b => b.a));
      const unido = Object.assign({}, ...grupo.map(b => ({ ...b })), { a: a.length > 4 ? a.filter((_, k) => k % Math.ceil(a.length / 4) === 0).slice(0, 4) : a });
      bars.splice(is[0], is.length, unido);
      res.push({ r, i: is[0] });
    }
    return res;
  }
  function repete(song, sel) {
    const p = sel[0], u = sel[sel.length - 1], b0 = song.linhas[p.r].bars[p.i], b1 = song.linhas[u.r].bars[u.i];
    if (b0.ri && b1.rf) { delete b0.ri; delete b1.rf; } else { b0.ri = true; b1.rf = true; }
    return sel;
  }
  function marca(song, sel, m, v) {
    for (const { r, i } of sel) { const b = song.linhas[r].bars[i]; if (v === undefined || v === null || v === false || v === "") delete b[m]; else b[m] = v; }
    return sel;
  }
  function poeAcordes(song, sel, a) { for (const { r, i } of sel) song.linhas[r].bars[i].a = a.slice(); return sel; }

  // ---------- unrolled for playing: repeats twice, endings, "%" ----------
  function tocar(song) {
    const flat = lista(song), evs = [], bpb = song.compasso;
    let i = 0, inicio = 0, passada = 1, guard = 0;
    const usados = new Set(), compassos = [];        // compassos: every bar as played {flat, ini, cv, passada} (for conventions)
    let t = 0;
    const pula = new Set();
    // which bars sit inside a repeat (|: … :|, or from the start / last repeat to a lone :|): there passada is 1 or 2
    const emRepeticao = new Array(flat.length).fill(false);
    { let aberto = null, ultimoFim = -1; flat.forEach(({ b }, k) => { if (b.ri) aberto = k; if (b.rf) { for (let j = aberto ?? ultimoFim + 1; j <= k; j++) emRepeticao[j] = true; aberto = null; ultimoFim = k; } }); }
    while (i < flat.length && guard++ < 20000) {
      const { r, i: bi, b } = flat[i];
      if (b.ri && !(passada === 2 && i === inicio)) { inicio = i; passada = 1; }
      if (b.v && b.v !== passada) {                // an ending that is not for this pass: skip it (and its bars)
        let j = i; while (j < flat.length && !flat[j].b.rf && !(j > i && (flat[j].b.v || flat[j].b.ri))) j++;
        if (j < flat.length && flat[j].b.rf) { usados.add(j); j++; }
        i = j; continue;
      }
      compassos.push({ flat: i, ini: t, cv: b.cv || null, passada: emRepeticao[i] ? passada : 0 });
      const k = b.a.length, d = bpb / k;
      b.a.forEach((c, si) => {
        if ((c === "%" || c === "") && evs.length) { evs[evs.length - 1].d += d; evs.push({ c: evs[evs.length - 1].c, d: 0, ini: t, r, bar: bi, flat: i, slot: si, toque: false, ref: true }); }
        else evs.push({ c: c === "%" ? (evs.length ? evs[evs.length - 1].c : "%") : c, d, ini: t, r, bar: bi, flat: i, slot: si, toque: c !== "%" });
        t += d;
      });
      if (b.rf && !usados.has(i)) { usados.add(i); passada = 2; i = inicio; continue; }
      i++;
    }
    // collapse: playable events with their full length, plus the bar marks for the cursor
    const toques = [], cursor = [];
    for (const e of evs) {
      cursor.push({ ini: e.ini, flat: e.flat, r: e.r, bar: e.bar });
      if (!e.ref) toques.push({ c: e.c, ini: e.ini, d: e.d, toque: e.toque, flat: e.flat });
    }
    toques.forEach((e, k) => { const p = toques[k + 1]; e.d = (p ? p.ini : t) - e.ini; });
    void pula;
    return { eventos: toques.filter(e => e.c && e.c !== "%"), cursor, compassos, total: t };
  }

  // ---------- compact text (the format of Douglas's transcriptions) ----------
  function barTexto(b) {
    let s = b.a.join(" ");
    if (b.ri) s = ":" + s;
    if (b.rf) s += ":";
    const pre = [];
    if (b.s) pre.push("S");
    if (b.v) pre.push(`[${b.v}]`);
    if (b.f) pre.push("^");
    let out = (pre.length ? pre.join(" ") + " " : "") + s;
    if (b.n) out += ` {${String(b.n).replace(/[{}]/g, "")}}`;
    if (b.cv) out += ` <${b.cv.h} ${b.cv.p}${b.cv.nome ? ` "${String(b.cv.nome).replace(/["<>|]/g, "")}"` : ""} ${b.cv.r}${b.cv.vez ? ` vez=${b.cv.vez}` : ""}${b.cv.fr ? ` frase=${b.cv.fr}` : ""}>`;
    return out;
  }
  function texto(song) {
    const L = [`## ${song.titulo || ""} | ${song.tom || ""}`, `=compasso ${song.compasso}/4`];
    if (song.bpm) L.push(`=bpm ${song.bpm}`);
    for (const row of song.linhas) {
      if (row.secao) L.push(`~ ${row.secao}`);
      const letra = (row.letra || "").trim() ? `"${row.letra.replace(/"/g, "''")}" ` : "";
      L.push(letra + row.bars.map(barTexto).join(" | "));
    }
    for (const n of song.notas || []) L.push(`* ${n}`);
    return L.join("\n");
  }
  // text → song (title/key/meter/rows); errors as [{linha, msg}]
  function deTexto(txt, base) {
    const song = clone(base || {}), erros = [];
    song.linhas = []; song.notas = [];
    let secao = null;
    txt.split("\n").forEach((raw, li) => {
      const ln = raw.trim(), n = li + 1;
      if (!ln || ln.startsWith("//")) return;
      if (ln.startsWith("##")) { const [t, k] = ln.slice(2).split("|"); song.titulo = t.trim() || song.titulo; song.tom = (k || "").trim() || null; return; }
      if (ln.startsWith("=compasso")) { const m = ln.match(/(\d)\s*\/\s*4/); if (m && (m[1] === "2" || m[1] === "4")) song.compasso = +m[1]; else erros.push({ linha: n, msg: "compasso: use 2/4 ou 4/4" }); return; }
      if (ln.startsWith("=bpm")) { const v = +ln.slice(4); if (v >= 40 && v <= 220) song.bpm = v; else erros.push({ linha: n, msg: "bpm entre 40 e 220" }); return; }
      if (ln.startsWith("~")) { secao = ln.slice(1).trim(); return; }
      if (ln.startsWith("*")) { song.notas.push(ln.slice(1).trim()); return; }
      let resto = ln, letra = "";
      const m = resto.match(/^"([^"]*)"\s*/);
      if (m) { letra = m[1].replace(/''/g, '"'); resto = resto.slice(m[0].length); }
      const bars = [];
      if (resto.trim()) resto.split("|").forEach((seg, bi) => {
        const b = { a: [] };
        let s = seg.replace(/<([^>]*)>/g, (_, x) => {             // convention: <harmony percussion "name" rhythm>
          const m = x.match(/^\s*(toca|para|conv)\s+(toca|para|conv)\s*(?:"([^"]*)")?\s*([.xX]*)\s*(?:vez=([12]))?\s*(?:frase=([\w-]+))?\s*$/);
          if (!m) { erros.push({ linha: n, msg: `compasso ${bi + 1}: convenção <${x}> (use <harmonia percussão "nome" ritmo [vez=1|2] [frase=…]>, ex. <para conv "PAPAPA" x.x.x.x.>)` }); return " "; }
          const np = passos(song.compasso || 2);
          if (m[4].length && m[4].length !== np) erros.push({ linha: n, msg: `compasso ${bi + 1}: o ritmo da convenção precisa de ${np} sinais (um por semicolcheia)` });
          b.cv = { h: m[1], p: m[2], r: m[4].padEnd(np, ".").slice(0, np), ...(m[3] ? { nome: m[3] } : {}), ...(m[5] ? { vez: +m[5] } : {}), ...(m[6] ? { fr: m[6] } : {}) };
          return " ";
        });
        s = s.replace(/\{([^}]*)\}/g, (_, x) => { b.n = (b.n ? b.n + " · " : "") + x.trim(); return " "; });
        for (let tok of s.split(/\s+/).filter(Boolean)) {
          if (tok === "S") { b.s = true; continue; }
          if (tok === "^") { b.f = true; continue; }
          const v = tok.match(/^\[(\d)\]$/); if (v) { b.v = +v[1]; continue; }
          if (tok === ":") { b.a.length ? b.rf = true : b.ri = true; continue; }
          if (tok.startsWith(":")) { b.ri = true; tok = tok.slice(1); }
          if (tok.endsWith(":") && tok.length > 1) { b.rf = true; tok = tok.slice(0, -1); }
          if (!tok) continue;
          if (tok !== "%" && !ehAcorde(tok)) erros.push({ linha: n, msg: `compasso ${bi + 1}: "${tok}" não parece um acorde` });
          b.a.push(tok);
        }
        if (!b.a.length) { erros.push({ linha: n, msg: `compasso ${bi + 1} vazio (use % para repetir)` }); b.a = ["%"]; }
        if (b.a.length > 4) erros.push({ linha: n, msg: `compasso ${bi + 1}: no máximo 4 acordes` });
        bars.push(b);
      });
      const row = { letra, bars };
      if (secao) { row.secao = secao; secao = null; }
      song.linhas.push(row);
    });
    if (!song.linhas.length) erros.push({ linha: 1, msg: "nenhuma linha de compassos" });
    return { song, erros };
  }

  // ---------- chord names ----------
  const RE_ACORDE = /^[(\[]?[A-G](?:#|b|♯|♭)?(?:maj|min|dim|aug|sus|add|m|M|º|°|ø|\+|-)?(?:\d+[+\-]?|\([^)\s]*\)|maj|M|sus[24]?|add\d+|[#b+\-]\d+|º|°|ø|\/\d+[+\-]?|\+)*(?:\/[A-G](?:#|b|♯|♭)?)?[)\]]?$/;
  const ehAcorde = s => RE_ACORDE.test(s);
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const NS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"], NB = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  function pc(n) { let v = PC[n[0]]; for (const c of n.slice(1)) v += (c === "#" || c === "♯") ? 1 : (c === "b" || c === "♭") ? -1 : 0; return ((v % 12) + 12) % 12; }
  function transpoe(sym, st, bemol) {
    if (!st || !ehAcorde(sym)) return sym;
    const esc = bemol ? NB : NS, mv = n => esc[(pc(n) + st + 12) % 12];
    const m = sym.match(/^([(\[]?)([A-G](?:#|b|♯|♭)?)(.*)$/);
    return m[1] + mv(m[2]) + m[3].replace(/\/([A-G](?:#|b|♯|♭)?)(?=[)\]]?$)/, (_, b) => "/" + mv(b));
  }
  function tomTransposto(tom, st) {
    if (!tom || !st) return tom;
    const m = tom.match(/^([A-G](?:#|b)?)(m?)/); if (!m) return tom;
    const bem = /b/.test(tom) || ["F", "Dm", "Gm", "Cm", "Fm"].includes(tom);
    return (bem ? NB : NS)[(pc(m[1]) + st + 12) % 12] + m[2];
  }
  const usaBemol = tom => !!tom && (/b/.test(tom) || ["F", "Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"].includes(tom));

  // the chords of a song, most used first (shortcuts in the chord keyboard)
  function acordesDaMusica(song) {
    const n = new Map();
    for (const row of song.linhas) for (const b of row.bars) for (const c of b.a) if (c !== "%") n.set(c, (n.get(c) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }

  // ---------- what looks wrong (estimated songs) ----------
  function problemas(song) {
    const bars = lista(song).map(x => x.b), out = [];
    if (!bars.length) return [{ tipo: "vazia", msg: "sem compassos" }];
    const multi = bars.filter(b => b.a.length >= 2 && !b.a.every(c => c === b.a[0])).length;
    const quatro = bars.filter(b => b.a.length === 4).length;
    const linhas = song.linhas.filter(r => r.bars.length && (r.letra || "").trim());
    const impares = linhas.filter(r => r.bars.length % 2).length;
    if (multi / bars.length > 0.25) out.push({ tipo: "curtos", conserto: "x2", msg: `${Math.round(100 * multi / bars.length)}% dos compassos com 2+ acordes: acordes curtos demais? Provável ×2` });
    if (quatro) out.push({ tipo: "meio", msg: `${quatro} compasso(s) com acordes de ½ tempo` });
    if (linhas.length >= 3 && impares / linhas.length > 0.3) out.push({ tipo: "tortas", conserto: "encaixa4", msg: `${impares} de ${linhas.length} linhas com nº ímpar de compassos: provável "cada linha = 4"` });
    return out;
  }

  function contaCompassos(song) { return lista(song).length; }

  return { clone, ehPct, eventosDaLinha, compassosDeEventos, escala, mudaCompasso, encaixa, duracoes, lista, duplica, insere,
    apaga, divide, junta, repete, marca, poeAcordes, tocar, texto, deTexto, ehAcorde, transpoe, tomTransposto, usaBemol, pc,
    acordesDaMusica, problemas, contaCompassos, ultimos, poeConvencao, convencoes, passos, mesmaConv };
})();

if (typeof module !== "undefined") module.exports = MOD;
