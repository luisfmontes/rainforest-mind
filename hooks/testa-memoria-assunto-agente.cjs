#!/usr/bin/env node
'use strict';
console.log('ramo: updatedInput');
// Bateria hermetica de hooks/memoria-assunto-agente.cjs (PreToolUse, ferramenta Agent).
// Sandbox temporario com RFM_ROOT proprio; banco criado pelo criarSchema REAL; o hook roda como
// processo filho recebendo no stdin o JSON no formato da fixture real scripts/fixtures/memoria-assunto/
// agente-pai.jsonl (tool_input do Agent: description, subagent_type, prompt) + session_id/cwd/transcript_path.
// Limiar: 400 memorias de enchimento + alvos de termos raros repetidos, entao os alvos passam do
// LIMIAR_BM25 de verdade; nenhuma variavel de ambiente afrouxa o limiar.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { criarSchema } = require(path.join(__dirname, '..', 'scripts', 'memoria.cjs'));
const { slugDoCaminho } = require(path.join(__dirname, '..', 'scripts', 'lib', 'projeto-canonico.cjs'));

const HOOK = path.join(__dirname, 'memoria-assunto-agente.cjs');
const PORTARIA = path.join(__dirname, 'portaria.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'testa-memoria-assunto-agente-'));
const raiz = path.join(tmp, 'raiz');
const cwdSessao = path.join(tmp, 'projeto-teste');
// O projeto atual da sessão é o canônico do cwd (#435): sem .git, o slug da própria pasta.
const PROJ_ATUAL = slugDoCaminho(cwdSessao);
// Segundo projeto (enxertos-fork D7): o canal subagente so serve memoria do projeto da sessao.
const cwdOutro = path.join(tmp, 'outro-projeto');
const PROJ_OUTRO = slugDoCaminho(cwdOutro);
fs.mkdirSync(raiz);
fs.mkdirSync(cwdSessao);
fs.mkdirSync(cwdOutro);

// ---- corpus ----
const caminhoDb = path.join(raiz, 'rainforest.db');
const db = new DatabaseSync(caminhoDb);
criarSchema(db);
const ins = db.prepare('INSERT INTO observacoes (projeto, conteudo, criada_em, origem) VALUES (?, ?, ?, ?)');
// Uma transacao: fora dela cada INSERT e um fsync, e no runner Windows os 400 levam de 14 s a 140 s (#541).
db.exec('BEGIN');
for (let i = 0; i < 400; i++) {
  ins.run(PROJ_ATUAL, 'Registro generico ' + i + '\n\nrotina comum de trabalho numero ' + i + ' sem relevancia', '2026-10-01T10:00:00.000Z', 'f' + i);
}
db.exec('COMMIT');
let n = 0;
for (const nome of ['Alfa', 'Bravo', 'Charlie', 'Delta']) {
  ins.run(
    nome === 'Alfa' ? PROJ_ATUAL : PROJ_OUTRO,
    'Reconciliacao ' + nome + ' zarquon flibbertigibbet\n\n' + ('zarquon flibbertigibbet zarquon flibbertigibbet quasar ' + nome + ' ').repeat(3),
    '2026-10-0' + (2 + n++) + 'T10:00:00.000Z', 'alvo-' + nome);
}
db.close();

const transcrito = path.join(tmp, 'sem-abertura.jsonl');
fs.writeFileSync(transcrito, JSON.stringify({ type: 'user', message: { role: 'user', content: 'oi' } }) + '\n');

const PEDIDO = 'Instrucao: investigue a reconciliacao zarquon flibbertigibbet quasar e responda.\nFIM-DO-BRIEFING';

// ---- infraestrutura ----
function spawnar(alvo, stdin, raizAmbiente = raiz) {
  const env = { ...process.env, RFM_ROOT: raizAmbiente };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [alvo], { input: stdin, env, encoding: 'utf8', timeout: 20000 });
  return { codigo: r.status, saida: r.stdout, erro: r.stderr };
}
const rodar = (stdin, raizAmbiente) => spawnar(HOOK, stdin, raizAmbiente);
function entradaAgente(extra) {
  return Object.assign({
    description: 'Repetir ultima linha do briefing', subagent_type: 'general-purpose',
    model: 'haiku', run_in_background: false, prompt: PEDIDO,
  }, extra);
}
function payload(o, extraEntrada) {
  return JSON.stringify(Object.assign({
    session_id: 'sessao-padrao', transcript_path: transcrito, cwd: cwdSessao,
    hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: entradaAgente(extraEntrada),
  }, o));
}
function saidaJson(saida) { return JSON.parse(saida).hookSpecificOutput; }
// Corta antes da linha D3 (busca ativa, design 2026-12-04-memoria-assunto-acerto): ela nao e memoria, e a
// contagem de memorias do bloco nao pode inclui-la.
function blocoDe(prompt) {
  const b = prompt.slice(prompt.indexOf('\n\n## Memória do assunto') + 2);
  const fim = b.indexOf('\n\nMemória de outro assunto:');
  return fim < 0 ? b : b.slice(0, fim);
}

