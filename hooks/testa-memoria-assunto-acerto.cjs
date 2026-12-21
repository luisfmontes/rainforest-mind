#!/usr/bin/env node
// @categoria: sensor
'use strict';
// Bateria hermetica do acerto da memoria por assunto (design 2026-12-04-memoria-assunto-acerto, tarefa 1):
// busca limpa do briefing no subagente (D1), teto de 2 nos dois canais (D2) e linha de busca ativa (D3).
// Sandbox temporario com RFM_ROOT proprio; banco criado pelo criarSchema REAL; os dois hooks rodam como
// processo filho com o JSON que o harness envia. Nenhuma variavel de ambiente afrouxa o limiar: o corpus
// tem 400 memorias de enchimento, e os alvos passam de LIMIAR_BM25 pela repeticao dos termos raros.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { criarSchema } = require(path.join(__dirname, '..', 'scripts', 'memoria.cjs'));
const { slugDoCaminho } = require(path.join(__dirname, '..', 'scripts', 'lib', 'projeto-canonico.cjs'));
const { limparBriefing } = require(path.join(__dirname, 'lib', 'memoria-assunto.cjs'));

const HOOK_AGENTE = path.join(__dirname, 'memoria-assunto-agente.cjs');
const HOOK_PEDIDO = path.join(__dirname, 'memoria-assunto-prompt.cjs');
const CAB = '## Memória do assunto';
const MARCA_BUSCA = 'Memória de outro assunto:';
const CAMINHO_MEMORIA = path.join(__dirname, '..', 'scripts', 'memoria.cjs').replace(/\\/g, '/');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'testa-memoria-assunto-acerto-'));
const raiz = path.join(tmp, 'raiz');
const cwdSessao = path.join(tmp, 'projeto-teste');
// O projeto atual da sessao e o canonico do cwd (#435): sem .git, o slug da propria pasta.
const PROJ_ATUAL = slugDoCaminho(cwdSessao);
fs.mkdirSync(raiz);
fs.mkdirSync(cwdSessao);

// ---- corpus ----
const caminhoDb = path.join(raiz, 'rainforest.db');
const db = new DatabaseSync(caminhoDb);
criarSchema(db);
const ins = db.prepare('INSERT INTO observacoes (projeto, conteudo, criada_em, origem) VALUES (?, ?, ?, ?)');
// Uma transacao: fora dela cada INSERT e um fsync, e no runner Windows o enchimento leva minutos (#541).
db.exec('BEGIN');
for (let i = 0; i < 400; i++) {
  ins.run(PROJ_ATUAL, 'Registro generico ' + i + '\n\nrotina comum de trabalho numero ' + i + ' sem relevancia', '2026-10-01T10:00:00.000Z', 'f' + i);
}
// B: o unico termo raro do briefing limpo (zarquon) mora em UMA memoria, repetido: sozinho passa do limiar.
// enxertos-fork D7: o subagente so ve memoria do projeto da sessao, entao o que B e C medem mora em PROJ_ATUAL.
ins.run(PROJ_ATUAL, 'ALVOZARQ zarquon\n\n' + 'zarquon '.repeat(12), '2026-10-02T10:00:00.000Z', 'alvo-zarq');
// Armadilha de B: casa so se a limpeza do briefing falhar (rode, cole, destrutivo, severidade, hash 3478f06).
ins.run(PROJ_ATUAL, 'TRAPMARCA rode cole destrutivo severidade 3478f06\n\n' + 'rode cole destrutivo severidade 3478f06 '.repeat(4), '2026-10-03T10:00:00.000Z', 'armadilha');
// G: o pedido busca cru (D1/D4): o hash do pedido acha a memoria dele; a limpeza o tiraria.
ins.run('outro-projeto', 'ALVOHASH a1b2c3d4e\n\n' + 'a1b2c3d4e '.repeat(12), '2026-10-08T10:00:00.000Z', 'alvo-hash');
// C e D: quatro memorias casam o mesmo par de termos raros; o teto de 2 corta as outras duas.
// Todas em PROJ_ATUAL (enxertos-fork D7): com tres em outro projeto, C so teria 1 candidata e nao mediria o teto.
['Alfa', 'Bravo', 'Charlie', 'Delta'].forEach((nome, i) => ins.run(
  PROJ_ATUAL,
  'ALVO' + nome.toUpperCase() + ' flibbertigibbet quasar\n\n' + 'flibbertigibbet quasar '.repeat(3) + nome,
  '2026-10-0' + (4 + i) + 'T10:00:00.000Z', 'alvo-' + nome));
db.exec('COMMIT');
db.close();

// Transcrito existente sem attachment de SessionStart: a abertura nao serviu nada.
const transcrito = path.join(tmp, 'sem-abertura.jsonl');
fs.writeFileSync(transcrito, JSON.stringify({ type: 'user', message: { role: 'user', content: 'oi' } }) + '\n');

