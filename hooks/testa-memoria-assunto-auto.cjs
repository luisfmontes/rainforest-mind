#!/usr/bin/env node
'use strict';
// Bateria hermetica do ramo do modo automatico de hooks/memoria-assunto-agente.cjs (design
// 2026-12-17-memoria-auto, Issue #810). No modo automatico o PreToolUse nao altera o input do Agent:
// grava o bloco numa fila, e o SubagentStart do mesmo despacho o entrega por additionalContext.
// Payloads no formato capturado pela sonda de 17/12/2026 (Claude Code 2.1.351):
//   PreToolUse:    session_id, prompt_id, permission_mode, tool_input{description,prompt,subagent_type,model}, tool_use_id
//   SubagentStart: session_id, prompt_id, agent_id, agent_type, transcript_path, cwd
// Sandbox com RFM_ROOT proprio e TMP/TEMP/TMPDIR proprios (a fila mora em os.tmpdir()); banco do
// criarSchema real, com o mesmo corpus da bateria irma.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { criarSchema } = require(path.join(__dirname, '..', 'scripts', 'memoria.cjs'));
const { slugDoCaminho } = require(path.join(__dirname, '..', 'scripts', 'lib', 'projeto-canonico.cjs'));

const HOOK = path.join(__dirname, 'memoria-assunto-agente.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'testa-memoria-assunto-auto-'));
const raiz = path.join(tmp, 'raiz');
const cwdSessao = path.join(tmp, 'projeto-teste');
const tmpHook = path.join(tmp, 'tmp-do-hook');
const PROJ_ATUAL = slugDoCaminho(cwdSessao);
fs.mkdirSync(raiz);
fs.mkdirSync(cwdSessao);
fs.mkdirSync(tmpHook, { mode: 0o700 }); // como o tmp de um usuario: o caso do session_id com ../ mede a validacao, nao o modo

// ---- corpus (mesmo desenho da bateria irma: 400 de enchimento, alvos acima do limiar) ----
const db = new DatabaseSync(path.join(raiz, 'rainforest.db'));
criarSchema(db);
const ins = db.prepare('INSERT INTO observacoes (projeto, conteudo, criada_em, origem) VALUES (?, ?, ?, ?)');
db.exec('BEGIN');
for (let i = 0; i < 400; i++) {
  ins.run(PROJ_ATUAL, 'Registro generico ' + i + '\n\nrotina comum de trabalho numero ' + i + ' sem relevancia', '2026-10-01T10:00:00.000Z', 'f' + i);
}
db.exec('COMMIT');
let n = 0;
for (const nome of ['Alfa', 'Bravo', 'Charlie', 'Delta']) {
  ins.run(
    nome === 'Alfa' ? PROJ_ATUAL : 'outro-projeto',
    'Reconciliacao ' + nome + ' zarquon flibbertigibbet\n\n' + ('zarquon flibbertigibbet zarquon flibbertigibbet quasar ' + nome + ' ').repeat(3),
    '2026-10-0' + (2 + n++) + 'T10:00:00.000Z', 'alvo-' + nome);
}
db.close();

const transcrito = path.join(tmp, 'sem-abertura.jsonl');
fs.writeFileSync(transcrito, JSON.stringify({ type: 'user', message: { role: 'user', content: 'oi' } }) + '\n');
const PEDIDO = 'Instrucao: investigue a reconciliacao zarquon flibbertigibbet quasar e responda.\nFIM-DO-BRIEFING';

// ---- infraestrutura ----
function rodar(stdin, tmpDir = tmpHook) {
  const env = { ...process.env, RFM_ROOT: raiz, TMP: tmpDir, TEMP: tmpDir, TMPDIR: tmpDir };
  delete env.CLAUDE_PROJECT_DIR;
  const r = spawnSync(process.execPath, [HOOK], { input: stdin, env, encoding: 'utf8', timeout: 20000, windowsHide: true });
  return { codigo: r.status, saida: r.stdout };
}
function pre(o = {}, entrada = {}) {
  const base = {
    session_id: 'sessao-padrao', prompt_id: 'pedido-1', transcript_path: transcrito, cwd: cwdSessao,
    permission_mode: 'auto', hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_01',
    tool_input: Object.assign({ description: 'Repetir a linha', prompt: PEDIDO, subagent_type: 'general-purpose', model: 'haiku' }, entrada),
  };
  const p = Object.assign(base, o);
  for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
  for (const k of Object.keys(p.tool_input)) if (p.tool_input[k] === undefined) delete p.tool_input[k];
  return JSON.stringify(p);
}
function start(o = {}) {
  const p = Object.assign({
    session_id: 'sessao-padrao', prompt_id: 'pedido-1', agent_id: 'a1b2c3', agent_type: 'general-purpose',
    transcript_path: transcrito, cwd: cwdSessao, hook_event_name: 'SubagentStart',
  }, o);
  for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
  return JSON.stringify(p);
}
const dirFila = (sessao, base = tmpHook) => path.join(base, 'rainforest-fila-subagente', sessao);
const entradas = (sessao) => { try { return fs.readdirSync(dirFila(sessao)).filter((f) => f.endsWith('.json')); } catch (e) { return []; } };
const contexto = (r) => { try { return JSON.parse(r.saida).hookSpecificOutput; } catch (e) { return null; } };
const vazioSaiu0 = (r) => r.codigo === 0 && r.saida === '';
const temBloco = (txt) => typeof txt === 'string' && txt.includes('## Memória do assunto') && txt.split('\n').some((l) => l.startsWith('Memória de outro assunto: node "'));

let ok = 0, falha = 0;
function caso(nome, fn) {
  let passou = false;
  try { passou = fn() === true; } catch (e) { passou = false; }
  if (passou) { ok++; console.log('ok ' + nome); } else { falha++; console.log('FALHA ' + nome); }
}

// ---- casos ----
caso('auto: PreToolUse sai sem updatedInput e grava uma entrada na fila', () => {
  const r = rodar(pre({ session_id: 's-auto' }));
  return vazioSaiu0(r) && entradas('s-auto').length === 1;
});
caso('auto + SubagentStart da mesma chave: entrega o bloco e a fila fica vazia', () => {
  rodar(pre({ session_id: 's-entrega' }));
  const r = rodar(start({ session_id: 's-entrega' }));
  const h = contexto(r);
  return r.codigo === 0 && h && h.hookEventName === 'SubagentStart' && temBloco(h.additionalContext) &&
    Object.keys(h).sort().join() === 'additionalContext,hookEventName' && entradas('s-entrega').length === 0 &&
    fs.readdirSync(dirFila('s-entrega')).length === 0;
});
caso('auto: o bloco gravado na fila traz so o projeto da sessao, mesmo com memoria do assunto em outro projeto (D7)', () => {
  const db2 = new DatabaseSync(path.join(raiz, 'rainforest.db'));
  db2.prepare('INSERT INTO observacoes (projeto, conteudo, criada_em, origem) VALUES (?, ?, ?, ?)').run(
    'outro-projeto',
    'Reconciliacao Echo zarquon flibbertigibbet\n\n' + ('zarquon flibbertigibbet zarquon flibbertigibbet quasar echo ').repeat(3),
    '2026-10-09T10:00:00.000Z', 'alvo-Echo');
  db2.close();
  rodar(pre({ session_id: 's-filtro' }));
  const [nome] = entradas('s-filtro');
  if (!nome) return false;
  const bloco = JSON.parse(fs.readFileSync(path.join(dirFila('s-filtro'), nome), 'utf8')).bloco;
  const linhas = bloco.split('\n').filter((l) => l.startsWith('['));
  return temBloco(bloco) && linhas.length >= 1 && linhas.every((l) => l.includes('(' + PROJ_ATUAL + ')')) &&
    !bloco.includes('(outro-projeto)');
});
caso('segundo SubagentStart da mesma chave depois do consumo: nada', () => {
  rodar(pre({ session_id: 's-unico' }));
  const r1 = rodar(start({ session_id: 's-unico' }));
  const r2 = rodar(start({ session_id: 's-unico' }));
  return temBloco(contexto(r1).additionalContext) && vazioSaiu0(r2);
});
caso('subagent_type ausente casa com agent_type general-purpose (D4)', () => {
  rodar(pre({ session_id: 's-tipo-ausente' }, { subagent_type: undefined }));
  const r = rodar(start({ session_id: 's-tipo-ausente', agent_type: 'general-purpose' }));
  return temBloco(contexto(r) && contexto(r).additionalContext);
});
caso('prompt_id diferente ou tipo diferente: nao entrega e a entrada fica', () => {
  rodar(pre({ session_id: 's-outra-chave' }, { subagent_type: 'rainforest-mind:executor' }));
  const r1 = rodar(start({ session_id: 's-outra-chave', prompt_id: 'pedido-2', agent_type: 'rainforest-mind:executor' }));
  const r2 = rodar(start({ session_id: 's-outra-chave', agent_type: 'general-purpose' }));
  return vazioSaiu0(r1) && vazioSaiu0(r2) && entradas('s-outra-chave').length === 1;
});
caso('sem prompt_id nos dois lados: casa so pelo tipo (D4)', () => {
  rodar(pre({ session_id: 's-sem-pid', prompt_id: undefined }));
  const r = rodar(start({ session_id: 's-sem-pid', prompt_id: undefined }));
  return temBloco(contexto(r) && contexto(r).additionalContext);
});
caso('prompt_id de um lado so: casa pelo tipo, nos dois sentidos (D4)', () => {
  rodar(pre({ session_id: 's-pid-pre' }));
  const r1 = rodar(start({ session_id: 's-pid-pre', prompt_id: undefined }));
  rodar(pre({ session_id: 's-pid-start', prompt_id: undefined }));
  const r2 = rodar(start({ session_id: 's-pid-start' }));
  return temBloco(contexto(r1) && contexto(r1).additionalContext) && temBloco(contexto(r2) && contexto(r2).additionalContext);
});
caso('SubagentStart com session_id que sobe de pasta nao le a entrada de la (D7)', () => {
  const fora = path.join(tmpHook, 'fora-da-fila');
  fs.mkdirSync(fora, { recursive: true, mode: 0o700 }); // 0700: no POSIX a pasta propria passa e quem barra e a validacao do session_id
  const nome = '1'.padStart(15, '0') + '-1-fora.json';
  fs.writeFileSync(path.join(fora, nome), JSON.stringify({ prompt_id: 'pedido-1', tipo: 'general-purpose', bloco: 'VAZOU' }));
  const r = rodar(start({ session_id: '../fora-da-fila' }));
  return vazioSaiu0(r) && fs.existsSync(path.join(fora, nome));
});
caso('entrada null ou sem objeto antes de uma boa: pula e entrega a boa', () => {
  rodar(pre({ session_id: 's-null' }));
  const dir = dirFila('s-null');
  fs.writeFileSync(path.join(dir, '1'.padStart(15, '0') + '-1-null.json'), 'null');
  fs.writeFileSync(path.join(dir, '2'.padStart(15, '0') + '-1-num.json'), '7');
  const r = rodar(start({ session_id: 's-null' }));
  return temBloco(contexto(r) && contexto(r).additionalContext);
});
caso('PreToolUse descarta entrada vencida da sessao ao gravar a nova (D5)', () => {
  rodar(pre({ session_id: 's-poda' }, { subagent_type: 'rainforest-mind:revisor' }));
  const [velha] = entradas('s-poda');
  const t = new Date(Date.now() - 11 * 60 * 1000);
  fs.utimesSync(path.join(dirFila('s-poda'), velha), t, t);
  rodar(pre({ session_id: 's-poda' }));
  const restam = entradas('s-poda');
  return restam.length === 1 && restam[0] !== velha;
});
caso('duas entradas da mesma chave: o primeiro SubagentStart leva a mais antiga (D4, D6)', () => {
  rodar(pre({ session_id: 's-ordem' }, { prompt: 'primeiro despacho: reconciliacao zarquon flibbertigibbet quasar' }));
  rodar(pre({ session_id: 's-ordem' }, { prompt: 'segundo despacho: qual a previsao do tempo amanha cedo' }));
  const r1 = contexto(rodar(start({ session_id: 's-ordem' })));
  const r2 = contexto(rodar(start({ session_id: 's-ordem' })));
  return r1 && r2 && temBloco(r1.additionalContext) && !r2.additionalContext.includes('## Memória do assunto') &&
    entradas('s-ordem').length === 0;
});
caso('entrada de 11 minutos atras: nao entrega e e apagada (D5)', () => {
  rodar(pre({ session_id: 's-velha' }));
  const [nome] = entradas('s-velha');
  const velho = new Date(Date.now() - 11 * 60 * 1000);
  fs.utimesSync(path.join(dirFila('s-velha'), nome), velho, velho);
  const r = rodar(start({ session_id: 's-velha' }));
  return vazioSaiu0(r) && entradas('s-velha').length === 0;
});
caso('entrada velha de outra chave ao lado de uma nova da chave pedida: entrega a nova e apaga a velha (D5)', () => {
  rodar(pre({ session_id: 's-velha-outra' }, { subagent_type: 'rainforest-mind:revisor' }));
  const [velha] = entradas('s-velha-outra');
  const t = new Date(Date.now() - 11 * 60 * 1000);
  fs.utimesSync(path.join(dirFila('s-velha-outra'), velha), t, t);
  rodar(pre({ session_id: 's-velha-outra' }));
  const r = rodar(start({ session_id: 's-velha-outra' }));
  return temBloco(contexto(r) && contexto(r).additionalContext) && entradas('s-velha-outra').length === 0;
});
caso('Contexto: cego em modo auto: nada na fila', () => {
  const r = rodar(pre({ session_id: 's-cego' }, { prompt: 'Contexto: cego\n' + PEDIDO }));
  return vazioSaiu0(r) && entradas('s-cego').length === 0;
});
caso('modo default e permission_mode ausente: updatedInput como hoje, nada na fila (D1)', () => [
  { session_id: 's-default', permission_mode: 'default' },
  { session_id: 's-sem-modo', permission_mode: undefined },
].every((o) => {
  const r = rodar(pre(o));
  const h = contexto(r);
  return r.codigo === 0 && h && h.hookEventName === 'PreToolUse' && h.updatedInput.prompt.startsWith(PEDIDO + '\n\n') &&
    entradas(o.session_id).length === 0;
}));
caso('session_id fora do padrao: sai 0 calado e nada fora da pasta da fila (D7)', () => {
  const r1 = rodar(pre({ session_id: '../fuga' }));
  const r2 = rodar(start({ session_id: '../fuga' }));
  return vazioSaiu0(r1) && vazioSaiu0(r2) && !fs.existsSync(path.join(tmpHook, 'fuga')) &&
    !fs.existsSync(path.join(tmpHook, 'rainforest-fila-subagente', '..', 'fuga'));
});
caso('pasta da fila impossivel de criar: PreToolUse sai 0 calado (D7)', () => {
  const tmpRuim = path.join(tmp, 'tmp-ruim');
  fs.mkdirSync(tmpRuim);
  fs.writeFileSync(path.join(tmpRuim, 'rainforest-fila-subagente'), 'arquivo comum no lugar da pasta');
  const r1 = rodar(pre({ session_id: 's-ruim' }), tmpRuim);
  const r2 = rodar(start({ session_id: 's-ruim' }), tmpRuim);
  return vazioSaiu0(r1) && vazioSaiu0(r2);
});
// No POSIX o tmp pode ser compartilhado: fila em pasta aberta a outros nao grava nem entrega. No Windows o
// tmp e por usuario e o processo nao tem getuid, entao o caso nao se aplica e e pulado, sem contar como ok.
if (typeof process.getuid === 'function') {
  caso('POSIX: pasta da fila aberta a grupo e outros nao grava nem entrega entrada plantada', () => {
    const tmpAberto = path.join(tmp, 'tmp-aberto');
    const base = path.join(tmpAberto, 'rainforest-fila-subagente');
    const sess = path.join(base, 's-aberta');
    fs.mkdirSync(sess, { recursive: true });
    fs.chmodSync(base, 0o777);
    fs.chmodSync(sess, 0o777);
    const plantada = '1'.padStart(15, '0') + '-1-plant.json';
    fs.writeFileSync(path.join(sess, plantada), JSON.stringify({ prompt_id: 'pedido-1', tipo: 'general-purpose', bloco: 'PLANTADO' }));
    const r1 = rodar(pre({ session_id: 's-aberta' }), tmpAberto);
    const r2 = rodar(start({ session_id: 's-aberta' }), tmpAberto);
    return vazioSaiu0(r1) && vazioSaiu0(r2) && fs.readdirSync(sess).length === 1;
  });
  caso('POSIX: pasta e entrada da fila nascem so para o dono (0700 e 0600)', () => {
    rodar(pre({ session_id: 's-modo' }));
    const [nome] = entradas('s-modo');
    const modo = (p) => fs.statSync(p).mode & 0o777;
    return modo(path.dirname(dirFila('s-modo'))) === 0o700 && modo(dirFila('s-modo')) === 0o700 &&
      modo(path.join(dirFila('s-modo'), nome)) === 0o600;
  });
} else {
  console.log('pulado POSIX: pasta da fila aberta a outros (Windows nao tem getuid; tmp por usuario)');
}
caso('hooks.json: SubagentStart registra o hook uma vez, sem matcher e com timeout; escada e forma-gates seguem (D3)', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(__dirname, 'hooks.json'), 'utf8'));
  const cmds = hooks.SubagentStart.flatMap((g) => g.hooks.map((h) => ({ g, h })));
  const meus = cmds.filter(({ h }) => /\/hooks\/memoria-assunto-agente\.cjs"$/.test(h.command));
  return meus.length === 1 && meus[0].g.matcher === undefined && typeof meus[0].h.timeout === 'number' &&
    cmds.some(({ h }) => h.command.includes('escada-subagente.cjs')) &&
    cmds.some(({ h }) => h.command.includes('forma-gates.cjs'));
});

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* melhor esforco */ }
console.log(`${ok} ok, ${falha} falha(s)`);
process.exit(falha > 0 ? 1 : 0);