let ok = 0, falha = 0;
function caso(nome, fn) {
  let passou = false;
  try { passou = fn() === true; } catch (e) { passou = false; }
  if (passou) { ok++; console.log('ok ' + nome); } else { falha++; console.log('FALHA ' + nome); }
}
const vazioSaiu0 = (r) => r.codigo === 0 && r.saida === '';

// ---- casos ----
caso('updatedInput preserva description, subagent_type, model e qualquer campo extra', () => {
  const extra = { campo_futuro: { a: [1, 2] }, isolation: 'worktree' };
  const r = rodar(payload({ session_id: 'sessao-a' }, extra));
  const h = saidaJson(r.saida);
  const u = h.updatedInput;
  const o = entradaAgente(extra);
  return r.codigo === 0 && h.hookEventName === 'PreToolUse' &&
    u.description === o.description && u.subagent_type === o.subagent_type && u.model === o.model &&
    u.run_in_background === false && u.isolation === 'worktree' &&
    JSON.stringify(u.campo_futuro) === JSON.stringify(extra.campo_futuro) &&
    Object.keys(u).sort().join() === Object.keys(o).sort().join();
});
caso('prompt = original + \\n\\n + bloco "## Memória do assunto" (ate 2 linhas)', () => {
  const r = rodar(payload({ session_id: 'sessao-b' }));
  const p = saidaJson(r.saida).updatedInput.prompt;
  const i = p.indexOf('\n\n## Memória do assunto');
  const linhas = blocoDe(p).split('\n').slice(1);
  return i === PEDIDO.length && p.startsWith(PEDIDO + '\n\n## Memória do assunto') &&
    linhas.length >= 1 && linhas.length <= 2 && linhas.every((l) => l.startsWith('['));
});
// D11 do design 2026-11-07-leitores-cegos: briefing cego (leitor do plano, diagnostico do depurar)
// nao pode receber resumo de outra sessao, que carrega a hipotese que o passo quer esconder.
caso('linha "Contexto: cego" no briefing: nao injeta a memoria (o glossario fica em testa-glossario-agente)', () =>
  vazioSaiu0(rodar(payload({ session_id: 'sessao-m' }, { prompt: 'Contexto: cego\n' + PEDIDO }))));
caso('"Contexto: cego" no meio do briefing e com CRLF tambem cala', () =>
  vazioSaiu0(rodar(payload({ session_id: 'sessao-o' }, { prompt: PEDIDO.replace('\n', '\r\nContexto: cego\r\n') }))));
