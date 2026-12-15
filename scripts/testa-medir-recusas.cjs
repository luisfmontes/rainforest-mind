#!/usr/bin/env node
// @categoria: bateria
/**
 * Bateria do scripts/medir-recusas.cjs.
 *
 * As mensagens de recusa não são copiadas à mão: as do gate de commit saem do
 * gate de verdade, para a bateria ficar vermelha se o texto dele mudar e o
 * medidor passar a contar zero em silêncio.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, 'medir-recusas.cjs');
const HOOKS = path.join(__dirname, '..', 'hooks');

let ok = 0;
let falhou = 0;
function confere(nome, achado, esperado) {
  const passou = JSON.stringify(achado) === JSON.stringify(esperado);
  if (passou) ok++;
  else falhou++;
  console.log(`  ${passou ? 'ok   ' : 'FALHA'} ${nome}${passou ? '' : ` — esperava ${JSON.stringify(esperado)}, veio ${JSON.stringify(achado)}`}`);
}

const caixa = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-medir-'));
process.on('exit', () => fs.rmSync(caixa, { recursive: true, force: true }));

function recusaReal(gate, comando) {
  const env = { ...process.env };
  delete env.RAINFOREST_GATE_OFF;
  const r = spawnSync('node', [path.join(HOOKS, gate)], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: caixa, tool_name: 'Bash', tool_input: { command: comando } }),
    encoding: 'utf8', env, cwd: caixa, windowsHide: true,
  });
  if (r.status !== 2) throw new Error(`${gate} não barrou '${comando}' (exit ${r.status})`);
  return `PreToolUse:Bash hook error: [node x]: ${r.stderr}`;
}

const C = {
  titulo: `git commit -m '${'a'.repeat(73)}'`,
  stdin: 'git commit -F -',
  merge: 'echo x; gh pr merge 7 --squash',
  mergeComVariavel: 'GH_REPO=o/r gh pr merge 7 --squash',
  corpo: "gh pr create --title 't' --body-file $TMP/c.md",
};
const R = {
  titulo: recusaReal('gate-mensagem-commit.cjs', C.titulo),
  stdin: recusaReal('gate-mensagem-commit.cjs', C.stdin),
  merge: recusaReal('gate-fechar-issue.cjs', C.merge),
  mergeComVariavel: recusaReal('gate-fechar-issue.cjs', C.mergeComVariavel),
  corpo: recusaReal('gate-fechar-issue.cjs', C.corpo),
};

let seq = 0;
const agora = Date.now();
/** Duas linhas de transcrito: a chamada e o resultado dela. */
function chamada(comando, erro, { id = `t${++seq}`, diasAtras = 1 } = {}) {
  const timestamp = new Date(agora - diasAtras * 864e5).toISOString();
  return [
    { timestamp, message: { content: [{ type: 'tool_use', id, input: { command: comando } }] } },
    { timestamp, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!erro, content: erro || 'feito' }] } },
  ];
}

function mede(arquivos, ...args) {
  const raiz = fs.mkdtempSync(path.join(caixa, 'raiz-'));
  for (const [nome, chamadas] of Object.entries(arquivos)) {
    const p = path.join(raiz, nome);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, chamadas.flat().map((l) => JSON.stringify(l)).join('\n') + '\nlinha quebrada "tool_use"\n');
  }
  const r = spawnSync('node', [SCRIPT, '--raiz', raiz, '--json', ...args], { encoding: 'utf8', windowsHide: true });
  return JSON.parse(r.stdout).formas;
}
const par = (a, b, c, d) => ({ antes: { recusas: a, tentativas: b }, depois: { recusas: c, tentativas: d } });

console.log('== classificação ==');
let m = mede({ 'p/s1.jsonl': [chamada(C.stdin, R.stdin)] });
confere('recusa de stdin cita 72 colunas e nao conta como titulo', m.titulo, par(0, 1, 0, 0));
confere('recusa de stdin conta como stdin', m.stdin, par(1, 1, 0, 0));
m = mede({ 'p/s1.jsonl': [chamada(C.merge, R.merge), chamada(C.corpo, R.corpo)] });
confere('merge recusado', m.merge, par(1, 1, 0, 0));
confere('corpo com variavel recusado', m['corpo-variavel'], par(1, 1, 0, 0));

confere('merge com variavel antes conta como merge',
  mede({ 'p/s1.jsonl': [chamada(C.mergeComVariavel, R.mergeComVariavel)] }).merge, par(1, 1, 0, 0));

console.log('== antes e depois ==');
m = mede({
  'p/s1.jsonl': [chamada("git commit -m 'a'"), chamada(C.titulo, R.titulo), chamada("git commit -m 'b'"), chamada(C.titulo, R.titulo)],
  'p/s1/subagents/agente.jsonl': [chamada("git commit -m 'c'")],
});
confere('separa antes e depois da primeira recusa, por transcrito', m.titulo, par(1, 3, 1, 2));

console.log('== o que fica fora ==');
const repetida = chamada(C.titulo, R.titulo, { id: 'mesma' });
confere('tool_use_id repetido em sessao retomada conta uma vez',
  mede({ 'p/a.jsonl': [repetida], 'p/b.jsonl': [repetida] }).titulo, par(1, 1, 0, 0));
confere('fora da janela de dias nao conta',
  mede({ 'p/a.jsonl': [chamada(C.titulo, R.titulo, { diasAtras: 10 })] }, '--dias', '5').titulo, par(0, 0, 0, 0));
confere('saida de comando que cita o motivo sem ser recusa nao conta',
  mede({ 'p/a.jsonl': [chamada("git commit -m 'a'", 'Motivo: assunto com 99 colunas')] }).titulo, par(0, 1, 0, 0));

console.log('== uso ==');
for (const [nome, args] of [
  ['raiz inexistente', ['--raiz', path.join(caixa, 'nao-existe')]],
  ['--dias que nao e numero', ['--raiz', caixa, '--dias', 'x']],
  ['argumento desconhecido', ['--outro']],
]) {
  const r = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', windowsHide: true });
  confere(`${nome} sai 1 com mensagem`, [r.status, r.stderr.startsWith('medir-recusas: ')], [1, true]);
}

console.log(`== resultado: ${ok} ok, ${falhou} falha(s) ==`);
process.exitCode = falhou === 0 ? 0 : 1;
