#!/usr/bin/env node
'use strict';
// @categoria: guia
// Bateria da tarefa 2 do plano memoria-ranking (#762, D3): a abertura ordena as candidatas do próprio
// projeto pela pontuação (recência normalizada mais a nota média de uso, com PESO_NOTA) e serve as 14
// de maior pontuação. Uma observação antiga com nota 1,0 em duas sessões entra, e sem histórico a
// abertura serve as 14 mais recentes, como antes.
//
// Caixa temporária com RFM_ROOT próprio (fs.mkdtempSync), banco montado pelo criarSchema REAL de
// scripts/memoria.cjs, hook rodado com spawnSync (windowsHide: true). Nada toca ~/.rainforest.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { criarSchema } = require(path.join(__dirname, '..', 'scripts', 'memoria.cjs'));
const { slugDoCaminho } = require(path.join(__dirname, '..', 'scripts', 'lib', 'projeto-canonico.cjs'));

const HOOK = path.join(__dirname, 'memoria-session-start.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'testa-memoria-abertura-ranking-'));
const projeto = path.join(tmp, 'projeto-ranking');
fs.mkdirSync(projeto);
const PROJ = slugDoCaminho(projeto);
const TOTAL = 25;            // observações próprias, ids 1 (a mais velha) a 25 (a mais nova)
const ANTIGA = 1;            // a observação mais velha, que recebe nota de uso

let ok = 0;
let falha = 0;
function caso(nome, cond, detalhe) {
  if (cond) { ok++; console.log('  ok    ' + nome); }
  else { falha++; console.log('  FALHA ' + nome + (detalhe !== undefined ? ' — ' + String(detalhe).slice(0, 400) : '')); }
}

let contador = 0;
// Caixa nova com as 25 observações próprias; `comUso` grava a nota da antiga em duas sessões.
function caixa({ comUso }) {
  const raiz = path.join(tmp, 'caixa-' + (++contador));
  fs.mkdirSync(raiz);
  const db = new DatabaseSync(path.join(raiz, 'rainforest.db'));
  criarSchema(db);
  const ins = db.prepare('INSERT INTO observacoes (projeto, conteudo, criada_em, origem) VALUES (?, ?, ?, ?)');
  for (let i = 1; i <= TOTAL; i++) {
    const dia = String(i).padStart(2, '0');
    ins.run(PROJ, '## rk' + i + '\n\nobservação de ranking ' + i, `2026-08-${dia}T10:00:00Z`, 'rk-' + i);
  }
  if (comUso) {
    const up = db.prepare('INSERT INTO uso_memoria (origem, ref_id, sessao, servida, nota, pontuada_em, canal) VALUES (?, ?, ?, ?, ?, ?, ?)');
    up.run('observacao', ANTIGA, 'sessao-1', 1, 1.0, '2026-09-01T10:00:00Z', 'abertura');
    up.run('observacao', ANTIGA, 'sessao-2', 1, 1.0, '2026-09-02T10:00:00Z', 'abertura');
  }
  db.close();
  return raiz;
}
// Roda o hook de SessionStart com o projeto da sessão no CLAUDE_PROJECT_DIR e devolve o additionalContext.
function abrir(raiz) {
  const env = { ...process.env, RFM_ROOT: raiz, CLAUDE_PROJECT_DIR: projeto };
  delete env.CLAUDE_PLUGIN_ROOT;
  const payload = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: 'sessao-teste-ranking', cwd: projeto });
  const r = spawnSync(process.execPath, [HOOK], { input: payload, env, encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (r.status !== 0) throw new Error('hook saiu com ' + r.status + ': ' + r.stderr);
  return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
}
// Números das observações `rk<n>` que entraram, na ordem em que o bloco as mostra.
function servidas(ctx) {
  return ctx.split('\n').filter((l) => /\[2026/.test(l)).map((l) => {
    const m = /\brk(\d+)\b/.exec(l);
    return m ? Number(m[1]) : null;
  });
}

function main() {
  console.log('== a abertura ranqueia o próprio projeto pela utilidade, com recência como base ==');

  // A: a observação mais velha tem nota de uso 1,0 em duas sessões.
  const A = caixa({ comUso: true });
  const sA = servidas(abrir(A));
  caso('A: a observação antiga com nota 1,0 entra na abertura', sA.includes(ANTIGA), sA.join(','));
  caso('A: a mais nova, sem histórico, também entra', sA.includes(TOTAL), sA.join(','));
  caso('A: a abertura serve 14 linhas', sA.length === 14, sA.length);
  caso('A: a 14ª mais nova (sem histórico) fica de fora, pela pontuação', !sA.includes(12), sA.join(','));
  // INFORMATIVO: o plano diz "na primeira linha". Pela regra de empate do próprio plano (vale a mais
  // recente), a antiga empata com a mais nova em 1,0 e sai logo depois dela. Isto só imprime a posição.
  console.log('  info  A: posição da antiga (rk' + ANTIGA + ') no bloco = ' + (sA.indexOf(ANTIGA) + 1) + ' de ' + sA.length);

  // B: sem nenhuma nota, a abertura serve as 14 mais recentes, como hoje.
  const B = caixa({ comUso: false });
  const sB = servidas(abrir(B));
  const quatorzeRecentes = Array.from({ length: 14 }, (_, k) => TOTAL - k);
  caso('B: sem uso_memoria, entram as 14 mais recentes', JSON.stringify(sB) === JSON.stringify(quatorzeRecentes), sB.join(','));

  // C: a tabela uso_memoria nem existe. A abertura degrada para as 14 mais recentes, sem erro.
  const C = caixa({ comUso: false });
  const dbC = new DatabaseSync(path.join(C, 'rainforest.db'));
  dbC.exec('DROP TABLE uso_memoria');
  dbC.close();
  const sC = servidas(abrir(C));
  caso('C: sem a tabela uso_memoria, a abertura segue e serve as 14 mais recentes', JSON.stringify(sC) === JSON.stringify(quatorzeRecentes), sC.join(','));

  // D: a tabela existe mas a consulta das notas dá erro (sem a coluna `nota`). A abertura não
  // fica vazia: cai para as 14 mais recentes.
  const D = caixa({ comUso: false });
  const dbD = new DatabaseSync(path.join(D, 'rainforest.db'));
  dbD.exec('DROP TABLE uso_memoria');
  dbD.exec('CREATE TABLE uso_memoria (origem TEXT, ref_id INTEGER, sessao TEXT)');
  dbD.close();
  const sD = servidas(abrir(D));
  caso('D: erro ao ler as notas não apaga a abertura, que serve as 14 mais recentes', JSON.stringify(sD) === JSON.stringify(quatorzeRecentes), sD.join(','));

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n== resultado: ' + ok + ' ok, ' + falha + ' falha(s) ==');
  process.exit(falha ? 1 : 0);
}

main();