caso('caixa diferente ou recuo nao e a linha: injeta como sempre', () => [
  'contexto: cego\n' + PEDIDO, '  Contexto: cego\n' + PEDIDO,
].every((prompt, k) => {
  const r = rodar(payload({ session_id: 'sessao-p' + k }, { prompt }));
  return r.codigo === 0 && saidaJson(r.saida).updatedInput.prompt.includes('\n\n## Memória do assunto');
}));
caso('"Contexto: cego" no meio de uma frase nao e a linha: injeta como sempre', () => {
  const r = rodar(payload({ session_id: 'sessao-n' }, { prompt: 'Nota (Contexto: cego) solta.\n' + PEDIDO }));
  return r.codigo === 0 && saidaJson(r.saida).updatedInput.prompt.includes('\n\n## Memória do assunto');
});
caso('nao emite permissionDecision', () => {
  const r = rodar(payload({ session_id: 'sessao-c' }));
  const h = saidaJson(r.saida);
  return !('permissionDecision' in h) && !/permissionDecision/.test(r.saida) && Object.keys(h).sort().join() === 'hookEventName,updatedInput';
});
// D3: sem candidata o bloco de memoria nao sai, mas a linha de busca ativa sai sempre (fora do modo cego).
caso('sem candidata: nenhum bloco de memoria, so a linha de busca ativa (D3)', () => {
  const r = rodar(payload({ session_id: 'sessao-d' }, { prompt: 'qual a previsao do tempo amanha cedo' }));
  const p = saidaJson(r.saida).updatedInput.prompt;
  return r.codigo === 0 && !p.includes('## Memória do assunto') &&
    p.split('\n').some((l) => l.startsWith('Memória de outro assunto: node "'));
});
caso('segunda chamada na sessao recebe as mesmas memorias (subagente nao deduplica)', () => {
  const r1 = rodar(payload({ session_id: 'sessao-e' }));
  const r2 = rodar(payload({ session_id: 'sessao-e' }));
  const l1 = blocoDe(saidaJson(r1.saida).updatedInput.prompt).split('\n').slice(1);
  const l2 = blocoDe(saidaJson(r2.saida).updatedInput.prompt).split('\n').slice(1);
  // So o projeto da sessao (enxertos-fork D7): no corpus, o projeto atual tem uma memoria do assunto.
  return l1.length === 1 && l1.join('\n') === l2.join('\n');
});
caso('pedido e depois Agent do mesmo assunto: o subagente recebe as memorias do pedido e o arquivo da sessao nao muda', () => {
  const PROMPT_HOOK = path.join(__dirname, 'memoria-assunto-prompt.cjs');
  const rp = spawnar(PROMPT_HOOK, JSON.stringify({
    session_id: 'sessao-k', transcript_path: transcrito, cwd: cwdSessao, hook_event_name: 'UserPromptSubmit',
    prompt: 'investigue a reconciliacao zarquon flibbertigibbet quasar e responda',
  }));
  const lp = JSON.parse(rp.saida).hookSpecificOutput.additionalContext.split('\n').slice(1);
  const arq = path.join(raiz, 'memoria-assunto', 'sessao-k.json');
  const antes = fs.readFileSync(arq, 'utf8');
  const ra = rodar(payload({ session_id: 'sessao-k' }));
  const la = blocoDe(saidaJson(ra.saida).updatedInput.prompt).split('\n').slice(1);
  const depois = fs.readFileSync(arq, 'utf8');
  // O pedido mostra outros projetos de proposito, ate o teto de 2 (2.24.0); o subagente recebe so
  // as do projeto da sessao (enxertos-fork D7).
  const doAtual = lp.filter((l) => l.includes('(' + PROJ_ATUAL + ')'));
  return lp.length === 2 && doAtual.length >= 1 && la.join('\n') === doAtual.join('\n') && antes === depois;
});
caso('subagente nao cria o arquivo da sessao', () => {
  rodar(payload({ session_id: 'sessao-l' }));
  return !fs.existsSync(path.join(raiz, 'memoria-assunto', 'sessao-l.json'));
});
caso('prompt vazio nao emite nada', () => vazioSaiu0(rodar(payload({ session_id: 'sessao-f' }, { prompt: '   ' }))));
caso('tool_name diferente nao injeta', () => {
  return vazioSaiu0(rodar(payload({ session_id: 'sessao-g', tool_name: 'Bash' }))) &&
    vazioSaiu0(rodar(payload({ session_id: 'sessao-g', tool_name: 'Read' })));
});
caso('tool_name Task (nome antigo do Agent) tambem injeta', () => {
  const r = rodar(payload({ session_id: 'sessao-h', tool_name: 'Task' }));
  return r.codigo === 0 && saidaJson(r.saida).updatedInput.prompt.includes('## Memória do assunto');
});
// D3: sem banco a linha de busca ativa nao sai (o comando dela falharia): falha calada, exit 0 e nada.
caso('banco ausente: exit 0, sem bloco e sem a linha de busca ativa (D3)', () => {
  const vazia = path.join(tmp, 'raiz-sem-banco');
  fs.mkdirSync(vazia);
  return vazioSaiu0(rodar(payload({ session_id: 'sessao-i' }), vazia));
});
caso('stdin invalido sai 0 e calado', () => vazioSaiu0(rodar('isto nao e json {')) && vazioSaiu0(rodar('')));
caso('session_id fora do padrao nao escreve fora da raiz e sai calado', () => {
  const r = rodar(payload({ session_id: '../fuga' }));
  return vazioSaiu0(r) && !fs.existsSync(path.join(raiz, 'fuga.json')) && !fs.existsSync(path.join(tmp, 'fuga.json'));
});
caso('a portaria decide igual com o original e com o updatedInput', () => {
  const orig = payload({ session_id: 'sessao-j-portaria' });
  const r = rodar(orig);
  const atualizado = JSON.stringify(Object.assign(JSON.parse(orig), { tool_input: saidaJson(r.saida).updatedInput }));
  const p1 = spawnar(PORTARIA, orig);
  const p2 = spawnar(PORTARIA, atualizado);
  console.log('  portaria(original):     exit=' + p1.codigo + ' stdout=' + JSON.stringify(p1.saida));
  console.log('  portaria(updatedInput): exit=' + p2.codigo + ' stdout=' + JSON.stringify(p2.saida));
  return p1.codigo === p2.codigo && p1.saida === p2.saida;
});

