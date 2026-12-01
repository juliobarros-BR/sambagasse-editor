// Editor de músicas · Sambagasse. Screens: the song list (#/) and the editor of one song (#/m/<id>).
// Data: dados/musicas.json (gera_editor.py). Edits stay in this browser (localStorage) until exported; see README.md.
"use strict";

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem("ed." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ed." + k, JSON.stringify(v)); } catch { toast("Não deu para guardar neste navegador (modo privado?)."); } },
  del(k) { try { localStorage.removeItem("ed." + k); } catch {} },
};
// the band and its colours (Paul Tol, as in the app); guests get a neutral one
const MEMBROS = { "Júlio": "#0077BB", "Naná": "#AA4499", "Rômulo": "#44AA99", "Andi": "#882255", "Cynthia": "#CC6677", "Davi": "#332288",
  "Douglas": "#117733", "Edu": "#999933", "Vivi": "#DDAA33", "Angélica": "#33BBEE", "Wellington": "#EE7733" };
const CORES_CANETA = ["#0077BB", "#CC3311", "#117733", "#EE7733", "#AA4499", "#33BBEE", "#DDAA33", "#882255", "#000000"];
const corDe = n => MEMBROS[n] || "#555555";
const eu = () => LS.get("nome", "");
const iniciais = n => String(n || "?").slice(0, 2).toUpperCase();
const ORIGEM = { douglas: ["dg", "Douglas"], estimada: ["est", "estimada"], editada: ["ed", "editada"] };

const S = { musicas: [], porId: {}, song: null, id: null, hist: [], undo: [], redo: [], sel: null, ancora: null, vista: "grade",
  st: 0, bpm: 96, loop: false, agora: null, caneta: false, corCaneta: CORES_CANETA[0], apagaTinta: false, estender: false, filtro: "todas" };

// ---------- small UI helpers ----------
function toast(msg, acao) {
  const t = $("#toast"); t.innerHTML = `<span>${esc(msg)}</span>${acao ? `<button>${esc(acao[0])}</button>` : ""}`; t.hidden = false;
  if (acao) $("button", t).onclick = () => { t.hidden = true; acao[1](); };
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, acao ? 6000 : 3200);
}
function sheet(html, aoAbrir) {
  const w = $("#sheet"), s = $(".sheet", w);
  $("#toast").hidden = true;                          // a toast must never sit over a sheet and catch its taps
  s.innerHTML = `<button class="fecha" aria-label="Fechar">✕</button>` + html; w.hidden = false;
  $(".fecha", s).onclick = fechaSheet; $(".sheet-fundo", w).onclick = fechaSheet;
  aoAbrir && aoAbrir(s); return s;
}
function fechaSheet() { const w = $("#sheet"); w.hidden = true; $(".sheet", w).innerHTML = ""; }
const temaAtual = () => LS.get("tema", "auto");
function aplicaTema() { const t = temaAtual(); if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = t; }

// ---------- data ----------
async function carregaDados() {
  const r = await fetch("dados/musicas.json", { cache: "no-cache" });
  const d = await r.json();
  S.musicas = d.musicas; S.porId = Object.fromEntries(d.musicas.map(m => [m.id, m]));
}
const salvo = id => LS.get("m." + id, null);
function musicaAtual(id) {                          // the edited copy if there is one, else the original
  const s = salvo(id); return s ? s.song : MOD.clone(S.porId[id]);
}
function guarda() {
  LS.set("m." + S.id, { song: S.song, hist: S.hist.slice(-200), quando: Date.now() });
  const ed = new Set(LS.get("editadas", [])); ed.add(S.id); LS.set("editadas", [...ed]);
}

// ---------- editing: every change goes through muda() (undo, history, save, redraw) ----------
function muda(desc, fn, { selDepois } = {}) {
  S.undo.push(JSON.stringify({ song: S.song, sel: S.sel })); if (S.undo.length > 100) S.undo.shift(); S.redo = [];
  const r = fn(S.song);
  S.hist.push({ autor: eu() || "?", quando: Date.now(), desc });
  if (selDepois !== undefined) S.sel = selDepois;
  else if (Array.isArray(r)) S.sel = r.length ? faixaDe(r) : null;
  guarda(); desenhaEditor();
  if (S.song._completadas) { toast(`${S.song._completadas} linha(s) ganharam meio compasso no fim (não fechavam em 4/4)`); delete S.song._completadas; }
}
function desfaz() {
  if (!S.undo.length) return toast("Nada para desfazer.");
  S.redo.push(JSON.stringify({ song: S.song, sel: S.sel }));
  const u = JSON.parse(S.undo.pop()); S.song = u.song; S.sel = u.sel;
  S.hist.push({ autor: eu() || "?", quando: Date.now(), desc: "Desfez a última mudança" });
  guarda(); desenhaEditor();
}
function refaz() {
  if (!S.redo.length) return toast("Nada para refazer.");
  S.undo.push(JSON.stringify({ song: S.song, sel: S.sel }));
  const u = JSON.parse(S.redo.pop()); S.song = u.song; S.sel = u.sel;
  S.hist.push({ autor: eu() || "?", quando: Date.now(), desc: "Refez" });
  guarda(); desenhaEditor();
}

// selection = a range of flat bar indices {a, b}; converts to [{r, i}] for the model
const lista = () => MOD.lista(S.song);
function faixaDe(rs) { const L = lista(), idx = rs.map(({ r, i }) => L.findIndex(x => x.r === r && x.i === i)).filter(x => x >= 0); return idx.length ? { a: Math.min(...idx), b: Math.max(...idx) } : null; }
function selecao() { if (!S.sel) return []; const L = lista(); return L.slice(S.sel.a, S.sel.b + 1).map(({ r, i }) => ({ r, i })); }
function linhasSel() { return [...new Set(selecao().map(x => x.r))]; }
const nomeAcorde = c => c === "%" ? "%" : MOD.transpoe(c, S.st, MOD.usaBemol(MOD.tomTransposto(S.song.tom, S.st)));

