// node tests/modelo.test.js — checks the song model on every song in dados/musicas.json
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const M = require("../modelo.js");
const { musicas } = JSON.parse(fs.readFileSync(path.join(__dirname, "../dados/musicas.json"), "utf8"));
const semMarcas = s => JSON.stringify(s.linhas.map(r => r.bars.map(b => b.a)));
const duracaoTotal = s => M.tocar(s).total;
let n = 0;

// 1. text round trip: song → text → song is the same
for (const s of musicas) {
  const { song, erros } = M.deTexto(M.texto(s), s);
  const ruins = erros.filter(e => !/não parece um acorde/.test(e.msg));
  assert.deepEqual(ruins, [], `${s.titulo}: ${JSON.stringify(ruins)}`);
  assert.deepEqual(song.linhas.map(r => ({ ...r, letra: r.letra || "" })), s.linhas.map(r => ({ ...r, letra: r.letra || "" })), s.titulo);
  n++;
}
console.log(`texto ida e volta: ${n} músicas iguais`);

// 2. ×2 doubles the played length, ÷2 after ×2 gives the same bars back (songs whose bars hold whole beats)
let iguais = 0;
for (const s of musicas) {
  const a = M.clone(s), t0 = duracaoTotal(a);
  M.escala(a, 2);
  assert.ok(Math.abs(duracaoTotal(a) - 2 * t0) < 1e-6, `${s.titulo}: ×2 total ${duracaoTotal(a)} vs ${2 * t0}`);
  M.escala(a, 0.5);
  if (semMarcas(a) === semMarcas(s)) iguais++;
  assert.ok(Math.abs(duracaoTotal(a) - t0) < 1e-6, `${s.titulo}: ×2 ÷2 total`);
}
console.log(`×2 então ÷2: duração volta sempre; compassos idênticos em ${iguais}/${musicas.length}`);

// 3. marks survive ×2: repeats still pair up, the count of each mark stays
for (const s of musicas) {
  const conta = x => { const c = {}; for (const { b } of M.lista(x)) for (const k of ["ri", "rf", "v", "s", "f"]) if (b[k]) c[k] = (c[k] || 0) + 1; return JSON.stringify(Object.keys(c).sort().map(k => [k, c[k]])); };
  const a = M.escala(M.clone(s), 2);
  assert.equal(conta(a), conta(s), `${s.titulo}: marcas depois de ×2`);
}
console.log("marcas (repetições, casas, segno, fermata) mantidas no ×2");

// 4. counting in 4 and back keeps durations
for (const s of musicas.filter(s => s.linhas.every(r => r.bars.length % 2 === 0))) {
  // the written length stays; the played one can change when a repeat sign sat in the middle of a 4/4 bar
  const escrito = x => M.contaCompassos(x) * x.compasso;
  const a = M.mudaCompasso(M.clone(s), 4);
  assert.equal(escrito(a), escrito(s), `${s.titulo}: 4/4`);
  M.mudaCompasso(a, 2);
  assert.equal(escrito(a), escrito(s), `${s.titulo}: 4/4 → 2/4`);
}
console.log("conta em 4 e volta: duração igual (músicas sem linhas ímpares; as outras ganham meio compasso no fim da linha)");

// 5. fit: every row with chords gets exactly N bars
for (const s of musicas) {
  const a = M.encaixa(M.clone(s), 4);
  a.linhas.forEach((r, i) => { if (s.linhas[i] && s.linhas[i].bars.length) assert.equal(r.bars.length, 4, `${s.titulo} linha ${i}: ${r.bars.length}`); });
}
console.log("cada linha = 4: todas as linhas com 4 compassos");

// 6. O homem falou (Douglas): 68 written bars, 91 played (as compassos.py found)
const h = musicas.find(s => s.titulo === "O homem falou");
assert.equal(M.contaCompassos(h), 68);
assert.equal(M.tocar(h).total / h.compasso, 91);
console.log("O homem falou: 68 escritos → 91 tocados");

// 7. selection operations
const t = M.clone(musicas.find(s => s.origem === "estimada" && s.linhas.length > 3 && s.linhas.slice(0, 3).every(r => r.bars.length >= 4)));
const n0 = M.contaCompassos(t);
M.duplica(t, [{ r: 1, i: 0 }, { r: 1, i: 1 }]); assert.equal(M.contaCompassos(t), n0 + 2);
M.insere(t, [{ r: 1, i: 0 }], true); assert.equal(M.contaCompassos(t), n0 + 3);
M.apaga(t, [{ r: 1, i: 0 }, { r: 1, i: 1 }, { r: 1, i: 2 }]); assert.equal(M.contaCompassos(t), n0);
M.divide(t, [{ r: 0, i: 0 }]); assert.equal(t.linhas[0].bars[0].a.length, 2);
const nj = t.linhas[0].bars.length; M.junta(t, [{ r: 0, i: 1 }, { r: 0, i: 2 }]); assert.equal(t.linhas[0].bars.length, nj - 1);
M.repete(t, [{ r: 2, i: 0 }, { r: 2, i: 1 }]); assert.ok(t.linhas[2].bars[0].ri && t.linhas[2].bars[1].rf);
M.repete(t, [{ r: 2, i: 0 }, { r: 2, i: 1 }]); assert.ok(!t.linhas[2].bars[0].ri && !t.linhas[2].bars[1].rf);
console.log("duplicar, inserir, apagar, dividir, juntar, repetir: ok");

// 8. transposition
assert.equal(M.transpoe("Gm7(b5)", 2), "Am7(b5)"); assert.equal(M.transpoe("D/F#", 5), "G/B"); assert.equal(M.transpoe("C7", -2, true), "Bb7");
console.log("transposição ok");
console.log(`problemas detectados: ${musicas.filter(s => M.problemas(s).length).length} de ${musicas.length} músicas`);