// ---- modos de permissao: fora do auto a memoria entra no updatedInput ----
caso('modos fora do auto seguem injetando (default, acceptEdits, bypassPermissions, ausente)', () =>
  ['default', 'acceptEdits', 'bypassPermissions', undefined].every((m) => {
    const r = rodar(payload({ session_id: 'sessao-modo', permission_mode: m }));
    return r.codigo === 0 && saidaJson(r.saida).updatedInput.prompt.includes('## Memória do assunto');
  }));

// ---- enxertos-fork D7: so memoria do projeto da sessao ----
function linhasServidas(r) {
  if (!r.saida) return [];
  return blocoDe(saidaJson(r.saida).updatedInput.prompt).split('\n').slice(1).filter((l) => l.startsWith('['));
}
caso('sessao do projeto A recebe so memoria de A (nada do projeto B)', () => {
  const l = linhasServidas(rodar(payload({ session_id: 'sessao-p2a' })));
  return l.length >= 1 && l.every((x) => x.includes('(' + PROJ_ATUAL + ')')) && !l.some((x) => x.includes(PROJ_OUTRO));
});
// projeto + teto 2 (2.24.0) juntos: o projeto B tem 3 memorias do assunto; entram 2, todas de B.
caso('sessao do projeto B recebe so memoria de B, no maximo 2 das 3 (projeto + teto 2)', () => {
  const l = linhasServidas(rodar(payload({ session_id: 'sessao-p2b', cwd: cwdOutro })));
  return l.length === 2 && l.every((x) => x.includes('(' + PROJ_OUTRO + ')'));
});
caso('briefing que cita o outro projeto pelo nome traz memoria dele', () => {
  const p = PEDIDO + '\nCompare com o que foi feito em outro-projeto.';
  const l = linhasServidas(rodar(payload({ session_id: 'sessao-p2c' }, { prompt: p })));
  return l.some((x) => x.includes('(' + PROJ_OUTRO + ')'));
});
caso('briefing que cita o caminho do outro projeto traz memoria dele', () => {
  const p = PEDIDO + '\nVeja ' + cwdOutro + ' para o caso antigo.';
  const l = linhasServidas(rodar(payload({ session_id: 'sessao-p2d' }, { prompt: p })));
  return l.some((x) => x.includes('(' + PROJ_OUTRO + ')'));
});
caso('palavra solta que so casa o fim do nome ("projeto") nao destrava outro projeto', () => {
  const p = PEDIDO + '\nNo projeto, outro detalhe importa.';
  const l = linhasServidas(rodar(payload({ session_id: 'sessao-p2e' }, { prompt: p })));
  return l.length >= 1 && !l.some((x) => x.includes(PROJ_OUTRO));
});
// Vizinhos do nome citado: o prefixo dele (`acme` de `acme-erp`) nao foi citado.
function permitidosPara(texto) {
  const { projetosPermitidos } = require('./lib/memoria-assunto.cjs');
  const falsa = { prepare: () => ({ all: () => ['C--Clientes-acme', 'C--Clientes-acme-erp', 'C--P-Meu-Site'].map((projeto) => ({ projeto })) }) };
  return projetosPermitidos(falsa, texto, { canonico: 'C--Eu', curto: 'eu' }).filter((p) => p !== 'c--eu' && p !== 'eu').sort().join(',');
}
caso('caminho de acme-erp libera acme-erp e nao o prefixo acme', () =>
  permitidosPara('veja C:\\Clientes\\acme-erp\\src') === 'c--clientes-acme-erp');