// ---- infraestrutura ----
function spawnar(alvo, stdin) {
  const env = { ...process.env, RFM_ROOT: raiz };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [alvo], { input: stdin, env, encoding: 'utf8', timeout: 20000, windowsHide: true });
  return { codigo: r.status, saida: r.stdout || '' };
}
function rodarAgente(prompt, sessao) {
  return spawnar(HOOK_AGENTE, JSON.stringify({
    session_id: sessao, transcript_path: transcrito, cwd: cwdSessao, hook_event_name: 'PreToolUse', tool_name: 'Agent',
    tool_input: { description: 'Investigar', subagent_type: 'general-purpose', model: 'haiku', run_in_background: false, prompt },
  }));
}
function rodarPedido(prompt, sessao) {
  return spawnar(HOOK_PEDIDO, JSON.stringify({
    session_id: sessao, transcript_path: transcrito, cwd: cwdSessao, hook_event_name: 'UserPromptSubmit', prompt,
  }));
}
// Linhas de memoria do bloco: depois do cabecalho, so as que comecam por "[" (a linha D3 e o aviso de teto ficam de fora).
function linhasDoBloco(texto) {
  const apos = texto.slice(texto.indexOf(CAB) + CAB.length).split('\n').slice(1);
  return apos.filter((l) => l.startsWith('['));
}
const promptDoAgente = (r) => JSON.parse(r.saida).hookSpecificOutput.updatedInput.prompt;

let ok = 0, falha = 0;
function caso(nome, fn) {
  let passou = false;
  try { passou = fn() === true; } catch (e) { passou = false; }
  if (passou) { ok++; console.log('ok ' + nome); } else { falha++; console.log('FALHA ' + nome); }
}

// ---- casos ----
caso('A: limparBriefing tira hash, numero, token de 1 letra e palavras de instrucao (qualquer caixa), e mantem o assunto', () => {
  const tokens = limparBriefing('Rode o diff 3478f06 e Cole a saída; Evite o df do bm25 no FTS5; régua utilidade linha 284, SEVERIDADE')
    .split(' ').map((t) => t.toLowerCase());
  return ['3478f06', '284', 'rode', 'cole', 'evite', 'severidade', 'o', 'e', 'a'].every((p) => !tokens.includes(p)) &&
    ['régua', 'utilidade', 'df', 'bm25', 'fts5'].every((p) => tokens.includes(p));
});
caso('G: pedido busca com o texto cru: o hash colado no pedido acha a memoria dele', () => {
  const r = rodarPedido('o que aconteceu no commit a1b2c3d4e', 'sessao-g');
  return r.codigo === 0 && r.saida.includes('ALVOHASH');
});
caso('B: briefing com instrucao, hash e assunto injeta so a memoria do assunto (a armadilha fica de fora)', () => {
  const r = rodarAgente('Rode, cole a saída, git destrutivo proibido, severidade alta. Hash 3478f06. Assunto: zarquon', 'sessao-b');
  const p = promptDoAgente(r);
  return r.codigo === 0 && p.includes('ALVOZARQ') && !p.includes('TRAPMARCA');
});
caso('C: subagente recebe no maximo 2 memorias mesmo com 4 candidatas', () => {
  const r = rodarAgente('Instrucao: investigue flibbertigibbet quasar e responda.', 'sessao-c');
  return r.codigo === 0 && linhasDoBloco(promptDoAgente(r)).length === 2;
});
caso('D: pedido recebe no maximo 2 memorias mesmo com 4 candidatas', () => {
  const r = rodarPedido('quero entender flibbertigibbet quasar', 'sessao-d');
  return r.codigo === 0 && linhasDoBloco(JSON.parse(r.saida).hookSpecificOutput.additionalContext).length === 2;
});
caso('E: briefing sem memoria que case leva a linha de busca ativa, sem bloco de memoria', () => {
  const r = rodarAgente('qual a previsao do tempo amanha cedo', 'sessao-e');
  const p = promptDoAgente(r);
  const esperada = 'Memória de outro assunto: node "' + CAMINHO_MEMORIA + '" buscar --texto "<termos>"';
  return r.codigo === 0 && !p.includes(CAB) && p.split('\n').includes(esperada) && !p.split('\n').some((l) => l.startsWith(MARCA_BUSCA) && l.includes('\\'));
});
caso('F: linha "Contexto: cego" no briefing: stdout vazio, nem bloco nem linha de busca', () => {
  const r = rodarAgente('Contexto: cego\nInstrucao: investigue flibbertigibbet quasar e responda.', 'sessao-f');
  return r.codigo === 0 && r.saida === '';
});

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* melhor esforco */ }
console.log(`${ok} ok, ${falha} falha(s)`);
process.exit(falha > 0 ? 1 : 0);