// ---------- list ----------
function desenhaLista() {
  SOM.para();
  const ed = new Set(LS.get("editadas", []));
  const q = LS.get("busca", "");
  const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const itens = S.musicas.map(m => {
    const s = ed.has(m.id) ? musicaAtual(m.id) : m;
    return { m, s, editada: ed.has(m.id), prob: MOD.problemas(s) };
  }).filter(x => !q || norm(x.m.titulo + " " + (x.m.versao || "")).includes(norm(q)))
    .filter(x => S.filtro === "todas" || (S.filtro === "conserto" && x.prob.length && x.m.origem === "estimada" && !x.editada)
      || (S.filtro === "douglas" && x.m.origem === "douglas") || (S.filtro === "editadas" && x.editada));
  const nConserto = S.musicas.filter(m => m.origem === "estimada" && !ed.has(m.id) && MOD.problemas(m).length).length;
  $("#app").innerHTML = `
    <div class="top"><img src="assets/logo.png" alt="Sambagasse"><h1>Editor de músicas</h1><span class="grow"></span>
      <button class="btn sm quiet" id="quem">${eu() ? `<span class="av" style="background:${corDe(eu())};width:20px;height:20px;font-size:9px">${esc(iniciais(eu()))}</span> ${esc(eu())}` : "Quem é você?"}</button>
      <button class="btn sm quiet" id="tema" title="Tema">${temaAtual() === "dark" ? "☾" : temaAtual() === "light" ? "☀" : "◐"}</button></div>
    <div class="lista">
      <div class="intro"><h2>Conserte as músicas do tocador</h2>
        Muitas músicas tocam com acordes curtos ou longos demais porque a duração foi <b>estimada pela cifra</b>. Aqui você vê os compassos,
        ouve e conserta: <span class="k">×2</span> <span class="k">÷2</span> na música toda, <span class="k">cada linha = 4</span>, trocar, duplicar, apagar e
        acrescentar compassos, ou escrever em texto. As músicas do <b>Douglas</b> já vêm com os compassos reais.
        <div class="small muted" style="margin-top:6px">O que você muda fica <b>neste navegador</b>. Para mandar para a banda: dentro da música, ⋯ → Exportar.</div></div>
      <input id="busca" placeholder="Buscar música…" value="${esc(q)}" style="width:100%">
      <div class="filtros">
        ${[["todas", `Todas · ${S.musicas.length}`], ["conserto", `Precisa conserto · ${nConserto}`], ["douglas", `Do Douglas · ${S.musicas.filter(m => m.origem === "douglas").length}`], ["editadas", `Editadas aqui · ${ed.size}`]]
          .map(([k, t]) => `<button data-f="${k}" class="${S.filtro === k ? "on" : ""}">${t}</button>`).join("")}
      </div>
      <div id="itens">${itens.map(({ m, s, editada, prob }) => `
        <div class="it"><div class="row"><span class="t grow">${esc(m.titulo)}${m.versao ? ` <span class="small muted">· ${esc(m.versao)}</span>` : ""}</span>
          ${editada ? `<span class="chip ed">editada aqui</span>` : ""}<span class="chip ${ORIGEM[m.origem][0]}">${ORIGEM[m.origem][1]}</span></div>
          <div class="why">${[s.tom && "Tom " + esc(s.tom), `${MOD.contaCompassos(s)} compassos`, prob.map(p => esc(p.msg)).join(" · ")].filter(Boolean).join(" · ")}</div>
          <div class="acts"><button class="btn sm navy" data-abre="${esc(m.id)}">Abrir</button>
            ${!editada && prob.some(p => p.conserto === "x2") ? `<button class="btn sm" data-fix="x2" data-id="${esc(m.id)}">×2 e ouvir</button>` : ""}
            ${!editada && prob.some(p => p.conserto === "encaixa4") ? `<button class="btn sm" data-fix="encaixa4" data-id="${esc(m.id)}">Encaixar 4 e ouvir</button>` : ""}
          </div></div>`).join("") || `<div class="muted" style="padding:20px;text-align:center">Nenhuma música.</div>`}
      </div>
      <div class="waves"></div>
      <div class="tiny muted" style="margin-top:10px">Dados: cifras do repertório e cifras de compassos do Douglas (tecnologia/musica/gera_editor.py).</div>
    </div>`;
  $("#busca").oninput = e => { LS.set("busca", e.target.value); clearTimeout(desenhaLista.t); desenhaLista.t = setTimeout(() => { desenhaLista(); const b = $("#busca"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 200); };
  $$("[data-f]").forEach(b => b.onclick = () => { S.filtro = b.dataset.f; desenhaLista(); });
  $$("[data-abre]").forEach(b => b.onclick = () => location.hash = "#/m/" + encodeURIComponent(b.dataset.abre));
  $$("[data-fix]").forEach(b => b.onclick = () => { location.hash = "#/m/" + encodeURIComponent(b.dataset.id) + "?fix=" + b.dataset.fix; });
  $("#quem").onclick = escolheNome;
  $("#tema").onclick = () => { const o = ["auto", "light", "dark"]; LS.set("tema", o[(o.indexOf(temaAtual()) + 1) % 3]); aplicaTema(); desenhaLista(); };
}

function escolheNome(depois) {
  sheet(`<h3>Quem está editando?</h3><div class="small muted">Seu nome vai no histórico de cada mudança. Fica salvo neste navegador.</div>
    <div class="keys k3" style="margin-top:12px">${Object.keys(MEMBROS).map(n => `<button class="sm" data-n="${esc(n)}" style="border-left:6px solid ${MEMBROS[n]}">${esc(n)}</button>`).join("")}</div>
    <div class="row" style="margin-top:10px"><input id="outro" placeholder="Outro nome" class="grow"><button class="btn sm navy" id="ok">OK</button></div>`, s => {
    const escolhe = n => { if (!n.trim()) return; LS.set("nome", n.trim()); fechaSheet(); typeof depois === "function" ? depois() : rota(); };
    $$("[data-n]", s).forEach(b => b.onclick = () => escolhe(b.dataset.n));
    $("#ok", s).onclick = () => escolhe($("#outro", s).value);
  });
}

// ---------- editor ----------
function abreEditor(id, fix) {
  if (!S.porId[id]) { toast("Música não encontrada."); location.hash = "#/"; return; }
  if (S.id !== id) {
    SOM.para();
    const sv = salvo(id);
    S.id = id; S.song = musicaAtual(id); S.hist = sv ? sv.hist || [] : []; S.undo = []; S.redo = []; S.sel = null; S.st = 0; S.agora = null;
    S.bpm = S.song.bpm || LS.get("bpm", 96); S.vista = "grade"; S.caneta = false;
  }
  desenhaEditor();
  if (fix) {
    history.replaceState(null, "", "#/m/" + encodeURIComponent(id));
    if (fix === "x2") muda("Durações ×2 na música toda (conserto sugerido)", s => { MOD.escala(s, 2); });
    if (fix === "encaixa4") muda("Cada linha = 4 compassos (conserto sugerido)", s => { MOD.encaixa(s, 4); });
    toca();
  }
}

function desenhaEditor() {
  const s = S.song, orig = S.porId[S.id], editada = !!salvo(S.id);
  const tons = []; if (s.tom) for (let st = -6; st <= 5; st++) tons.push([st, MOD.tomTransposto(s.tom, st)]);
  const escopo = S.sel ? `linhas ${linhasSel().map(r => r + 1).join(", ")}` : "música toda";
  $("#app").innerHTML = `
    <div class="top"><button class="back" id="volta" aria-label="Voltar">‹</button><img src="assets/logo.png" alt="">
      <div class="grow" style="min-width:0"><div class="tit">${esc(s.titulo)}</div><div class="tiny muted sub">${esc(orig.fonte || "")}${orig.versao ? " · " + esc(orig.versao) : ""}</div></div>
      ${editada ? `<span class="chip ed">rascunho</span>` : ""}<span class="chip ${ORIGEM[orig.origem][0]}">${ORIGEM[orig.origem][1]}</span>
      <div class="seg" id="vistas">${[["grade", "▦ Grade"], ["tempo", "≋ Tempo"], ["texto", "✎ Texto"], ["letra", "♪ Letra"]].map(([k, t]) => `<button data-v="${k}" class="${S.vista === k ? "on" : ""}">${t}</button>`).join("")}
        <button data-caneta class="${S.caneta ? "on" : ""}" title="Caneta: escrever por cima">✍</button></div>
      <button class="btn sm quiet" id="undo" title="Desfazer (Ctrl+Z)" ${S.undo.length ? "" : "disabled"}>↶</button>
      <button class="btn sm quiet" id="redo" title="Refazer" ${S.redo.length ? "" : "disabled"}>↷</button>
      <button class="btn sm quiet" id="mais" title="Exportar, importar, restaurar">⋯</button></div>
    <div class="glob">
      <span class="lab">${esc(escopo)}</span>
      <span class="grp"><span class="small muted">Conta em</span><span class="seg">${[2, 4].map(n => `<button data-comp="${n}" class="${s.compasso === n ? "on" : ""}">${n}</button>`).join("")}</span></span>
      <span class="grp"><span class="small muted">Durações</span><button class="btn sm quiet" id="meia" title="Cada acorde dura metade">÷2 metade</button><button class="btn sm navy" id="dobro" title="Cada acorde dura o dobro">×2 dobro</button></span>
      <span class="grp"><span class="small muted">Cada linha =</span><span class="seg">${[2, 4, 8].map(n => `<button data-enc="${n}">${n}</button>`).join("")}</span><span class="small muted">compassos</span></span>
      <span class="grp"><span class="small muted">♩</span><input type="number" id="bpm" min="40" max="220" value="${S.bpm}"></span>
      ${tons.length ? `<span class="grp"><span class="small muted">Tom</span><select id="tom">${tons.map(([st, t]) => `<option value="${st}" ${st === S.st ? "selected" : ""}>${t}${st ? ` (${st > 0 ? "+" : ""}${st})` : ""}</option>`).join("")}</select></span>` : ""}
    </div>
    <div class="corpo"><div class="palco" id="palco"></div><aside class="lado" id="lado"></aside></div>
    <div id="acoes"></div>
    <div class="transp">
      <button class="play" id="play" aria-label="Tocar">${SOM.tocando() ? "❚❚" : "▶"}</button>
      <button class="campo" id="onde">Compasso<b id="compN">${S.agora != null ? S.agora + 1 : (S.sel ? S.sel.a + 1 : 1)} / ${lista().length}</b></button>
      <button class="campo ${S.loop ? "on" : ""}" id="loop">Loop<b>${S.loop ? (S.sel ? `c. ${S.sel.a + 1}–${S.sel.b + 1}` : "música") : "desligado"}</b></button>
      <button class="campo ${SOM.P.contagem ? "on" : ""}" id="cont">Contagem<b>${SOM.P.contagem ? "1 compasso" : "não"}</b></button>
      <button class="campo" id="inst">Sons<b>${["cavaco", "baixo", "groove", "frases", "clique"].filter(k => SOM.P.ativo[k]).join(" · ") || "nenhum"}</b></button>
      <span class="grow"></span><span class="small muted" style="white-space:nowrap">${S.sel ? "Toque no ▶ para tocar a partir da seleção" : "Toque num compasso para selecionar"}</span>
    </div>`;
  ligaTopo();
  if (S.vista === "grade") desenhaGrade();
  else if (S.vista === "tempo") desenhaTempo();
  else if (S.vista === "texto") desenhaTexto();
  else desenhaLetra();
  desenhaLado(); desenhaAcoes();
}

function ligaTopo() {
  $("#volta").onclick = () => { location.hash = "#/"; };
  $$("[data-v]").forEach(b => b.onclick = () => { S.vista = b.dataset.v; if (S.vista !== "grade") S.caneta = false; desenhaEditor(); });
  $("[data-caneta]").onclick = () => { S.caneta = !S.caneta; if (S.caneta) S.vista = "grade"; desenhaEditor(); };
  $("#undo").onclick = desfaz; $("#redo").onclick = refaz; $("#mais").onclick = menuMais;
  $$("[data-comp]").forEach(b => b.onclick = () => { const n = +b.dataset.comp; if (n !== S.song.compasso) muda(`Conta em ${n} (${n}/4)`, s => { MOD.mudaCompasso(s, n); }, { selDepois: null }); });
  const alvo = () => S.sel ? linhasSel() : null, onde = () => S.sel ? ` nas linhas ${linhasSel().map(r => r + 1).join(", ")}` : " na música toda";
  $("#dobro").onclick = () => { const n0 = lista().length, l = alvo(), o = onde(); muda(`Durações ×2${o}`, s => { MOD.escala(s, 2, l); }, { selDepois: null }); toast(`×2: ${n0} → ${lista().length} compassos`, ["Desfazer", desfaz]); };
  $("#meia").onclick = () => { const n0 = lista().length, l = alvo(), o = onde(); muda(`Durações ÷2${o}`, s => { MOD.escala(s, 0.5, l); }, { selDepois: null }); toast(`÷2: ${n0} → ${lista().length} compassos`, ["Desfazer", desfaz]); };
  $$("[data-enc]").forEach(b => b.onclick = () => { const n = +b.dataset.enc, l = alvo(), o = onde(); muda(`Cada linha = ${n} compassos${o}`, s => { MOD.encaixa(s, n, l); }, { selDepois: null }); toast(`Cada linha agora tem ${n} compassos. Ouça com ▶.`, ["Desfazer", desfaz]); });
  $("#bpm").onchange = e => { S.bpm = Math.max(40, Math.min(220, +e.target.value || 96)); LS.set("bpm", S.bpm); if (SOM.tocando()) toca(); };
  const tom = $("#tom"); if (tom) tom.onchange = e => { S.st = +e.target.value; desenhaEditor(); if (SOM.tocando()) toca(); };
  $("#play").onclick = () => SOM.tocando() ? paraSom() : toca();
  $("#loop").onclick = () => { S.loop = !S.loop; desenhaEditor(); if (SOM.tocando()) toca(); };
  $("#cont").onclick = () => { SOM.P.contagem = !SOM.P.contagem; desenhaEditor(); };
  $("#inst").onclick = () => sheet(`<h3>Sons</h3><div class="keys k4" style="margin-top:8px">${["cavaco", "baixo", "groove", "frases", "clique"].map(k => `<button class="sm ${SOM.P.ativo[k] ? "on" : ""}" data-i="${k}">${k}</button>`).join("")}</div>
    <div class="small muted" style="margin-top:8px">Cavaco e baixo tocam os acordes; groove = surdo, tamborim, ganzá e pandeiro; frases = as gravadas nas convenções; clique = metrônomo.</div>`, sh => {
    $$("[data-i]", sh).forEach(b => b.onclick = () => { SOM.P.ativo[b.dataset.i] = !SOM.P.ativo[b.dataset.i]; b.classList.toggle("on"); desenhaEditor(); });
  });
  $("#onde").onclick = () => { if (S.agora != null) { const el = $(`.bar[data-f="${S.agora}"]`); el && el.scrollIntoView({ block: "center", behavior: "smooth" }); } };
}

// ---------- the grid ----------
function desenhaGrade() {
  const s = S.song, L = lista(), cols = s.compasso === 4 ? 4 : 8;
  const sel = S.sel, multi = new Map();
  // bars with more chords than the song usually has (a likely estimate error) are tinted
  const tipico = s.linhas.flatMap(r => r.bars).filter(b => b.a.length === 1).length > 0.6 * L.length;
  let f = 0;
  const h = [];
  s.linhas.forEach((row, r) => {
    if (row.secao) h.push(`<div class="sec-t"><span class="tag">${esc(row.secao.slice(0, 18))}</span></div>`);
    const bars = row.bars.map((b, i) => {
      const k = f++, pct = MOD.ehPct(b), sl = b.a.map(c => `<span class="sl">${esc(nomeAcorde(c))}</span>`).join("");
      const cls = ["bar", pct ? "pct" : "", b.a.length > 1 ? "multi" : "", b.a.length > 2 ? "q4" : "", sel && k >= sel.a && k <= sel.b ? "sel" : "",
        S.agora === k ? "now" : "", tipico && b.a.length > 1 && !b.a.every(c => c === b.a[0]) ? "warn" : "", i === row.bars.length - 1 ? "fimlinha" : ""].filter(Boolean).join(" ");
      const mk = [b.ri && `<span class="mk ri">𝄆</span>`, b.rf && `<span class="mk rf">𝄇</span>`, b.v && `<span class="mk v">${b.v}.</span>`, b.s && `<span class="mk s">𝄋</span>`,
        b.f && `<span class="mk f">𝄐</span>`, b.n && `<span class="mk n" title="${esc(b.n)}">✱</span>`].filter(Boolean).join("");
      const cv = b.cv ? `<span class="mk cvm">⚡${b.cv.vez ? `<small>${b.cv.vez}ª</small>` : ""}${b.cv.fr ? "♫" : ""}</span><span class="cvr ${b.cv.h} ${b.cv.p}">${[...b.cv.r].map(c => `<i class="${c === "X" ? "ac" : c === "x" ? "hit" : ""}"></i>`).join("")}</span>` : "";
      const dica = b.cv ? ` · ⚡ ${esc(b.cv.nome || "convenção")} (${esc(NOME_HP[b.cv.h])} · ${esc(NOME_HP[b.cv.p])})` : "";
      return `<div class="${cls}${b.cv ? " cv" : ""}" data-f="${k}" title="c. ${k + 1}${b.n ? " · " + esc(b.n) : ""}${dica}">${mk}${cv}${sl}</div>`;
    }).join("");
    h.push(`<div class="linha"><button class="n" data-linha="${r}" title="Linha ${r + 1}: seção, letra, encaixar, toque nas trocas…">${r + 1}</button>
      <div class="bars" style="--cols:${cols}">${bars}${row.bars.length ? "" : `<div class="bar add" data-addlinha="${r}">＋ compasso</div>`}</div>
      <div class="letra" data-letra="${r}">${esc(row.letra || "")}</div></div>`);
  });
  h.push(`<div class="linha"><span></span><div class="bars" style="--cols:${cols}"><div class="bar add" id="addfim">＋ compasso</div><div class="bar add" id="addlinha" style="grid-column:span 2">＋ linha</div></div></div>`);
  if (s.notas && s.notas.length) h.push(`<div class="small muted" style="margin:12px 0 0 34px">${s.notas.map(esc).join(" · ")}</div>`);
  const palco = $("#palco");
  palco.innerHTML = `<div id="grade" style="position:relative">${h.join("")}<svg class="tinta ${S.caneta ? "ativa" : ""}" id="tinta"></svg></div>`;
  void multi;
  // tap: select · shift/extend: range · tap the selected bar again: chord keyboard · drag with a mouse: range
  let arrastando = false;
  $$(".bar[data-f]", palco).forEach(el => {
    el.onpointerdown = e => {
      if (S.caneta) return;
      const k = +el.dataset.f;
      if (e.shiftKey || S.estender) { estende(k); S.estender = false; return; }
      if (S.sel && S.sel.a === k && S.sel.b === k && e.detail < 2) { teclado(); return; }
      S.sel = { a: k, b: k }; S.ancora = k; arrastando = e.pointerType === "mouse";
      atualizaSel();
    };
    el.onpointerenter = () => { if (arrastando) estende(+el.dataset.f); };
  });
  palco.onpointerup = () => { arrastando = false; };
  $$("[data-linha]", palco).forEach(b => b.onclick = () => menuLinha(+b.dataset.linha));
  $$("[data-letra]", palco).forEach(b => b.onclick = () => editaLetra(+b.dataset.letra));
  $$("[data-addlinha]", palco).forEach(b => b.onclick = () => { const r = +b.dataset.addlinha; muda(`Compasso novo na linha ${r + 1}`, s => { s.linhas[r].bars.push({ a: [MOD.ultimos(s)[r] || "C"] }); return [{ r, i: 0 }]; }); });
  $("#addfim", palco).onclick = () => muda("Compasso novo no fim", s => { const r = s.linhas.length - 1; s.linhas[r].bars.push({ a: ["%"] }); return [{ r, i: s.linhas[r].bars.length - 1 }]; });
  $("#addlinha", palco).onclick = () => muda("Linha nova no fim", s => { s.linhas.push({ letra: "", bars: [{ a: ["%"] }, { a: ["%"] }, { a: ["%"] }, { a: ["%"] }] }); const r = s.linhas.length - 1; return [{ r, i: 0 }, { r, i: 3 }]; });
  ligaCaneta();
}
function estende(k) { const a = S.ancora ?? (S.sel ? S.sel.a : k); S.sel = { a: Math.min(a, k), b: Math.max(a, k) }; atualizaSel(); }
function atualizaSel() {
  $$(".bar[data-f]").forEach(el => { const k = +el.dataset.f; el.classList.toggle("sel", !!S.sel && k >= S.sel.a && k <= S.sel.b); });
  desenhaAcoes(); desenhaLado();
  const lab = $(".glob .lab"); if (lab) lab.textContent = S.sel ? `linhas ${linhasSel().map(r => r + 1).join(", ")}` : "música toda";
  const c = $("#compN"); if (c && S.agora == null) c.textContent = `${S.sel ? S.sel.a + 1 : 1} / ${lista().length}`;
}

// ---------- action bar ----------
function desenhaAcoes() {
  const box = $("#acoes"); if (!box) return;
  if (!S.sel || S.vista !== "grade" || S.caneta) { box.innerHTML = ""; return; }
  const n = S.sel.b - S.sel.a + 1;
  box.innerHTML = `<div class="acoes">
    <span class="info">c. ${S.sel.a + 1}${n > 1 ? "–" + (S.sel.b + 1) : ""}</span>
    <button data-a="acorde"><i>♪</i>Acorde</button><button data-a="estende" class="${S.estender ? "on" : ""}"><i>⇔</i>Até…</button>
    <button data-a="dup"><i>⧉</i>Duplicar</button><button data-a="antes"><i>⇤＋</i>Antes</button><button data-a="depois"><i>＋⇥</i>Depois</button>
    <button data-a="divide"><i>½</i>Dividir</button><button data-a="junta" ${n < 2 ? "disabled style=opacity:.4" : ""}><i>⇔</i>Juntar</button>
    <button data-a="repete"><i>𝄆𝄇</i>Repetir</button><button data-a="conv"><i>⚡</i>Convenção</button><button data-a="loop"><i>⟲</i>Loop</button><button data-a="mais"><i>⋯</i>Mais</button>
    <button data-a="apaga" class="del"><i>✕</i>Apagar</button><button data-a="fecha"><i>✓</i>Pronto</button></div>`;
  $$("[data-a]", box).forEach(b => b.onclick = () => acao(b.dataset.a));
}
function acao(a) {
  const sel = selecao(), n = sel.length, faixa = `c. ${S.sel.a + 1}${n > 1 ? "–" + (S.sel.b + 1) : ""}`;
  if (a === "acorde") return teclado();
  if (a === "estende") { S.estender = !S.estender; toast(S.estender ? "Toque no último compasso da seleção" : "Ok"); return desenhaAcoes(); }
  if (a === "dup") return muda(`Duplicou ${faixa}`, s => MOD.duplica(s, sel));
  if (a === "antes") return muda(`Compasso novo antes de ${faixa}`, s => MOD.insere(s, sel, false));
  if (a === "depois") return muda(`Compasso novo depois de ${faixa}`, s => MOD.insere(s, sel, true));
  if (a === "divide") { muda(`Dividiu ${faixa} (2 acordes no compasso)`, s => MOD.divide(s, sel)); if (n === 1) teclado(1); return; }
  if (a === "junta") return muda(`Juntou ${faixa} num compasso`, s => MOD.junta(s, sel));
  if (a === "repete") return muda(`Repetição em ${faixa}`, s => MOD.repete(s, sel));
  if (a === "conv") return editaConvencao();
  if (a === "loop") { S.loop = true; return toca(); }
  if (a === "apaga") { const tem = n > 1 ? `${n} compassos` : "o compasso"; return muda(`Apagou ${faixa}`, s => MOD.apaga(s, sel)), toast(`Apagou ${tem}.`, ["Desfazer", desfaz]); }
  if (a === "fecha") { S.sel = null; S.estender = false; return desenhaEditor(); }
  if (a === "mais") return sheet(`<h3>${faixa}</h3>
    <div class="keys k3" style="margin-top:6px">
      <button class="sm" data-m="v1">1ª casa</button><button class="sm" data-m="v2">2ª casa</button><button class="sm" data-m="v0">sem casa</button>
      <button class="sm" data-m="s">𝄋 segno</button><button class="sm" data-m="f">𝄐 fermata</button><button class="sm" data-m="pct">% repetir anterior</button></div>
    <div class="lbl">Nota no compasso</div><div class="row"><input id="nota" class="grow" value="${esc(S.song.linhas[sel[0].r].bars[sel[0].i].n || "")}" placeholder="ex.: breque, todos param, ijexá"><button class="btn sm navy" id="okn">Salvar</button></div>`, sh => {
    $$("[data-m]", sh).forEach(b => b.onclick = () => {
      const m = b.dataset.m; fechaSheet();
      if (m[0] === "v") muda(m === "v0" ? `Tirou a casa de ${faixa}` : `${m[1]}ª casa em ${faixa}`, s => MOD.marca(s, sel.slice(0, 1), "v", m === "v0" ? null : +m[1]));
      else if (m === "pct") muda(`% em ${faixa}`, s => MOD.poeAcordes(s, sel, ["%"]));
      else { const b0 = S.song.linhas[sel[0].r].bars[sel[0].i]; muda(`${m === "s" ? "Segno" : "Fermata"} em ${faixa}`, s => MOD.marca(s, sel.slice(0, 1), m, !b0[m])); }
    });
    $("#okn", sh).onclick = () => { const v = $("#nota", sh).value.trim(); fechaSheet(); muda(v ? `Nota em ${faixa}: ${v}` : `Tirou a nota de ${faixa}`, s => MOD.marca(s, sel.slice(0, 1), "n", v || null)); };
  });
}

// ---------- chord keyboard ----------
const TIPOS = [["", "maior"], ["m", "m"], ["7", "7"], ["7M", "7M"], ["m7", "m7"], ["m7(b5)", "m7(b5)"], ["º", "º"], ["6", "6"], ["m6", "m6"], ["7(4)", "7(4)"], ["5+", "5+"], ["m7M", "m7M"]];
const TENSOES = ["9", "b9", "#9", "11", "#11", "13", "b13"];
function separa(sym) {                               // chord → {raiz, acc, tipo, tens, baixo} (best effort; free text always works)
  const m = String(sym).match(/^([A-G])([#b]?)(.*?)(?:\/([A-G][#b]?))?$/); if (!m) return null;
  let resto = m[3], tens = [];
  const p = resto.match(/\(([^)]*)\)$/);
  if (p && !/^m7\(b5\)$|^7\(4\)$/.test(resto)) { const dentro = p[1].split(/[,/]/); if (dentro.every(t => TENSOES.includes(t))) { tens = dentro; resto = resto.slice(0, -p[0].length); } }
  const tipo = TIPOS.find(([t]) => t === resto) ? resto : null;
  return { raiz: m[1], acc: m[2], tipo: tipo ?? resto, livre: tipo === null, tens, baixo: m[4] || "" };
}
function junta(p) { return p.raiz + p.acc + p.tipo + (p.tens.length ? `(${p.tens.join(",")})` : "") + (p.baixo ? "/" + p.baixo : ""); }
function teclado(slotInicial) {
  const sel = selecao(); if (!sel.length) return;
  const b0 = S.song.linhas[sel[0].r].bars[sel[0].i];
  let slots = b0.a.map(c => c === "%" ? (MOD.ultimos(S.song)[sel[0].r] || "%") : c), ativo = Math.min(slotInicial || 0, slots.length - 1), modoBaixo = false;
  if (MOD.ehPct(b0)) { const L = lista(), idx = S.sel.a; let ant = null; for (let j = idx - 1; j >= 0 && !ant; j--) { const a = L[j].b.a.filter(c => c !== "%"); if (a.length) ant = a[a.length - 1]; } slots = [ant || "C"]; }
  const daMusica = MOD.acordesDaMusica(S.song).slice(0, 14);
  const faixa = `c. ${S.sel.a + 1}${sel.length > 1 ? "–" + (S.sel.b + 1) : ""}`;
  const s = sheet(`<h3>Acordes · ${faixa}</h3><div id="tk"></div>`);
  const desenha = () => {
    const p = separa(slots[ativo]) || { raiz: "C", acc: "", tipo: "", tens: [], baixo: "" };
    $("#tk", s).innerHTML = `
      <div class="row"><span class="small muted grow">Acordes no compasso (cada um dura a mesma parte)</span>
        <span class="seg">${[1, 2, 3, 4].map(n => `<button data-n="${n}" class="${slots.length === n ? "on" : ""}">${n}</button>`).join("")}</span></div>
      <div class="slots">${slots.map((c, i) => `<button data-s="${i}" class="${i === ativo ? "on" : ""}">${esc(c)}</button>`).join("")}
        <button class="btn sm quiet" id="ouve" style="height:44px">▶</button></div>
      <div class="lbl">Desta música</div><div class="daqui">${daMusica.map(c => `<button data-c="${esc(c)}">${esc(c)}</button>`).join("")}<button data-c="%">%</button></div>
      <div class="lbl">${modoBaixo ? "Baixo (toque a nota do baixo)" : "Nota"}</div>
      <div class="keys k7">${"CDEFGAB".split("").map(n => `<button data-r="${n}" class="${(modoBaixo ? (p.baixo || "")[0] : p.raiz) === n ? "on" : ""}">${n}</button>`).join("")}</div>
      <div class="keys k3" style="margin-top:5px">${[["b", "♭"], ["", "♮"], ["#", "♯"]].map(([a, t]) => `<button class="sm ${(modoBaixo ? (p.baixo || "").slice(1) : p.acc) === a ? "on" : ""}" data-acc="${a}">${t}</button>`).join("")}</div>
      <div class="lbl">Tipo</div>
      <div class="keys k4">${TIPOS.map(([t, nome]) => `<button class="sm ${p.tipo === t ? "on" : ""}" data-t="${esc(t)}">${esc(nome)}</button>`).join("")}</div>
      <div class="lbl">Tensão e baixo</div>
      <div class="keys k4">${TENSOES.map(t => `<button class="sm ${p.tens.includes(t) ? "on" : ""}" data-x="${t}">${t}</button>`).join("")}<button class="sm ${modoBaixo || p.baixo ? "on" : ""}" id="baixo">/ baixo${p.baixo ? " " + esc(p.baixo) : ""}</button></div>
      <div class="lbl">Ou digite</div>
      <div class="row"><input id="livre" class="grow" value="${esc(slots[ativo])}" style="font-family:var(--mono);font-weight:700"><button class="btn sm quiet" id="usa">Usar</button></div>
      <div class="row" style="margin-top:14px"><button class="btn quiet grow" id="cancela">Cancelar</button><button class="btn grow" id="ok">OK · ${esc(slots.join(" "))}</button></div>`;
    const set = v => { slots[ativo] = v; if (v !== "%") SOM.acorde(MOD.transpoe(v, S.st)); desenha(); };
    $$("[data-n]", s).forEach(b => b.onclick = () => { const n = +b.dataset.n; while (slots.length < n) slots.push(slots[slots.length - 1]); slots = slots.slice(0, n); ativo = Math.min(ativo, n - 1); desenha(); });
    $$("[data-s]", s).forEach(b => b.onclick = () => { ativo = +b.dataset.s; modoBaixo = false; desenha(); });
    $$("[data-c]", s).forEach(b => b.onclick = () => { set(b.dataset.c); if (ativo < slots.length - 1) { ativo++; desenha(); } });
    $$("[data-r]", s).forEach(b => b.onclick = () => { if (modoBaixo) { p.baixo = b.dataset.r; modoBaixo = false; } else { p.raiz = b.dataset.r; p.acc = ""; } set(junta(p)); });
    $$("[data-acc]", s).forEach(b => b.onclick = () => { if (modoBaixo || p.baixo) p.baixo = (p.baixo || p.raiz)[0] + b.dataset.acc; else p.acc = b.dataset.acc; set(junta(p)); });
    $$("[data-t]", s).forEach(b => b.onclick = () => { p.tipo = b.dataset.t; set(junta(p)); });
    $$("[data-x]", s).forEach(b => b.onclick = () => { const t = b.dataset.x; p.tens = p.tens.includes(t) ? p.tens.filter(x => x !== t) : [...p.tens, t]; set(junta(p)); });
    $("#baixo", s).onclick = () => { if (p.baixo) { p.baixo = ""; set(junta(p)); } else { modoBaixo = true; desenha(); } };
    $("#usa", s).onclick = () => { const v = $("#livre", s).value.trim(); if (!v) return; if (v !== "%" && !MOD.ehAcorde(v)) toast(`"${v}" não parece um acorde, mas vai assim mesmo.`); set(v); };
    $("#livre", s).onkeydown = e => { if (e.key === "Enter") $("#usa", s).click(); };
    $("#ouve", s).onclick = () => SOM.acorde(MOD.transpoe(slots[ativo], S.st));
    $("#cancela", s).onclick = fechaSheet;
    $("#ok", s).onclick = () => {
      fechaSheet();
      const antes = b0.a.join(" "), depois = slots.join(" ");
      if (antes === depois && sel.length === 1) return;
      muda(`${faixa}: ${antes} → ${depois}`, so => { MOD.poeAcordes(so, sel, slots); }, { selDepois: S.sel });
    };
  };
  desenha();
}

// ---------- conventions (breques): what harmony and percussion do on the selected bars ----------
const NOME_HP = { toca: "segue", para: "para", conv: "convenção" };
const TIPOS_CONV = [
  ["para", "conv", "Harmonia para, percussão faz a convenção", "PA PA PA PA da bateria; cordas em silêncio"],
  ["conv", "conv", "Todos juntos na convenção", "Todo mundo ataca junto nos mesmos pontos"],
  ["para", "para", "Breque: todos param", "Silêncio total nesses compassos"],
  ["conv", "toca", "Harmonia faz a convenção, percussão segue", "Ataques das cordas por cima do groove"],
  ["para", "toca", "Só percussão", "A harmonia para, o groove continua"],
  ["toca", "para", "Só harmonia", "A percussão para, as cordas continuam"],
  ["toca", "toca", "Todos seguem + frase gravada", "Nada para; toca a frase gravada (cavaco, violão…) por cima"],
];
const INSTRUMENTOS = ["Cavaco", "Violão 7", "Violão", "Banjo", "Voz", "Sopro", "Outro"];
// one 2/4 bar (8 sixteenths); 4/4 repeats it
const RITMOS = [["PA PA PA PA", "x.x.x.x."], ["Só o 1", "X......."], ["1 e 2", "X...X..."], ["3 ataques (3+3+2)", "X..x..x."],
  ["Contratempo", "..x...x."], ["Teleco-teco", "x.xx.x.x"], ["Semicolcheias", "xxxxxxxx"], ["Vazio", "........"]];
const NOMES_CONV = ["breque", "PAPAPA", "3 ataques", "todos param", "virada", "convenção do refrão", "ijexá", "segura"];

function editaConvencao() {
  const sel = selecao(); if (!sel.length) return;
  const bpb = S.song.compasso, n = MOD.passos(bpb), nb = sel.length;
  const b0 = S.song.linhas[sel[0].r].bars[sel[0].i];
  const existente = !!b0.cv;
  let h = b0.cv ? b0.cv.h : "para", p = b0.cv ? b0.cv.p : "conv", nome = b0.cv ? b0.cv.nome || "" : "";
  let vez = b0.cv ? b0.cv.vez || 0 : 0, fr = b0.cv ? b0.cv.fr || null : null, info = null;
  // inside a repeat? (the first selected bar is played more than once)
  const naRepeticao = MOD.tocar(S.song).compassos.filter(x => x.flat === S.sel.a).length > 1;
  if (fr) FRASES.carrega(fr).then(r => { info = r || { perdida: true }; if ($("#cvb", s)) desenha(); });
  let r = sel.map(({ r: rr, i }) => (S.song.linhas[rr].bars[i].cv || {}).r || "").join("");
  if (!r.replace(/\./g, "")) r = Array.from({ length: nb }, () => "x.x.x.x.".repeat(bpb / 2)).join("");
  r = r.padEnd(nb * n, ".").slice(0, nb * n);
  const faixa = `c. ${S.sel.a + 1}${nb > 1 ? "–" + (S.sel.b + 1) : ""}`;
  let ouvindo = false, gravando = null;
  const s = sheet(`<h3>⚡ Convenção · ${faixa}</h3><div id="cvb"></div>`);
  const fecha = () => { if (ouvindo || gravando) SOM.para(); clearTimeout(gravando); };
  $(".fecha", s).onclick = () => { fecha(); fechaSheet(); };
  $(".sheet-fundo").onclick = () => { fecha(); fechaSheet(); };
  const cv = () => ({ h, p, r, ...(nome ? { nome } : {}), ...(vez ? { vez } : {}), ...(fr ? { fr } : {}) });
  const ouve = async () => {
    const tmp = MOD.clone(S.song); MOD.poeConvencao(tmp, sel, cv());
    ouvindo = true;
    const frases = await preparaFrases(tmp);
    SOM.toca({ song: tmp, bpm: S.bpm, st: S.st, bemol: MOD.usaBemol(MOD.tomTransposto(S.song.tom, S.st)), de: Math.max(0, S.sel.a - 1), ate: Math.min(lista().length - 1, S.sel.b + 1), loop: true, frases,
      aoCompasso: () => {}, aoFim: () => { ouvindo = false; }, aoParar: () => {} });   // a restart stops the old run: keep the flag
  };
  const desenha = () => {
    const usa = h === "conv" || p === "conv";
    $("#cvb", s).innerHTML = `
      <div class="lbl">O que acontece</div>
      <div class="cvtipos">${TIPOS_CONV.map(([hh, pp, t, d]) => `<button data-hp="${hh} ${pp}" class="${hh === h && pp === p ? "on" : ""}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join("")}</div>
      <div class="row small" style="margin-top:6px;gap:12px"><span>Harmonia: <select id="hh">${["toca", "para", "conv"].map(x => `<option value="${x}" ${x === h ? "selected" : ""}>${NOME_HP[x]}</option>`).join("")}</select></span>
        <span>Percussão: <select id="pp">${["toca", "para", "conv"].map(x => `<option value="${x}" ${x === p ? "selected" : ""}>${NOME_HP[x]}</option>`).join("")}</select></span></div>
      <div class="lbl">Ritmo da convenção ${usa ? "" : "<span style='text-transform:none;font-weight:500'>(só vale para quem faz a convenção)</span>"}</div>
      <div class="grade-ritmo ${usa ? "" : "apagada"}" style="--n:${n}">${Array.from({ length: nb }, (_, b) => `<div class="gr-bar"><span class="gr-n">c. ${S.sel.a + b + 1}</span>${
        [...r.slice(b * n, (b + 1) * n)].map((c, k) => `<button data-k="${b * n + k}" class="${c === "X" ? "ac" : c === "x" ? "hit" : ""} ${k % 4 === 0 ? "tempo" : ""}">${c === "X" ? "PA!" : c === "x" ? "pa" : ""}</button>`).join("")}</div>`).join("")}</div>
      <div class="tiny muted" style="margin-top:4px">Toque: vazio → <b>pa</b> (ataque) → <b>PA!</b> (forte) → vazio. Cada quadrado = uma semicolcheia; os mais escuros caem no tempo.</div>
      <div class="lbl">Ritmos prontos (em cada compasso)</div>
      <div class="daqui">${RITMOS.map(([t, pr]) => `<button data-rt="${pr}">${esc(t)}</button>`).join("")}</div>
      <div class="lbl">Na repetição</div>
      ${naRepeticao ? `<div class="seg">${[[0, "As duas vezes"], [1, "Só na 1ª vez"], [2, "Só na 2ª vez"]].map(([v, t]) => `<button data-vez="${v}" class="${vez === v ? "on" : ""}">${t}</button>`).join("")}</div>`
        : `<div class="tiny muted">Estes compassos não estão dentro de uma repetição (𝄆 𝄇): a convenção toca toda vez que passar por eles.</div>`}
      <div class="lbl">🎙 Frase gravada (cavaco, violão, voz…)</div>
      ${fr ? `<div class="box small" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <b>♫ ${esc(info && !info.perdida ? info.instrumento : "…")}</b>
          <span class="muted grow">${info && info.perdida ? "a gravação não está neste navegador (importe o .json de quem gravou)" : info ? `${esc(info.autor || "")} · gravada a ${info.bpm} BPM${info.st ? `, tom ${info.st > 0 ? "+" : ""}${info.st}` : ""} · segue o andamento e o tom` : ""}</span>
          <button class="btn sm quiet" id="regrava">🎙 Regravar</button><button class="btn sm line" id="tirafr" style="color:var(--red)">Tirar</button></div>`
        : `<div class="row"><button class="btn sm navy" id="gravafr">🎙 Gravar uma frase</button><span class="tiny muted">Toca a música com contagem e você grava junto. Depois ela acompanha o andamento e o tom.</span></div>`}
      <div class="lbl">Nome (aparece no compasso)</div>
      <input id="nome" list="nomes-conv" value="${esc(nome)}" placeholder="ex.: breque, PAPAPA, 3 ataques" style="width:100%">
      <datalist id="nomes-conv">${NOMES_CONV.map(x => `<option value="${esc(x)}">`).join("")}</datalist>
      <div class="row wrap" style="margin-top:14px">
        <button class="btn quiet" id="ouve">${ouvindo ? "■ Parar" : "▶ Ouvir"}</button>
        <button class="btn quiet" id="grava">${gravando ? "…tocando" : "👆 Tocar o ritmo"}</button>
        ${existente ? `<button class="btn line" id="tira" style="color:var(--red)">Tirar convenção</button>` : ""}
        <span class="grow"></span><button class="btn" id="ok">Salvar</button></div>
      <div id="gv" class="small muted" style="margin-top:6px"></div>`;
    $$("[data-hp]", s).forEach(b => b.onclick = () => { [h, p] = b.dataset.hp.split(" "); desenha(); if (ouvindo) ouve(); });
    $("#hh", s).onchange = e => { h = e.target.value; desenha(); if (ouvindo) ouve(); };
    $("#pp", s).onchange = e => { p = e.target.value; desenha(); if (ouvindo) ouve(); };
    $$("[data-k]", s).forEach(b => b.onclick = () => {
      const k = +b.dataset.k, a = [...r]; a[k] = a[k] === "." ? "x" : a[k] === "x" ? "X" : "."; r = a.join("");
      desenha(); if (ouvindo) ouve();
    });
    $$("[data-rt]", s).forEach(b => b.onclick = () => { const um = b.dataset.rt.repeat(bpb / 2); r = um.repeat(nb); desenha(); if (ouvindo) ouve(); });
    $("#nome", s).oninput = e => { nome = e.target.value.trim(); };
    $$("[data-vez]", s).forEach(b => b.onclick = () => { vez = +b.dataset.vez; desenha(); if (ouvindo) ouve(); });
    const salvaConv = desc => muda(desc, so => { MOD.poeConvencao(so, sel, cv()); }, { selDepois: S.sel });
    const grava = () => { fecha(); fechaSheet(); salvaConv(`⚡ ${nome || "Convenção"} em ${faixa}`); gravaFrase(sel, cv(), faixa); };
    const gf = $("#gravafr", s); if (gf) gf.onclick = grava;
    const rg = $("#regrava", s); if (rg) rg.onclick = grava;
    const tf = $("#tirafr", s); if (tf) tf.onclick = () => { fr = null; desenha(); toast("Frase tirada da convenção (ao salvar). A gravação continua neste navegador."); };
    $("#ouve", s).onclick = () => { if (ouvindo) { SOM.para(); ouvindo = false; desenha(); } else { ouve(); desenha(); } };
    $("#grava", s).onclick = () => tocaORitmo();
    const ti = $("#tira", s); if (ti) ti.onclick = () => { fecha(); fechaSheet(); muda(`Tirou a convenção de ${faixa}`, so => { MOD.poeConvencao(so, sel, null); }, { selDepois: S.sel }); };
    $("#ok", s).onclick = () => {
      fecha(); fechaSheet();
      const t = TIPOS_CONV.find(([hh, pp]) => hh === h && pp === p);
      muda(`⚡ ${nome || "Convenção"} em ${faixa}${t ? ` (${t[2].toLowerCase()})` : ""}`, so => { MOD.poeConvencao(so, sel, cv()); }, { selDepois: S.sel });
    };
  };
  // tap the rhythm: a bar of count-in, then the selection's length; each tap → the nearest sixteenth
  async function tocaORitmo() {
    if (ouvindo) { SOM.para(); ouvindo = false; }
    const toques = [];
    const m = await SOM.metronomo(S.bpm, bpb);
    const ini = m.inicio + bpb * m.sb, fim = ini + nb * bpb * m.sb;
    $("#gv", s).innerHTML = `<b>Um compasso de contagem</b>, depois toque o ritmo (no botão grande ou na barra de espaço) durante ${nb} compasso(s).`;
    const bt = document.createElement("button"); bt.className = "toque"; bt.textContent = "PA!"; $("#gv", s).appendChild(bt);
    const marca = () => { const t = m.agora(); if (t >= ini - m.sb / 8 && t < fim) toques.push(t); bt.style.transform = "scale(.95)"; setTimeout(() => bt.style.transform = "", 80); };
    bt.onpointerdown = e => { e.preventDefault(); marca(); };
    const tecla = e => { if (e.code === "Space") { e.preventDefault(); marca(); } };
    document.addEventListener("keydown", tecla);
    gravando = setTimeout(() => {
      SOM.para(); document.removeEventListener("keydown", tecla); gravando = null;
      if (!toques.length) { toast("Nenhum toque."); return desenha(); }
      const a = Array(nb * n).fill(".");
      for (const t of toques) { const k = Math.round((t - ini) / (m.sb / 4)); if (k >= 0 && k < a.length) a[k] = a[k] === "x" ? "X" : "x"; }
      r = a.join(""); desenha(); toast(`${toques.length} toques no ritmo. Ouça com ▶ e ajuste tocando nos quadrados.`);
    }, (fim - m.agora()) * 1000 + 150);
    desenha();
  }
  desenha();
}

// ---------- recording a phrase over a convention ----------
// The song plays from one bar before (plus a bar of count-in) at the chosen speed; the microphone records in the same
// audio clock, and the take is cut from half a beat before the convention to just after it. Headphones help: without
// them the microphone also hears the backing.
function gravaFrase(sel, cvAtual, faixa) {
  const bpb = S.song.compasso, nb = sel.length, alvo = S.sel.a;
  let instrumento = LS.get("instrumento", "Cavaco"), vel = 1, fase = "pronto", rec = null, mic = null, medidor = 0;
  const s = sheet(`<h3>🎙 Frase · ${faixa}</h3><div id="gr"></div>`);
  const cancela = async () => { clearInterval(medidor); SOM.para(); if (mic) { try { await mic.para(); } catch {} mic = null; } };
  $(".fecha", s).onclick = () => { cancela(); fechaSheet(); };
  $(".sheet-fundo").onclick = () => { cancela(); fechaSheet(); };
  const bpmRec = () => Math.round(S.bpm * vel);
  const desenha = () => {
    $("#gr", s).innerHTML = fase === "pronto" ? `
      <div class="lbl">Instrumento</div>
      <div class="daqui">${INSTRUMENTOS.map(i => `<button data-in="${esc(i)}" style="${i === instrumento ? "background:var(--navy);color:#fff" : ""}">${esc(i)}</button>`).join("")}</div>
      <div class="lbl">Velocidade para gravar</div>
      <div class="seg">${[1, 0.9, 0.8, 0.7].map(v => `<button data-vel="${v}" class="${v === vel ? "on" : ""}">${Math.round(v * 100)}% · ${Math.round(S.bpm * v)}</button>`).join("")}</div>
      <div class="small" style="margin-top:12px;line-height:1.6">Toca 1 compasso de contagem + 1 compasso antes; grave ${nb} compasso(s) junto com a música
        ${cvAtual.vez ? `(na <b>${cvAtual.vez}ª vez</b> da repetição)` : ""}. <b>Use fone de ouvido</b> para o microfone não pegar o acompanhamento.
        Depois a frase segue o andamento e o tom que você escolher.</div>
      <div class="row" style="margin-top:14px"><span class="grow"></span><button class="btn" id="vai">● Gravar</button></div>`
    : fase === "gravando" ? `
      <div style="text-align:center;padding:14px 0"><div style="font:400 30px var(--head);color:var(--red)">● GRAVANDO</div>
        <div class="small muted" id="st">contagem…</div>
        <div style="height:10px;background:var(--card2);border-radius:5px;margin:14px 20px;overflow:hidden"><div id="nv" style="height:100%;width:0;background:var(--ok)"></div></div>
        <button class="btn quiet" id="cx">Cancelar</button></div>`
    : `
      <canvas id="onda" width="520" height="80" style="width:100%;height:80px;background:var(--card2);border-radius:10px"></canvas>
      <div class="small muted" style="margin-top:4px">${esc(rec.instrumento)} · ${(rec.pcm.length / rec.sr).toFixed(1)} s · gravada a ${rec.bpm} BPM</div>
      <div class="lbl">Sincronia (se a frase ficou adiantada ou atrasada)</div>
      <div class="row"><span class="tiny">mais cedo</span><input type="range" id="aj" min="-200" max="200" step="5" value="${Math.round(-(rec.aj || 0) * 1000)}" class="grow"><span class="tiny">mais tarde</span>
        <span class="small" id="ajv" style="width:52px;text-align:right">${Math.round(-(rec.aj || 0) * 1000)} ms</span></div>
      <div class="row wrap" style="margin-top:14px"><button class="btn quiet" id="ouve">▶ Ouvir com a música</button><button class="btn quiet" id="regrava">🎙 Regravar</button>
        <span class="grow"></span><button class="btn" id="usa">Usar esta frase</button></div>`;
    $$("[data-in]", s).forEach(b => b.onclick = () => { instrumento = b.dataset.in; LS.set("instrumento", instrumento); desenha(); });
    $$("[data-vel]", s).forEach(b => b.onclick = () => { vel = +b.dataset.vel; desenha(); });
    const vai = $("#vai", s); if (vai) vai.onclick = comeca;
    const cx = $("#cx", s); if (cx) cx.onclick = async () => { await cancela(); fase = "pronto"; desenha(); };
    if (fase === "feito") {
      onda();
      $("#aj", s).oninput = e => { rec.aj = -(+e.target.value) / 1000; $("#ajv", s).textContent = `${e.target.value} ms`; };
      $("#aj", s).onchange = () => { if (SOM.tocando()) ouveCom(); };
      $("#ouve", s).onclick = () => SOM.tocando() ? SOM.para() : ouveCom();
      $("#regrava", s).onclick = () => { SOM.para(); fase = "pronto"; rec = null; desenha(); };
      $("#usa", s).onclick = async () => {
        SOM.para(); await FRASES.salva(rec); FRASES.esquece(rec.id); fechaSheet();
        muda(`♫ Frase de ${rec.instrumento} (${eu() || "?"}) em ${faixa}`, so => { MOD.poeConvencao(so, sel, { ...cvAtual, fr: rec.id }); }, { selDepois: S.sel });
        toast("Frase salva neste navegador. ▶ toca junto com a convenção.");
      };
    }
  };
  function onda() {
    const c = $("#onda", s); if (!c) return; const g = c.getContext("2d"), w = c.width, hh = c.height, x = rec.pcm, passo = Math.max(1, Math.floor(x.length / w));
    g.clearRect(0, 0, w, hh); g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--navy") || "#293D80";
    for (let i = 0; i < w; i++) { let m = 0; for (let j = i * passo; j < (i + 1) * passo && j < x.length; j += 4) m = Math.max(m, Math.abs(x[j])); const a = Math.max(1, m / 32767 * hh * 0.95); g.fillRect(i, (hh - a) / 2, 1, a); }
    const xb = Math.round(rec.antes * rec.sr / passo); g.fillStyle = "#E83A32"; g.fillRect(xb, 0, 2, hh);    // the convention's first beat
  }
  async function ouveCom() {
    await FRASES.salva(rec); FRASES.esquece(rec.id);
    const tmp = MOD.clone(S.song); MOD.poeConvencao(tmp, sel, { ...cvAtual, fr: rec.id });
    const frases = await preparaFrases(tmp);
    SOM.toca({ song: tmp, bpm: S.bpm, st: S.st, bemol: MOD.usaBemol(MOD.tomTransposto(S.song.tom, S.st)), de: Math.max(0, alvo - 1), ate: Math.min(lista().length - 1, S.sel.b + 1), loop: true, frases, aoCompasso: () => {}, aoParar: () => {} });
  }
  async function comeca() {
    const { ctx } = await SOM.contexto();
    try { mic = await FRASES.abreMicrofone(ctx); } catch (e) { toast("Microfone: " + (e.message || "sem acesso")); return; }
    fase = "gravando"; desenha();
    let T1 = null, fim = null, parou = false;
    const bpm = bpmRec(), batida = 60 / bpm;
    SOM.P.contagem = true;
    SOM.toca({ song: S.song, bpm, st: S.st, bemol: MOD.usaBemol(MOD.tomTransposto(S.song.tom, S.st)), de: Math.max(0, alvo - 1), ate: null, loop: false, frases: {},
      aoInicioCompasso: (flat, t, passada) => { if (flat === alvo && T1 === null && (!cvAtual.vez || !passada || passada === cvAtual.vez)) { T1 = t; fim = T1 + nb * bpb * batida; } },
      aoCompasso: f => { const st = $("#st", s); if (st) st.textContent = f < alvo ? "prepare…" : f <= S.sel.b ? `gravando · c. ${f + 1}` : "terminando…"; },
      aoParar: () => {} });
    medidor = setInterval(async () => {
      const nv = $("#nv", s); if (nv && mic) nv.style.width = Math.min(100, mic.nivel() * 140) + "%";
      if (parou || fim === null || ctx.currentTime < fim + 0.35) return;
      parou = true; clearInterval(medidor); SOM.para();
      const { pcm, sr, t0 } = await mic.para(); mic = null;
      const L = FRASES.latencia(ctx), antes = batida / 2;
      const i0 = Math.round((T1 - antes + L - t0) * sr), i1 = Math.round((fim + 0.3 + L - t0) * sr);
      const corte = new Float32Array(Math.max(1, i1 - i0));
      for (let i = 0; i < corte.length; i++) { const j = i0 + i; corte[i] = j >= 0 && j < pcm.length ? pcm[j] : 0; }
      rec = { id: FRASES.novoId(), musica: S.id, instrumento, autor: eu() || "?", bpm, st: S.st, sr, antes, aj: 0, pcm: FRASES.paraInt16(corte), quando: Date.now() };
      fase = "feito"; desenha();
    }, 60);
  }
  desenha();
}

// ---------- row menu, lyrics ----------
function menuLinha(r) {
  const row = S.song.linhas[r];
  sheet(`<h3>Linha ${r + 1}</h3><div class="small muted">${row.bars.length} compassos${row.letra ? " · " + esc(row.letra.slice(0, 60)) : ""}</div>
    <div class="lbl">Encaixar esta linha em</div>
    <div class="keys k4">${[2, 4, 6, 8].map(n => `<button class="sm" data-enc="${n}">${n} compassos</button>`).join("")}</div>
    <div class="lbl">Durações desta linha</div>
    <div class="keys k3"><button class="sm" data-esc="0.5">÷2 metade</button><button class="sm" data-esc="2">×2 dobro</button><button class="sm" id="toque">👆 Toque nas trocas</button></div>
    <div class="lbl">Seção (aparece acima da linha)</div>
    <div class="row"><input id="secao" class="grow" value="${esc(row.secao || "")}" placeholder="ex.: Refrão, A, Intro"><button class="btn sm navy" id="oks">Salvar</button></div>
    <div class="lbl">Linha</div>
    <div class="keys k3"><button class="sm" id="seleciona">Selecionar tudo</button><button class="sm" id="dupl">Duplicar linha</button><button class="sm" id="nova">Linha nova depois</button>
      <button class="sm" id="letra">Editar letra</button><button class="sm" data-ir="-1" ${r ? "" : "disabled"}>↑ subir</button><button class="sm" data-ir="1" ${r < S.song.linhas.length - 1 ? "" : "disabled"}>↓ descer</button></div>
    <button class="btn line block" id="apaga" style="margin-top:12px;color:var(--red)">Apagar linha ${r + 1}</button>`, s => {
    $$("[data-enc]", s).forEach(b => b.onclick = () => { fechaSheet(); muda(`Linha ${r + 1} = ${b.dataset.enc} compassos`, so => { MOD.encaixa(so, +b.dataset.enc, [r]); }, { selDepois: null }); });
    $$("[data-esc]", s).forEach(b => b.onclick = () => { fechaSheet(); muda(`Linha ${r + 1}: durações ${b.dataset.esc === "2" ? "×2" : "÷2"}`, so => { MOD.escala(so, +b.dataset.esc, [r]); }, { selDepois: null }); });
    $("#toque", s).onclick = () => { fechaSheet(); toqueNasTrocas(r); };
    $("#oks", s).onclick = () => { const v = $("#secao", s).value.trim(); fechaSheet(); muda(v ? `Seção "${v}" na linha ${r + 1}` : `Tirou a seção da linha ${r + 1}`, so => { if (v) so.linhas[r].secao = v; else delete so.linhas[r].secao; }, { selDepois: S.sel }); };
    $("#seleciona", s).onclick = () => { fechaSheet(); const L = lista(), idx = L.map((x, k) => x.r === r ? k : -1).filter(k => k >= 0); if (idx.length) { S.sel = { a: idx[0], b: idx[idx.length - 1] }; S.ancora = idx[0]; } desenhaEditor(); };
    $("#dupl", s).onclick = () => { fechaSheet(); muda(`Duplicou a linha ${r + 1}`, so => { so.linhas.splice(r + 1, 0, MOD.clone(so.linhas[r])); }, { selDepois: null }); };
    $("#nova", s).onclick = () => { fechaSheet(); muda(`Linha nova depois da ${r + 1}`, so => { so.linhas.splice(r + 1, 0, { letra: "", bars: [{ a: ["%"] }, { a: ["%"] }, { a: ["%"] }, { a: ["%"] }] }); return [{ r: r + 1, i: 0 }, { r: r + 1, i: 3 }]; }); };
    $("#letra", s).onclick = () => { fechaSheet(); editaLetra(r); };
    $$("[data-ir]", s).forEach(b => b.onclick = () => { const d = +b.dataset.ir; fechaSheet(); muda(`Moveu a linha ${r + 1} ${d < 0 ? "para cima" : "para baixo"}`, so => { const [x] = so.linhas.splice(r, 1); so.linhas.splice(r + d, 0, x); }, { selDepois: null }); });
    $("#apaga", s).onclick = () => { fechaSheet(); muda(`Apagou a linha ${r + 1}`, so => { so.linhas.splice(r, 1); }, { selDepois: null }); toast("Linha apagada.", ["Desfazer", desfaz]); };
  });
}
function editaLetra(r) {
  const row = S.song.linhas[r];
  sheet(`<h3>Letra da linha ${r + 1}</h3><textarea id="lt" rows="3" style="width:100%">${esc(row.letra || "")}</textarea>
    <div class="row" style="margin-top:10px"><span class="grow"></span><button class="btn navy" id="ok">Salvar</button></div>`, s => {
    const t = $("#lt", s); setTimeout(() => t.focus(), 50);
    $("#ok", s).onclick = () => { const v = t.value.replace(/\s+/g, " ").trim(); fechaSheet(); if (v !== (row.letra || "")) muda(`Letra da linha ${r + 1}`, so => { so.letra = so.letra; so.linhas[r].letra = v; }, { selDepois: S.sel }); };
  });
}

// ---------- side panel: selection, problems, history ----------
function desenhaLado() {
  const box = $("#lado"); if (!box) return;
  const s = S.song, sel = selecao(), prob = MOD.problemas(s);
  const b0 = sel.length ? s.linhas[sel[0].r].bars[sel[0].i] : null;
  box.innerHTML = `
    <div class="h">${S.sel ? `Selecionado · c. ${S.sel.a + 1}${sel.length > 1 ? "–" + (S.sel.b + 1) : ""}` : "Como usar"}</div>
    <div class="box">${b0 ? `
      <div class="slots">${b0.a.map(c => `<button data-tk>${esc(nomeAcorde(c))}</button>`).join("")}</div>
      <div class="row" style="margin-top:8px"><button class="btn sm quiet grow" data-tk>♪ Trocar acorde</button><button class="btn sm quiet" id="ouvesel">▶ Ouvir</button></div>
      ${b0.n ? `<div class="small" style="margin-top:8px">✱ ${esc(b0.n)}</div>` : ""}`
      : `<div class="small" style="line-height:1.7">Toque num compasso para selecionar · <b>Até…</b> (ou Shift) pega vários ·
        toque de novo no selecionado para trocar o acorde · o número da linha abre o menu da linha (encaixar, seção, toque nas trocas) ·
        a letra embaixo de cada linha também se edita com um toque.</div>
        <div class="small muted" style="margin-top:8px"><span class="k">Ctrl Z</span> desfaz · <span class="k">Ctrl D</span> duplica · <span class="k">⌫</span> apaga ·
        <span class="k">Enter</span> acorde · <span class="k">Espaço</span> toca · <span class="k">← →</span> anda (Shift: estende)</div>`}</div>
    ${(() => { const cs = MOD.convencoes(s); return cs.length ? `<div class="h">⚡ Convenções</div>${cs.map(c => `<div class="hist" style="align-items:center">
      <span class="cvr mini ${c.cv.h} ${c.cv.p}">${[...c.r.slice(0, 32)].map(x => `<i class="${x === "X" ? "ac" : x === "x" ? "hit" : ""}"></i>`).join("")}</span>
      <div class="grow"><b>${esc(c.cv.nome || "convenção")}</b> · c. ${c.de + 1}${c.ate > c.de ? "–" + (c.ate + 1) : ""}<div class="tiny muted">harmonia ${NOME_HP[c.cv.h]} · percussão ${NOME_HP[c.cv.p]}${c.cv.vez ? ` · só na ${c.cv.vez}ª vez` : ""}${c.cv.fr ? " · ♫ frase gravada" : ""}</div></div>
      <button class="btn sm quiet" data-cvo="${c.de}-${c.ate}">▶</button><button class="btn sm quiet" data-cve="${c.de}-${c.ate}">✎</button></div>`).join("")}` : ""; })()}
    ${prob.length ? `<div class="h">O que parece errado</div>${prob.map(p => `<div class="probl">${esc(p.msg)}${p.conserto ? ` <button class="btn sm" data-fx="${p.conserto}" style="margin-left:6px">${p.conserto === "x2" ? "×2" : "Encaixar 4"}</button>` : ""}</div>`).join("")}` : ""}
    <div class="h">Mudanças nesta versão</div>
    ${S.hist.length ? [...S.hist].reverse().slice(0, 25).map(h => `<div class="hist"><span class="av" style="background:${corDe(h.autor)}">${esc(iniciais(h.autor))}</span>
      <div class="grow">${esc(h.desc)}<div class="tiny muted">${esc(h.autor)} · ${quando(h.quando)}</div></div></div>`).join("")
      : `<div class="small muted">Nenhuma ainda. ${S.porId[S.id].origem === "estimada" ? "Esta música é estimada: comece ouvindo (▶) e use ×2, ÷2 ou cada linha = 4." : ""}</div>`}
    <div class="h">Esta versão</div>
    <div class="box small">${salvo(S.id) ? "Rascunho <b>neste navegador</b>." : "Original, sem mudanças."} Quando estiver boa, exporte e mande para a direção musical, que aprova e põe no app.
      <div class="row" style="margin-top:10px"><button class="btn sm navy grow" id="exporta">Exportar / mandar</button></div></div>`;
  $$("[data-tk]", box).forEach(b => b.onclick = () => teclado());
  const ou = $("#ouvesel", box); if (ou) ou.onclick = () => { S.loop = true; toca(); };
  $$("[data-cvo]", box).forEach(b => b.onclick = () => { const [a, z] = b.dataset.cvo.split("-").map(Number); S.sel = { a: Math.max(0, a - 1), b: Math.min(lista().length - 1, z + 1) }; S.loop = true; desenhaEditor(); toca(); });
  $$("[data-cve]", box).forEach(b => b.onclick = () => { const [a, z] = b.dataset.cve.split("-").map(Number); S.sel = { a, b: z }; S.ancora = a; S.vista = "grade"; desenhaEditor(); editaConvencao(); });
  $$("[data-fx]", box).forEach(b => b.onclick = () => b.dataset.fx === "x2" ? $("#dobro").click() : $('[data-enc="4"]').click());
  $("#exporta", box).onclick = exporta;
}
function quando(t) { const d = (Date.now() - t) / 60000; return d < 1 ? "agora" : d < 60 ? `${Math.round(d)} min` : d < 1440 ? `${Math.round(d / 60)} h` : new Date(t).toLocaleDateString("pt-BR"); }

// ---------- export / import / restore ----------
function menuMais() {
  sheet(`<h3>${esc(S.song.titulo)}</h3>
    <div class="keys k3" style="margin-top:8px"><button class="sm" id="exp">Exportar / mandar</button><button class="sm" id="imp">Importar texto</button><button class="sm" id="impj">Importar arquivo (.json)</button>
      <button class="sm" id="nome">Trocar meu nome</button></div>
    <input type="file" id="arq" accept=".json,application/json" hidden>
    <div class="lbl">Voltar ao original</div>
    <button class="btn line block" id="restaura" style="color:var(--red)">Descartar minhas mudanças nesta música</button>
    <div class="small muted" style="margin-top:8px">O original vem de ${esc(S.porId[S.id].fonte)}.</div>`, s => {
    $("#exp", s).onclick = () => { fechaSheet(); exporta(); };
    $("#imp", s).onclick = () => { fechaSheet(); importa(); };
    // a file from "Baixar todas as editadas": its songs replace the ones here, its recorded phrases come along
    $("#impj", s).onclick = () => $("#arq", s).click();
    $("#arq", s).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      let d; try { d = JSON.parse(await f.text()); } catch { return toast("Arquivo inválido."); }
      const ms = (d.musicas || []).filter(x => x.id && x.song && S.porId[x.id]);
      if (!ms.length && !(d.frases || []).length) return toast("Nenhuma música deste editor no arquivo.");
      if (!confirm(`Importar ${ms.length} música(s)${d.autor ? ` de ${d.autor}` : ""}? As suas versões destas músicas neste navegador serão substituídas.`)) return;
      await FRASES.importa(d.frases);
      const ed = new Set(LS.get("editadas", []));
      for (const x of ms) { LS.set("m." + x.id, { song: x.song, hist: x.hist || [], quando: x.quando || Date.now() }); ed.add(x.id); }
      LS.set("editadas", [...ed]);
      fechaSheet(); S.id = null; rota(); toast(`${ms.length} música(s) e ${(d.frases || []).length} frase(s) importadas.`);
    };
    $("#nome", s).onclick = () => { fechaSheet(); escolheNome(desenhaEditor); };
    $("#restaura", s).onclick = () => {
      if (!confirm("Descartar as mudanças desta música neste navegador?")) return;
      fechaSheet(); LS.del("m." + S.id); LS.set("editadas", LS.get("editadas", []).filter(x => x !== S.id));
      S.song = MOD.clone(S.porId[S.id]); S.hist = []; S.undo = []; S.redo = []; S.sel = null; desenhaEditor(); toast("Voltou ao original.");
    };
  });
}
function exporta() {
  const txt = MOD.texto(S.song), log = S.hist.map(h => `// ${new Date(h.quando).toLocaleString("pt-BR")} · ${h.autor}: ${h.desc}`).join("\n");
  const completo = `${txt}\n\n// --- mudanças (${S.hist.length}) ---\n${log}`;
  sheet(`<h3>Exportar</h3><div class="small muted">O texto tem todos os compassos (mesmo formato das cifras do Douglas) e a lista de mudanças.
      Mande para a direção musical; dá para colar de volta em <b>⋯ → Importar texto</b>.</div>
    <textarea readonly style="width:100%;height:240px;margin-top:10px;font:12px/1.5 var(--mono)">${esc(completo)}</textarea>
    <div class="row wrap" style="margin-top:10px"><button class="btn navy" id="copia">Copiar</button><button class="btn quiet" id="baixa">Baixar .txt</button>
      ${navigator.share ? `<button class="btn" id="compartilha">Compartilhar</button>` : ""}<button class="btn quiet" id="tudo">Baixar todas as editadas (.json)</button></div>`, s => {
    $("#copia", s).onclick = async () => { try { await navigator.clipboard.writeText(completo); toast("Copiado."); } catch { $("textarea", s).select(); toast("Selecionado: copie com Ctrl+C."); } };
    $("#baixa", s).onclick = () => baixa(`${S.song.titulo}.txt`, completo, "text/plain");
    const c = $("#compartilha", s); if (c) c.onclick = () => navigator.share({ title: S.song.titulo, text: completo }).catch(() => {});
    $("#tudo", s).onclick = async () => {                 // every edited song + the recorded phrases they use (audio inside)
      const ed = LS.get("editadas", []), out = ed.map(id => ({ id, ...(salvo(id) || {}) })).filter(x => x.song);
      const ids = [...new Set(out.flatMap(x => MOD.lista(x.song).map(y => y.b.cv && y.b.cv.fr).filter(Boolean)))];
      const frases = await FRASES.exporta(ids);
      baixa(`sambagasse-editadas-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ autor: eu(), musicas: out, frases }), "application/json");
      if (frases.length) toast(`${out.length} música(s) e ${frases.length} frase(s) gravada(s) no arquivo.`);
    };
  });
}
function baixa(nome, conteudo, tipo) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo })); a.download = nome.replace(/[\\/:*?"<>|]/g, "_");
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function importa() {
  sheet(`<h3>Importar texto</h3><div class="small muted">Cole o texto exportado (ou escrito no formato das cifras do Douglas). Substitui esta música.</div>
    <textarea id="tx" style="width:100%;height:240px;margin-top:10px;font:12px/1.5 var(--mono)"></textarea><div class="erros" id="er"></div>
    <div class="row" style="margin-top:10px"><span class="grow"></span><button class="btn navy" id="ok">Importar</button></div>`, s => {
    $("#ok", s).onclick = () => {
      const { song, erros } = MOD.deTexto($("#tx", s).value, S.song);
      const graves = erros.filter(e => !/não parece um acorde/.test(e.msg));
      if (graves.length) { $("#er", s).innerHTML = graves.map(e => `<div>linha ${e.linha}: ${esc(e.msg)}</div>`).join(""); return; }
      fechaSheet(); muda("Importou um texto", so => { Object.assign(so, song); }, { selDepois: null });
    };
  });
}

// ---------- text view ----------
function desenhaTexto() {
  const txt = MOD.texto(S.song);
  $("#palco").innerHTML = `<div class="row" style="margin:6px 0 8px"><span class="small muted grow">Formato das cifras do Douglas: <b>|</b> separa compassos · <b>%</b> repete · <b>:A</b> / <b>A:</b> repetição ·
      <b>[1] [2]</b> casas · <b>S</b> segno · <b>^</b> fermata · <b>"…"</b> letra da linha · <b>~</b> seção · <b>{…}</b> nota · dois acordes = um tempo cada</span>
      <span id="estado" class="small"></span><button class="btn sm navy" id="aplica" disabled>Aplicar</button></div>
    <textarea class="texto-ed" id="tx" spellcheck="false">${esc(txt)}</textarea><div class="erros" id="er"></div>`;
  const tx = $("#tx"), est = $("#estado"), ap = $("#aplica");
  let ultimo = null;
  const valida = () => {
    const r = MOD.deTexto(tx.value, S.song); ultimo = r;
    const graves = r.erros.filter(e => !/não parece um acorde/.test(e.msg)), avisos = r.erros.filter(e => /não parece um acorde/.test(e.msg));
    $("#er").innerHTML = r.erros.map(e => `<div style="${/não parece/.test(e.msg) ? "color:var(--warn-ink)" : ""}">linha ${e.linha}: ${esc(e.msg)}</div>`).join("");
    est.innerHTML = graves.length ? `<span style="color:var(--red)">${graves.length} erro(s)</span>` : `<span style="color:var(--ok);font-weight:700">✓ ${MOD.contaCompassos(r.song)} compassos${avisos.length ? ` · ${avisos.length} aviso(s)` : ""}</span>`;
    ap.disabled = !!graves.length || tx.value === txt;
  };
  tx.oninput = () => { clearTimeout(valida.t); valida.t = setTimeout(valida, 250); };
  ap.onclick = () => { valida(); if (ap.disabled) return; muda("Editou em texto", so => { const { song } = ultimo; so.linhas = song.linhas; so.compasso = song.compasso; so.notas = song.notas; if (song.bpm) so.bpm = song.bpm; if (song.tom) so.tom = song.tom; }, { selDepois: null }); toast("Aplicado."); };
  valida();
}

// ---------- lyrics view ----------
function desenhaLetra() {
  const l = S.song.letra && S.song.letra.length ? S.song.letra : null;
  $("#palco").innerHTML = l ? `<div class="letra-toda">${esc(l.join("\n"))}</div><div class="small muted" style="margin-top:8px">Letra da cifra ${esc(S.porId[S.id].cifra || "")}. Para pôr uma linha da letra embaixo dos compassos, toque na letra da linha na Grade.</div>`
    : `<div class="box">Esta música não tem letra (não achamos a cifra com letra). As deixas do Douglas aparecem embaixo de cada linha na Grade.</div>`;
}

// ---------- timeline view: drag the right edge of a chord ----------
function desenhaTempo() {
  const s = S.song, pxb = Math.max(14, LS.get("pxb", 44)), ant = MOD.ultimos(s);
  const h = [`<div class="row" style="margin:6px 0 10px"><span class="small muted grow">Arraste a borda direita de um acorde para ele durar mais ou menos (de tempo em tempo; com Alt, meio tempo; o seguinte encolhe). Amarelo = menos de 1 tempo.</span>
    <button class="btn sm quiet" id="zm">−</button><button class="btn sm quiet" id="zp">+</button></div><div class="tl">`];
  s.linhas.forEach((row, r) => {
    if (!row.bars.length) return;
    const evs = MOD.eventosDaLinha(row, s.compasso, ant[r]);
    let x = 0;
    const blocos = evs.map((e, k) => { const w = e.d * pxb, html = `<div class="blk ${e.d < 1 ? "curto" : ""} ${e.cont ? "cont" : ""}" data-r="${r}" data-k="${k}" style="left:${x}px;width:${w - 2}px">${esc(nomeAcorde(e.c))}<small>${fmtTempos(e.d)}</small>${e.cont ? "" : `<span class="alca"></span>`}</div>`; x += w; return html; }).join("");
    const linhas = row.bars.map((_, i) => `<span class="compasso" style="left:${i * s.compasso * pxb}px">${i + 1}</span>`).join("");
    h.push(`<div class="tl-linha"><div class="tl-lab">${row.secao ? `<b>${esc(row.secao)}</b> · ` : ""}${r + 1}. ${esc(row.letra || "")}</div>
      <div class="tl-trilho" style="--pxb:${pxb}px;width:${row.bars.length * s.compasso * pxb + 40}px">${linhas}${blocos}</div></div>`);
  });
  h.push("</div>");
  $("#palco").innerHTML = h.join("");
  $("#zm").onclick = () => { LS.set("pxb", Math.max(14, pxb - 6)); desenhaTempo(); };
  $("#zp").onclick = () => { LS.set("pxb", Math.min(80, pxb + 6)); desenhaTempo(); };
  $$(".alca").forEach(al => {
    al.onpointerdown = e => {
      e.preventDefault(); e.stopPropagation(); al.setPointerCapture(e.pointerId);
      const blk = al.parentElement, r = +blk.dataset.r, k = +blk.dataset.k;
      const evs = MOD.eventosDaLinha(s.linhas[r], s.compasso, ant[r]), x0 = e.clientX, w0 = evs[k].d, prox = evs[k + 1];
      const passo = e.altKey ? 0.5 : 1, dica = document.createElement("div"); dica.className = "dica-tl"; document.body.appendChild(dica);
      blk.classList.add("arrasta");
      let delta = 0;
      const move = ev => {
        delta = Math.round((ev.clientX - x0) / pxb / passo) * passo;
        delta = Math.max(passo - w0, delta);
        if (prox && !prox.cont) delta = Math.min(delta, prox.d - passo);
        blk.style.width = `${(w0 + delta) * pxb - 2}px`;
        dica.style.left = ev.clientX + 12 + "px"; dica.style.top = ev.clientY - 40 + "px";
        dica.textContent = `${nomeAcorde(evs[k].c)}: ${fmtTempos(w0 + delta)} (${delta >= 0 ? "+" : ""}${fmtTempos(delta)})${prox ? ` · ${nomeAcorde(prox.c)} ${fmtTempos(prox.d - delta)}` : ""}`;
      };
      const fim = () => {
        al.onpointermove = null; al.onpointerup = null; dica.remove();
        if (!delta) { blk.classList.remove("arrasta"); return; }
        const ds = evs.map(x => x.d); ds[k] = w0 + delta; if (prox) ds[k + 1] = prox.d - delta;
        muda(`Linha ${r + 1}: ${evs[k].c} ${delta > 0 ? "mais" : "menos"} ${fmtTempos(Math.abs(delta))}`, so => { MOD.duracoes(so, r, ds); }, { selDepois: null });
      };
      al.onpointermove = move; al.onpointerup = fim; al.onpointercancel = fim;
    };
  });
}
const fmtTempos = d => { const v = Math.round(d * 100) / 100; return `${String(v).replace(".", ",")} ${Math.abs(v) === 1 ? "tempo" : "tempos"}`; };

// ---------- tap the changes ----------
function toqueNasTrocas(r) {
  const s = S.song, ant = MOD.ultimos(s), evs = MOD.eventosDaLinha(s.linhas[r], s.compasso, ant[r]).filter(e => !e.cont);
  if (!evs.length) return toast("Esta linha não tem acordes novos.");
  let toques = [], met = null;
  const sh = sheet(`<h3>Toque nas trocas · linha ${r + 1}</h3>
    <div class="small muted">${esc(s.linhas[r].letra || "")}</div>
    <div class="small" style="margin-top:8px">Começa o metrônomo (${S.bpm} BPM, ${s.compasso}/4). Cante ou toque a linha e <b>toque no botão a cada acorde novo</b>
      (o primeiro também) e mais uma vez no fim da linha. O app encaixa cada toque no tempo mais próximo.</div>
    <div class="toques" id="tq" style="margin-top:10px">${evs.map((e, k) => `<span data-k="${k}">${esc(nomeAcorde(e.c))}</span>`).join("")}<span data-k="${evs.length}">fim</span></div>
    <button class="toque" id="bt">COMEÇAR</button>
    <div id="res" class="small" style="text-align:center"></div>
    <div class="row" style="margin-top:10px"><button class="btn quiet grow" id="cx">Cancelar</button><button class="btn grow" id="usa" disabled>Usar estas durações</button></div>`);
  const bt = $("#bt", sh);
  const fim = () => { SOM.para(); document.removeEventListener("keydown", tecla); };
  const tecla = e => { if (e.code === "Space") { e.preventDefault(); bt.click(); } };
  document.addEventListener("keydown", tecla);
  const resultado = () => {
    const sb = met.sb, tempos = [];
    for (let k = 0; k < toques.length - 1; k++) tempos.push(Math.max(0.5, Math.round((toques[k + 1] - toques[k]) / sb * 2) / 2));
    return tempos;
  };
  bt.onclick = async () => {
    if (!met) { met = await SOM.metronomo(S.bpm, s.compasso); bt.textContent = "TOQUE"; toast("Um compasso de contagem, depois toque no primeiro acorde."); return; }
    if (toques.length > evs.length) return;
    toques.push(SOM.agora());
    $$("#tq span", sh).forEach(x => x.classList.toggle("feito", +x.dataset.k < toques.length));
    if (toques.length === evs.length + 1) {
      SOM.para(); bt.textContent = "✓"; const t = resultado();
      $("#res", sh).innerHTML = evs.map((e, k) => `<b>${esc(nomeAcorde(e.c))}</b> ${fmtTempos(t[k])}`).join(" · ");
      $("#usa", sh).disabled = false;
    }
  };
  $("#cx", sh).onclick = () => { fim(); fechaSheet(); };
  $(".fecha", sh).onclick = () => { fim(); fechaSheet(); };
  $("#usa", sh).onclick = () => {
    const t = resultado(); fim(); fechaSheet();
    const todos = MOD.eventosDaLinha(s.linhas[r], s.compasso, ant[r]); let k = 0;
    const ds = todos.map(e => e.cont ? e.d : t[k++]);
    muda(`Linha ${r + 1}: durações pelo toque nas trocas`, so => { MOD.duracoes(so, r, ds); }, { selDepois: null });
  };
}

// ---------- pen: write over the grid (all colours for everyone; kept in this browser) ----------
function ligaCaneta() {
  // each stroke is anchored to the bar where it starts: its points are kept relative to that bar, in units of the
  // bar's width, so the ink follows the bar on any screen (phone: 4 bars per row, tablet: 8). Kept in this browser.
  const svg = $("#tinta"); if (!svg) return;
  const grade = $("#grade"), chave = "tinta2." + S.id;
  const tracos = LS.get(chave, []);
  const caixaBar = k => { const el = $(`.bar[data-f="${k}"]`, grade); if (!el) return null; const g = grade.getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left - g.left, y: r.top - g.top, w: r.width, h: r.height }; };
  const caminho = t => { const b = caixaBar(t.k); if (!b) return null; return "M" + t.p.map(([u, v]) => `${(b.x + u * b.w).toFixed(1)} ${(b.y + v * b.w).toFixed(1)}`).join(" L"); };
  const desenha = () => {
    svg.setAttribute("viewBox", `0 0 ${grade.clientWidth} ${grade.clientHeight}`);
    svg.innerHTML = tracos.map((t, i) => { const d = caminho(t); return d ? `<path data-i="${i}" d="${d}" stroke="${t.c}" stroke-width="${t.m ? 16 : 2.6}" ${t.m ? 'opacity=".35" stroke-linecap="butt"' : ""}/>` : ""; }).join("");
  };
  const barPerto = (x, y) => {                     // the bar under the pen, else the nearest one
    let best = null, d = 1e9;
    $$(".bar[data-f]", grade).forEach(el => { const b = caixaBar(+el.dataset.f); const cx = Math.max(b.x, Math.min(x, b.x + b.w)), cy = Math.max(b.y, Math.min(y, b.y + b.h)); const dd = Math.hypot(x - cx, y - cy); if (dd < d) { d = dd; best = +el.dataset.f; } });
    return best;
  };
  desenha();
  clearTimeout(ligaCaneta.t); ligaCaneta.t = setTimeout(desenha, 300);         // after fonts settle
  let caixa = $(".canetas"); if (caixa) caixa.remove();
  if (!S.caneta) return;
  caixa = document.createElement("div"); caixa.className = "canetas";
  caixa.innerHTML = CORES_CANETA.map(c => `<button style="--c:${c}" data-cor="${c}" class="${S.corCaneta === c && !S.apagaTinta ? "on" : ""}" title="Caneta"></button>`).join("")
    + `<button class="ic ${S.marcaTexto ? "on" : ""}" id="mt" title="Marca-texto">▬</button><button class="ic ${S.apagaTinta ? "on" : ""}" id="borr" title="Apagar um traço">⌫</button><button class="ic" id="limpa" title="Apagar tudo">🗑</button><button class="ic" id="sai" title="Sair da caneta">✕</button>`;
  document.body.appendChild(caixa);
  $$("[data-cor]", caixa).forEach(b => b.onclick = () => { S.corCaneta = b.dataset.cor; S.apagaTinta = false; ligaCaneta(); });
  $("#mt", caixa).onclick = () => { S.marcaTexto = !S.marcaTexto; S.apagaTinta = false; ligaCaneta(); };
  $("#borr", caixa).onclick = () => { S.apagaTinta = !S.apagaTinta; ligaCaneta(); };
  $("#limpa", caixa).onclick = () => { if (confirm("Apagar toda a tinta desta música (neste navegador)?")) { LS.set(chave, []); ligaCaneta(); } };
  $("#sai", caixa).onclick = () => { S.caneta = false; caixa.remove(); desenhaEditor(); };
  let atual = null;
  const pos = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * grade.clientWidth / r.width, (e.clientY - r.top) * grade.clientHeight / r.height]; };
  svg.onpointerdown = e => {
    if (S.apagaTinta) { const p = e.target.closest("path"); if (p) { tracos.splice(+p.dataset.i, 1); LS.set(chave, tracos); desenha(); } return; }
    svg.setPointerCapture(e.pointerId);
    const [x, y] = pos(e), k = barPerto(x, y); if (k == null) return;
    atual = { k, c: S.corCaneta, m: !!S.marcaTexto, pts: [[x, y]] };
  };
  svg.onpointermove = e => {
    if (!atual) return; const [x, y] = pos(e); atual.pts.push([x, y]);
    let p = $("path.atual", svg); if (!p) { p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.classList.add("atual"); svg.appendChild(p); }
    p.setAttribute("d", "M" + atual.pts.map(q => q.map(v => v.toFixed(1)).join(" ")).join(" L")); p.setAttribute("stroke", atual.c);
    p.setAttribute("stroke-width", atual.m ? 16 : 2.6); if (atual.m) p.setAttribute("opacity", ".35");
  };
  svg.onpointerup = () => {
    if (!atual) return;
    const b = caixaBar(atual.k);
    if (atual.pts.length > 1 && b) { tracos.push({ k: atual.k, c: atual.c, m: atual.m, p: atual.pts.map(([x, y]) => [+((x - b.x) / b.w).toFixed(3), +((y - b.y) / b.w).toFixed(3)]) }); LS.set(chave, tracos); }
    atual = null; desenha();
  };
}

// ---------- playing ----------
// the song's recorded phrases, stretched to the current speed and shifted to the current key
async function preparaFrases(song, bpm = S.bpm) {
  const ids = [...new Set(MOD.lista(song).map(x => x.b.cv && x.b.cv.fr).filter(Boolean))];
  if (!ids.length) return {};
  const { ctx } = await SOM.contexto(), out = {};
  for (const id of ids) { try { const f = await FRASES.prepara(ctx, id, bpm, S.st); if (f) out[id] = f; } catch (e) { console.warn("frase", id, e); } }
  return out;
}
async function toca() {
  const de = S.sel ? S.sel.a : (S.agora ?? 0);
  const p0 = $("#play"); if (p0) p0.textContent = "…";
  const frases = await preparaFrases(S.song);
  SOM.toca({ song: S.song, bpm: S.bpm, st: S.st, bemol: MOD.usaBemol(MOD.tomTransposto(S.song.tom, S.st)), de, ate: S.sel ? S.sel.b : null, loop: S.loop, frases,
    aoCompasso: f => { S.agora = f; marcaAgora(); }, aoFim: () => { S.agora = null; marcaAgora(); const p = $("#play"); if (p) p.textContent = "▶"; },
    aoParar: () => { const p = $("#play"); if (p) p.textContent = "▶"; } });
  const p = $("#play"); if (p) p.textContent = "❚❚";
}
function paraSom() { SOM.para(); const p = $("#play"); if (p) p.textContent = "▶"; }
function marcaAgora() {
  $$(".bar.now").forEach(e => e.classList.remove("now"));
  const c = $("#compN"); if (c) c.textContent = `${S.agora != null ? S.agora + 1 : 1} / ${lista().length}`;
  if (S.agora == null) return;
  const el = $(`.bar[data-f="${S.agora}"]`); if (!el) return;
  el.classList.add("now");
  const r = el.getBoundingClientRect(); if (r.top < 130 || r.bottom > innerHeight - 140) el.scrollIntoView({ block: "center", behavior: "smooth" });
}

// ---------- keyboard ----------
document.addEventListener("keydown", e => {
  if (!S.song || !location.hash.startsWith("#/m/") || !$("#sheet").hidden) return;
  if (e.target.closest && e.target.closest("input, textarea, select")) return;
  const mod = e.ctrlKey || e.metaKey, n = lista().length;
  if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? refaz() : desfaz(); return; }
  if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); refaz(); return; }
  if (e.code === "Space") { e.preventDefault(); SOM.tocando() ? paraSom() : toca(); return; }
  if (S.vista !== "grade") return;
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault(); const d = e.key === "ArrowRight" ? 1 : -1;
    if (!S.sel) { S.sel = { a: 0, b: 0 }; S.ancora = 0; }
    else if (e.shiftKey) { const fimAtual = S.ancora === S.sel.a ? S.sel.b : S.sel.a; estende(Math.max(0, Math.min(n - 1, fimAtual + d))); return; }
    else { const k = Math.max(0, Math.min(n - 1, (d > 0 ? S.sel.b : S.sel.a) + d)); S.sel = { a: k, b: k }; S.ancora = k; }
    atualizaSel(); const el = $(`.bar[data-f="${S.sel.a}"]`); el && el.scrollIntoView({ block: "nearest" }); return;
  }
  if (!S.sel) return;
  if (e.key === "Enter") { e.preventDefault(); teclado(); }
  else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); acao("apaga"); }
  else if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); acao("dup"); }
  else if (e.key === "Escape") acao("fecha");
});

// ---------- routes ----------
function rota() {
  fechaSheet(); const c = $(".canetas"); if (c) c.remove();
  const h = location.hash;
  const m = h.match(/^#\/m\/([^?]+)(?:\?fix=(\w+))?/);
  if (m) abreEditor(decodeURIComponent(m[1]), m[2]);
  else { S.id = null; S.song = null; desenhaLista(); }
  scrollTo(0, 0);
}
addEventListener("hashchange", rota);
(async () => {
  aplicaTema();
  $("#app").innerHTML = `<div style="padding:40px;text-align:center" class="muted">Carregando as músicas…</div>`;
  try { await carregaDados(); } catch (e) { $("#app").innerHTML = `<div style="padding:40px" class="muted">Não deu para carregar dados/musicas.json (${esc(e.message)}).</div>`; return; }
  rota();
  if (!eu()) setTimeout(() => escolheNome(), 400);
})();