caso('caminho de acme (raiz, subpasta, fim de frase) libera so acme', () =>
  ['veja C:\\Clientes\\acme', 'veja C:/Clientes/acme/src/a.js', 'em C:\\Clientes\\acme.'].every((t) => permitidosPara(t) === 'c--clientes-acme'));
caso('nome que so continua o citado (acme-novo, acme.old, acme2) nao libera acme', () =>
  ['C:\\Clientes\\acme-novo', 'C:\\Clientes\\acme.old', 'C:\\Clientes\\acme2'].every((t) => permitidosPara('veja ' + t) === ''));
caso('caminho com espaco no nome libera o projeto', () => permitidosPara('veja C:\\P\\Meu Site\\x') === 'c--p-meu-site');
caso('briefing com 200 KB sem separador responde em menos de 2 s', () => {
  const t0 = Date.now();
  permitidosPara('a1b2c3d4'.repeat(25000));
  return Date.now() - t0 < 2000;
});
// Com banco, a linha de busca ativa (D3, 2.24.0) sai mesmo sem memoria; o bloco de memoria nao.
caso('projeto da sessao sem memoria do assunto: nenhum bloco de memoria, mesmo havendo de outro projeto', () => {
  const cwdVazio = path.join(tmp, 'projeto-sem-memoria');
  fs.mkdirSync(cwdVazio);
  const r = rodar(payload({ session_id: 'sessao-p2f', cwd: cwdVazio }));
  const p = saidaJson(r.saida).updatedInput.prompt;
  return r.codigo === 0 && !p.includes('## Memória do assunto') && !p.includes(PROJ_OUTRO) &&
    p.split('\n').some((l) => l.startsWith('Memória de outro assunto: node "'));
});

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* melhor esforco */ }
console.log(`${ok} ok, ${falha} falha(s)`);
process.exit(falha > 0 ? 1 : 0);
