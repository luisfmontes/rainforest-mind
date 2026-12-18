#!/usr/bin/env node
// Bateria da #796 (design 2026-12-18-colheita-destino).
// D1/D5: observacao colhida exige destino entre opcoes fechadas, e "coberta" nao e uma delas.
// D6: destino memoria exige a memoria do projeto da observacao, derivada do caminho.
// D7: o semear mostra o destino de cada observacao.
// Roda scripts/ideias.cjs e scripts/semear.cjs de verdade, numa caixa de areia apontada por RFM_ROOT.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const RAIZ = path.resolve(__dirname, '..');
const IDEIAS = path.join(RAIZ, 'scripts', 'ideias.cjs');
const SEMEAR = path.join(RAIZ, 'scripts', 'semear.cjs');

let ok = 0;
let falhas = 0;
function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log(`ok   ${nome}`); }
  else { falhas++; console.log(`FALHA ${nome}${detalhe ? ` — ${detalhe}` : ''}`); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'colheita-destino-'));
try {
  const dados = path.join(tmp, 'dados');
  const proj = path.join(tmp, 'meu-projeto');
  fs.mkdirSync(dados);
  fs.mkdirSync(proj);
  const env = { ...process.env, RFM_ROOT: dados, CLAUDE_PROJECT_DIR: proj };
  const jsonl = path.join(dados, 'ideias.jsonl');
  // Fixture da caixa de areia: o plantar exige o arquivo existindo. O acervo real so e
  // escrito pelo ideias.cjs (testa-indice-derivado, secao 7).
  fs.writeFileSync(jsonl, '');
  const hash = () => crypto.createHash('sha256').update(fs.readFileSync(jsonl)).digest('hex');
  const linha = (id) => JSON.parse(fs.readFileSync(jsonl, 'utf8').split('\n').find((l) => l.includes(`"id":"${id}"`)) || '{}');

  function ideias(args, entrada) {
    return spawnSync(process.execPath, [IDEIAS, ...args], { env, cwd: proj, input: JSON.stringify(entrada), encoding: 'utf8', windowsHide: true, timeout: 60000 });
  }
  function plantar(id, tipo) {
    const r = ideias(['plantar'], { id, titulo: `t ${id}`, descricao: 'd', contexto: 'c', projeto: 'meu-projeto', gancho: 'g', ao_colher: 'a', ...(tipo ? { tipo } : {}) });
    if (r.status !== 0) throw new Error(`plantar ${id} saiu ${r.status}: ${r.stderr}${r.stdout}`);
  }
  const base = { resultado: 'r', cue: 'c', evidencia: '2026-12-01, 2026-12-10', confianca: 'media' };
  function colher(id, extra) { return ideias(['colher', '--id', id], { ...base, ...extra }); }
  const saida = (r) => `${r.stdout}${r.stderr}`;

  // D1
  plantar('obs-sem-destino', 'observacao');
  const antes = hash();
  let r = colher('obs-sem-destino', {});
  checa('observacao sem destino recusa', r.status === 1 && saida(r).includes('exige destino') && hash() === antes, `exit ${r.status}: ${saida(r).slice(0, 200)}`);

  plantar('obs-coberta', 'observacao');
  r = colher('obs-coberta', { destino: 'coberta' });
  checa('destino coberta recusa', r.status === 1, `exit ${r.status}`);

  // D5
  plantar('obs-mecanismo', 'observacao');
  r = colher('obs-mecanismo', { destino: 'mecanismo' });
  checa('mecanismo sem onde recusa', r.status === 1 && saida(r).includes('exige onde'), `exit ${r.status}: ${saida(r).slice(0, 200)}`);

  plantar('obs-avulsa', 'observacao');
  r = colher('obs-avulsa', { destino: 'avulsa' });
  const avulsa = linha('obs-avulsa');
  checa('avulsa sem onde colhe', r.status === 0 && avulsa.status === 'colhida' && avulsa.destino === 'avulsa', `exit ${r.status}: ${JSON.stringify(avulsa)}`);

  // D6
  plantar('obs-mem-outro', 'observacao');
  r = colher('obs-mem-outro', { destino: 'memoria', onde: 'D:/perfil/.claude/projects/C--Projetos-outro/memory/a.md' });
  checa('memoria de outro projeto recusa', r.status === 1, `exit ${r.status}: ${saida(r).slice(0, 200)}`);

  plantar('obs-mem-mesmo', 'observacao');
  r = colher('obs-mem-mesmo', { destino: 'memoria', onde: 'D:\\perfil\\.claude\\projects\\C--Projetos-meu-projeto\\memory\\a.md' });
  checa('memoria do mesmo projeto colhe', r.status === 0, `exit ${r.status}: ${saida(r).slice(0, 200)}`);

  plantar('obs-mem-usuario', 'observacao');
  r = colher('obs-mem-usuario', { destino: 'memoria', onde: '~/.claude/CLAUDE.md' });
  checa('CLAUDE.md de usuario colhe', r.status === 0, `exit ${r.status}: ${saida(r).slice(0, 200)}`);

  plantar('obs-mem-repo', 'observacao');
  r = colher('obs-mem-repo', { destino: 'memoria', onde: 'D:/Projetos/outro/.claude/CLAUDE.md' });
  checa('CLAUDE.md de repo nao e o de usuario', r.status === 1, `exit ${r.status}`);

  // Ideia comum nao muda
  plantar('ideia-comum');
  r = ideias(['colher', '--id', 'ideia-comum'], { resultado: 'r' });
  checa('ideia comum sem destino colhe', r.status === 0, `exit ${r.status}: ${saida(r).slice(0, 200)}`);

  // D7: o semear mostra o destino. A observacao colhida antes da regra (sem destino) sai como antes.
  plantar('obs-pendente', 'observacao');
  r = colher('obs-pendente', { destino: 'pendente' });
  if (r.status !== 0) throw new Error(`colher obs-pendente saiu ${r.status}: ${saida(r)}`);
  fs.appendFileSync(jsonl, JSON.stringify({ id: 'obs-legado', titulo: 't', descricao: 'd', contexto: 'c', projeto: 'meu-projeto', gancho: 'g', tipo: 'observacao', status: 'colhida', plantada_em: '2026-10-01', colhida_em: '2026-10-05', resultado: 'r' }) + '\n');
  const s = spawnSync(process.execPath, [SEMEAR, '--projeto', 'meu-projeto'], { env, cwd: proj, encoding: 'utf8', windowsHide: true, timeout: 60000 });
  const texto = `${s.stdout}${s.stderr}`;
  checa('semear mostra o destino pendente', s.status === 0 && texto.includes('[colhida → pendente] obs-pendente'), `exit ${s.status}: ${texto.slice(0, 300)}`);
  checa('semear sem destino sai como antes', texto.includes('[colhida] obs-legado'), texto.slice(0, 300));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
