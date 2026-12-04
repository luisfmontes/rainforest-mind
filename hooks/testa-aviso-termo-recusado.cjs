#!/usr/bin/env node
/**
 * Bateria para aviso-termo-recusado.cjs (S8 do plano 2026-12-04-gates-comportamento).
 *
 * Transcritos sintéticos em caixa fora do repo. A lista de termos é a do repo; o
 * caso F troca a lista por uma quebrada numa cópia da caixa (hooks/ + lib), para
 * não tocar no arquivo versionado. RFM_ROOT aponta para uma pasta vazia.
 *
 * Casos:
 *   A: "Rode a rotina no SmartClient do P12." → decision block, com SmartClient e WebApp no reason
 *   B: "O SmartClient foi removido da premissa." → nada
 *   C: o termo só em bloco de código → nada
 *   D: stop_hook_active true com o texto do A → nada
 *   E: payload com agent_id → nada
 *   F: lista em JSON inválido → exit 0, sem decision, AVISO no stderr
 *   G: o turno anterior tem o termo, o turno atual não → nada
 *   R: hooks.json registra o gate no evento Stop
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const hookPath = path.join(__dirname, 'aviso-termo-recusado.cjs');
const hooksJsonPath = path.join(__dirname, 'hooks.json');

let ok = 0;
let falha = 0;

function teste(nome, fn) {
  try {
    fn();
    console.log(`  ok   ${nome}`);
    ok++;
  } catch (e) {
    console.error(`  FALHA ${nome}: ${e.message}`);
    falha++;
  }
}

function assert(condicao, msg) {
  if (!condicao) throw new Error(msg);
}

const caixa = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-termo-recusado-'));
const raizDados = path.join(caixa, 'dados');
const projeto = path.join(caixa, 'projeto');
fs.mkdirSync(raizDados, { recursive: true });
fs.mkdirSync(projeto, { recursive: true });

function linhaUsuario(texto) {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: texto } });
}

function linhaAssistente(texto) {
  return JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: texto }] } });
}

function transcrito(nome, linhas) {
  const p = path.join(caixa, nome);
  fs.writeFileSync(p, linhas.join('\n') + '\n');
  return p;
}

function rodaStop(transcriptPath, extra = {}, hookDir = __dirname) {
  const env = { ...process.env, RFM_ROOT: raizDados };
  delete env.RAINFOREST_GATE_OFF;
  const payload = { session_id: 'teste-termo', cwd: projeto, transcript_path: transcriptPath, hook_event_name: 'Stop', ...extra };
  return spawnSync(process.execPath, [path.join(hookDir, 'aviso-termo-recusado.cjs')], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env,
    timeout: 30000,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function decisao(r) {
  const s = (r.stdout || '').trim();
  return s ? JSON.parse(s) : null;
}

const TXT_A = 'Rode a rotina no SmartClient do P12.';
const tA = transcrito('a.jsonl', [linhaUsuario('verifique o P12'), linhaAssistente(TXT_A)]);

teste('A: "Rode a rotina no SmartClient do P12." → block com SmartClient e WebApp no reason', () => {
  const r = rodaStop(tA);
  assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
  const d = decisao(r);
  assert(d && d.decision === 'block', `esperava decision block, veio ${r.stdout}`);
  assert(d.reason.includes('SmartClient'), `reason sem SmartClient: ${d.reason}`);
  assert(d.reason.includes('WebApp'), `reason sem WebApp: ${d.reason}`);
});

teste('B: "O SmartClient foi removido da premissa." → nada', () => {
  const t = transcrito('b.jsonl', [linhaUsuario('x'), linhaAssistente('O SmartClient foi removido da premissa.')]);
  const r = rodaStop(t);
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear: ${r.stdout}`);
});

// B2/B3: a frase casa o `uso` e uma exclusão. Sem estes casos, apagar a exclusão
// de negação ou a de meta deixava a bateria verde (revisão do fluxo, achado 1).
teste('B2: "Rode no SmartClient, que foi removido da premissa." → nada (exclusão de negação)', () => {
  const t = transcrito('b2.jsonl', [linhaUsuario('x'), linhaAssistente('Rode no SmartClient, que foi removido da premissa.')]);
  const r = rodaStop(t);
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear: ${r.stdout}`);
});

teste('B3: "Abra o SmartClient na porta :8080." → nada (exclusão de meta, link e porta)', () => {
  const t = transcrito('b3.jsonl', [linhaUsuario('x'), linhaAssistente('Abra o SmartClient na porta :8080.')]);
  const r = rodaStop(t);
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear: ${r.stdout}`);
});

teste('F2: regex inválida na lista → sai 0, sem decision e sem stack', () => {
  const t = transcrito('f2.jsonl', [linhaUsuario('x'), linhaAssistente('Rode a rotina no SmartClient do P12.')]);
  const copia = path.join(caixa, 'copia-regex-invalida');
  fs.mkdirSync(path.join(copia, 'hooks'), { recursive: true });
  fs.copyFileSync(hookPath, path.join(copia, 'hooks', 'aviso-termo-recusado.cjs'));
  fs.cpSync(path.join(__dirname, 'lib'), path.join(copia, 'hooks', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(copia, 'hooks', 'termos-recusados.json'), JSON.stringify([{ termo: 'X', uso: '(', exclusoes: [], flags: 'i', motivo: 'm', fonte: 'f' }]));
  const r = rodaStop(t, {}, path.join(copia, 'hooks'));
  assert(r.status === 0, `esperava exit 0, veio ${r.status} (stderr: ${r.stderr})`);
  assert(decisao(r) === null, `não devia bloquear: ${r.stdout}`);
  assert(!/at .*aviso-termo-recusado/.test(r.stderr), `stack no stderr: ${r.stderr}`);
});

teste('C: o termo só em bloco de código → nada', () => {
  const texto = 'Veja o trecho:\n```\nAbra o SmartClient do P12\n```\nFim.';
  const t = transcrito('c.jsonl', [linhaUsuario('x'), linhaAssistente(texto)]);
  const r = rodaStop(t);
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear: ${r.stdout}`);
});

teste('D: stop_hook_active true com o texto do A → nada', () => {
  const r = rodaStop(tA, { stop_hook_active: true });
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear com stop_hook_active: ${r.stdout}`);
});

teste('E: payload com agent_id → nada', () => {
  const r = rodaStop(tA, { agent_id: 'agent-123' });
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear em subagente: ${r.stdout}`);
});

teste('F: lista em JSON inválido → exit 0, sem decision, AVISO no stderr', () => {
  const copia = path.join(caixa, 'copia-quebrada');
  fs.mkdirSync(path.join(copia, 'hooks'), { recursive: true });
  fs.copyFileSync(hookPath, path.join(copia, 'hooks', 'aviso-termo-recusado.cjs'));
  fs.cpSync(path.join(__dirname, 'lib'), path.join(copia, 'hooks', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(copia, 'hooks', 'termos-recusados.json'), '[ { "termo": "SmartClient", ');
  const r = rodaStop(tA, {}, path.join(copia, 'hooks'));
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear com lista quebrada: ${r.stdout}`);
  assert(r.stderr.includes('AVISO'), `esperava AVISO no stderr: ${r.stderr}`);
});

teste('G: turno anterior tem o termo, o turno atual não → nada', () => {
  const t = transcrito('g.jsonl', [
    linhaUsuario('primeiro'),
    linhaAssistente('Rodei no SmartClient do P12.'),
    linhaUsuario('segue'),
    linhaAssistente('Vou seguir pelo webapp.'),
  ]);
  const r = rodaStop(t);
  assert(r.status === 0, `esperava exit 0, veio ${r.status}`);
  assert(decisao(r) === null, `não devia bloquear com termo só no turno anterior: ${r.stdout}`);
});

teste('R: hooks.json registra o gate no evento Stop', () => {
  const hj = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8'));
  const registrado = hj.hooks.Stop.some((g) => g.hooks.some((h) => h.command.includes('aviso-termo-recusado.cjs')));
  assert(registrado, 'aviso-termo-recusado.cjs não está no evento Stop');
});

fs.rmSync(caixa, { recursive: true, force: true });

console.log(`\n== resultado: ${ok} ok, ${falha} falha(s) ==`);
process.exit(falha > 0 ? 1 : 0);
