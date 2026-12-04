#!/usr/bin/env node
'use strict';
// @categoria: guia
// Bateria da tarefa 1 do plano memoria-ranking (#762, D1 e D2): a abertura só lê o FOCO.md e roda a
// busca FTS quando `focoLigado()` é verdadeiro, e só serve observações do próprio projeto. A vaga que
// sobra fica vazia; nenhuma linha de outro projeto entra.
//
// Caixa temporária com RFM_ROOT próprio (fs.mkdtempSync), banco montado pelo criarSchema REAL de
// scripts/memoria.cjs, hook rodado como processo com spawnSync (windowsHide: true). Nada toca ~/.rainforest.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { criarSchema } = require(path.join(__dirname, '..', 'scripts', 'memoria.cjs'));
const { slugDoCaminho } = require(path.join(__dirname, '..', 'scripts', 'lib', 'projeto-canonico.cjs'));

const HOOK = path.join(__dirname, 'memoria-session-start.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'testa-memoria-abertura-projeto-'));
const projeto = path.join(tmp, 'projeto-meu');
fs.mkdirSync(projeto);
const PROJ = slugDoCaminho(projeto);
const OUTRO = 'outro-projeto-zeta';
const TITULO_FOCO = '**Implementar buscar com teste de foco ativo**';

let ok = 0;
let falha = 0;
function caso(nome, cond, detalhe) {
  if (cond) { ok++; console.log('  ok    ' + nome); }
  else { falha++; console.log('  FALHA ' + nome + (detalhe !== undefined ? ' — ' + String(detalhe).slice(0, 400) : '')); }
}

let contador = 0;
function caixa() {
  const raiz = path.join(tmp, 'caixa-' + (++contador));
  fs.mkdirSync(raiz);
  const db = new DatabaseSync(path.join(raiz, 'rainforest.db'));
  criarSchema(db);
  return { raiz, db };
}
function inserir(db, projetoChave, conteudo, criadaEm, origem) {
  db.prepare('INSERT INTO observacoes (projeto, conteudo, criada_em, origem) VALUES (?, ?, ?, ?)')
    .run(projetoChave, conteudo, criadaEm, origem);
}
function escreverFoco(raiz) {
  fs.writeFileSync(path.join(raiz, 'FOCO.md'), '# FOCO\n\n## Ativo\n' + TITULO_FOCO + '\n\nDescrição.\n');
}
function escreverConfig(raiz, valores) {
  fs.writeFileSync(path.join(raiz, 'config.json'), JSON.stringify(valores));
}
// Roda o hook de SessionStart com o projeto da sessão no CLAUDE_PROJECT_DIR e devolve o additionalContext.
function abrir(raiz) {
  const env = { ...process.env, RFM_ROOT: raiz, CLAUDE_PROJECT_DIR: projeto };
  delete env.CLAUDE_PLUGIN_ROOT;
  const payload = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: 'sessao-teste-projeto', cwd: projeto });
  const r = spawnSync(process.execPath, [HOOK], { input: payload, env, encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (r.status !== 0) throw new Error('hook saiu com ' + r.status + ': ' + r.stderr);
  return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
}
function linhas(ctx) { return ctx.split('\n').filter((l) => /\[2026/.test(l)); }
const pad = (n) => String(n).padStart(2, '0');

// Observações usadas pelos casos A e C: 4 próprias antigas que casam o foco (fora das 14 mais recentes),
// 16 próprias recentes sem relação, e 20 de outro projeto, as mais novas de todas, que casam o foco.
function popularAmbiente(db) {
  for (let i = 1; i <= 4; i++) inserir(db, PROJ, `## Own antiga ${i} marca-foco-zz\n\nteste de foco ativo`, `2026-07-${pad(i)}T10:00:00Z`, `antiga-${i}`);
  for (let i = 1; i <= 16; i++) inserir(db, PROJ, `## Own recente ${i}\n\nsem relação`, `2026-08-${pad(i)}T10:00:00Z`, `recente-${i}`);
  for (let i = 1; i <= 20; i++) inserir(db, OUTRO, `## Alheia ${i} marca-alheia-zz\n\nteste de foco ativo`, `2026-09-${pad(i)}T10:00:00Z`, `alheia-${i}`);
}

function main() {
  console.log('== a abertura serve só o próprio projeto, e o foco desligado não decide a memória ==');

  // A: foco desligado, FOCO.md presente com título que casa as observações de outro projeto.
  const A = caixa();
  escreverFoco(A.raiz);
  popularAmbiente(A.db);
  A.db.close();
  const ctxA = abrir(A.raiz);
  const linhasA = linhas(ctxA);
  caso('A (foco desligado): nenhuma linha de outro projeto entra', !ctxA.includes(OUTRO) && !ctxA.includes('marca-alheia-zz'), linhasA.join(' | '));
  caso('A (foco desligado): a casada do FOCO.md não entra (o foco não decide)', !ctxA.includes('marca-foco-zz'), linhasA.join(' | '));
  caso('A (foco desligado): a abertura serve as 14 próprias mais recentes', linhasA.length === 14, linhasA.length);

  // B: foco desligado, sem FOCO.md, 3 observações próprias e 20 de outro projeto.
  const B = caixa();
  for (let i = 1; i <= 3; i++) inserir(B.db, PROJ, `## Própria ${i}\n\nsem relação`, `2026-08-${pad(i)}T10:00:00Z`, `propria-${i}`);
  for (let i = 1; i <= 20; i++) inserir(B.db, OUTRO, `## Alheia B ${i}\n\nsem relação`, `2026-09-${pad(i)}T10:00:00Z`, `alheia-b-${i}`);
  B.db.close();
  const ctxB = abrir(B.raiz);
  const linhasB = linhas(ctxB);
  caso('B (3 próprias contra 20 alheias): entram só as 3', linhasB.length === 3, linhasB.length);
  caso('B (3 próprias contra 20 alheias): nenhuma linha de outro projeto', !ctxB.includes(OUTRO), linhasB.join(' | '));

  // C: foco ligado. A busca FTS traz as casadas do próprio projeto, e não as de outro projeto.
  const C = caixa();
  escreverFoco(C.raiz);
  escreverConfig(C.raiz, { foco: true });
  popularAmbiente(C.db);
  C.db.close();
  const ctxC = abrir(C.raiz);
  const linhasC = linhas(ctxC);
  caso('C (foco ligado): as 4 casadas próprias entram pelo FTS', linhasC.filter((l) => l.includes('marca-foco-zz')).length === 4, linhasC.length);
  caso('C (foco ligado): a casada por FTS de outro projeto não entra', !ctxC.includes(OUTRO) && !ctxC.includes('marca-alheia-zz'), linhasC.join(' | '));

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n== resultado: ' + ok + ' ok, ' + falha + ' falha(s) ==');
  process.exit(falha ? 1 : 0);
}

main();
