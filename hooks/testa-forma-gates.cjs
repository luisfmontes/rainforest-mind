#!/usr/bin/env node
// @categoria: bateria
/**
 * Bateria do hooks/forma-gates.cjs.
 *
 * O que prova: os comandos que o hook prescreve passam nos gates de verdade. Os
 * comandos saem do texto emitido, não de uma cópia aqui, então mudar o texto
 * para uma forma barrada deixa a bateria vermelha. Cada família tem um controle
 * que o gate barra: sem ele, gate inativo na caixa passaria por forma aceita.
 *
 * O `gh` real nunca roda: um stub entra à frente no PATH.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const HOOK = path.join(__dirname, 'forma-gates.cjs');
const GATES = ['gate-mensagem-commit', 'gate-staging-total', 'gate-git-verificacao', 'gate-fechar-issue'];
const TETO = { SessionStart: 600, SubagentStart: 350 };

let ok = 0;
let falhou = 0;
function confere(nome, passou, detalhe = '') {
  if (passou) ok++;
  else falhou++;
  console.log(`  ${passou ? 'ok   ' : 'FALHA'} ${nome}${passou || !detalhe ? '' : ` — ${detalhe}`}`);
}

const caixa = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-forma-'));
process.on('exit', () => fs.rmSync(caixa, { recursive: true, force: true }));

const repo = path.join(caixa, 'repo');
const bin = path.join(caixa, 'bin');
fs.mkdirSync(repo);
fs.mkdirSync(bin);
spawnSync('git', ['init', '-q', repo], { windowsHide: true });

// Stub de gh: responde o que o gate lê e nunca escreve.
fs.writeFileSync(path.join(bin, 'gh-stub.cjs'), `const a = process.argv.slice(2);
if (a[0] === 'pr' && a[1] === 'view') process.stdout.write(JSON.stringify({ body: 'Sem palavra-chave.', title: 't', commits: [] }));
`);
fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nexec node "$(dirname "$0")/gh-stub.cjs" "$@"\n`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, 'gh.cmd'), `@node "%~dp0gh-stub.cjs" %*\r\n`);

const literal = (nome, texto) => {
  const p = path.join(caixa, nome);
  fs.writeFileSync(p, texto);
  return p.split(path.sep).join('/');
};
const VALORES = {
  '<assunto>': 'Assunto curto que cabe no limite do gate',
  '<corpo>': 'Corpo que explica o motivo da mudança.',
  '<arquivo>': literal('mensagem.txt', 'Assunto lido do arquivo\n\nCorpo que explica o motivo.\n'),
  '<título>': 'Título do PR',
  '<caminho>': literal('corpo.md', 'Corpo do PR, sem palavra-chave de fechamento.\n'),
  '<n>': '7',
};

const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, RFM_ROOT: caixa };
delete env.RAINFOREST_GATE_OFF;

function emite(args, entrada = '{}') {
  const r = spawnSync('node', [HOOK, ...args], { input: entrada, encoding: 'utf8', windowsHide: true });
  return { exit: r.status, saida: r.stdout };
}

function gate(nome, comando) {
  const payload = { session_id: 's', hook_event_name: 'PreToolUse', cwd: repo, tool_name: 'Bash', tool_input: { command: comando } };
  const r = spawnSync('node', [path.join(__dirname, `${nome}.cjs`)], {
    input: JSON.stringify(payload), encoding: 'utf8', env, cwd: repo, windowsHide: true,
  });
  return { exit: r.status, motivo: (r.stderr.match(/^(Motivo|Razão): .*/m) || [''])[0], stderr: r.stderr.trim() };
}

const contexto = {};
console.log('== saída por evento ==');
for (const evento of Object.keys(TETO)) {
  const { exit, saida } = emite([evento]);
  const h = saida ? JSON.parse(saida).hookSpecificOutput : {};
  contexto[evento] = h.additionalContext || '';
  const bytes = Buffer.byteLength(contexto[evento], 'utf8');
  confere(`${evento} sai 0 com hookEventName do evento`, exit === 0 && h.hookEventName === evento);
  confere(`${evento} tem texto e cabe em ${TETO[evento]} B (${bytes} B)`, bytes > 0 && bytes <= TETO[evento]);
}
confere('subagente não recebe forma de gh', !/\bgh\b/.test(contexto.SubagentStart));

console.log('== falha aberta ==');
for (const entrada of ['nao e json', '', 'null']) {
  const { exit, saida } = emite(['SubagentStart'], entrada);
  confere(`payload '${entrada}' não cala o aviso`, exit === 0 && saida.includes('git commit'));
}
for (const [nome, args] of [
  ['sem argumento', []],
  ['evento desconhecido', ['Stop']],
  ['nome herdado de Object', ['toString']],
]) {
  const { exit, saida } = emite(args);
  confere(`${nome}: exit 0 e mudo`, exit === 0 && saida === '', `exit ${exit}, saída '${saida}'`);
}

console.log('== formas prescritas passam nos gates ==');
const formas = [...contexto.SessionStart.matchAll(/`((?:git|gh) [^`]+)`/g)].map((m) => m[1]);
confere('o texto prescreve as quatro formas', formas.length === 4, `achou ${formas.length}: ${formas.join(' | ')}`);
confere('o subagente recebe as duas formas de commit', [...contexto.SubagentStart.matchAll(/`(git commit [^`]+)`/g)].length === 2);
for (const forma of formas) {
  const comando = forma.replace(/<[^>]+>/g, (m) => VALORES[m] ?? m);
  confere(`marcadores conhecidos em: ${forma}`, !/<[^>]+>/.test(comando));
  for (const nome of GATES) {
    const r = gate(nome, comando);
    confere(`${nome} aceita: ${forma}`, r.exit === 0, `exit ${r.exit} ${r.motivo}`);
  }
}

// Diff grande: acima de 3 arquivos em stage o gate exige corpo.
for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(repo, `f${i}.txt`), 'x\n');
const add = spawnSync('git', ['-C', repo, 'add', '--', 'f0.txt', 'f1.txt', 'f2.txt', 'f3.txt', 'f4.txt'], { encoding: 'utf8', windowsHide: true });
const emStage = spawnSync('git', ['-C', repo, 'diff', '--cached', '--name-only'], { encoding: 'utf8', windowsHide: true });
// Sem isto, `git add` que falha some: os dois casos abaixo passam com o stage vazio.
confere('os 5 arquivos estão em stage', add.status === 0 && emStage.stdout.trim().split('\n').length === 5,
  `add exit ${add.status} ${add.stderr.trim()}; em stage: ${emStage.stdout.trim().split('\n').join(' ')}`);
for (const forma of formas.filter((f) => f.startsWith('git commit'))) {
  const comando = forma.replace(/<[^>]+>/g, (m) => VALORES[m] ?? m);
  confere(`com 5 arquivos em stage, aceita: ${forma}`, gate('gate-mensagem-commit', comando).exit === 0);
}
confere('o texto diz que o arquivo do -F leva corpo', contexto.SubagentStart.includes('-F <arquivo>` (assunto, linha em branco e corpo)'));

console.log('== o gate barra o que o texto manda evitar (controle) ==');
const assunto = (n) => 'a'.repeat(n);
confere('assunto de 72 colunas passa', gate('gate-mensagem-commit', `git commit -m '${assunto(72)}' -m 'Corpo.'`).exit === 0);
for (const [nome, qual, comando] of [
  ['assunto de 73 colunas', 'gate-mensagem-commit', `git commit -m '${assunto(73)}' -m 'Corpo.'`],
  ['-F só com assunto em diff grande', 'gate-mensagem-commit', `git commit -F ${literal('curta.txt', 'Assunto sem corpo\n')}`],
  ['staging total', 'gate-staging-total', "git commit -a -m 'x'"],
  ['verificação pulada', 'gate-git-verificacao', "git commit --no-verify -m 'x'"],
  ['assunto com ponto final', 'gate-mensagem-commit', "git commit -m 'Assunto com ponto.' -m 'Corpo'"],
  ['mensagem por stdin', 'gate-mensagem-commit', 'git commit -F -'],
  ['merge com variável antes', 'gate-fechar-issue', 'GH_REPO=o/r gh pr merge 7 --squash'],
  ['corpo de PR com variável', 'gate-fechar-issue', "gh pr create --title 't' --body-file $TMP/corpo.md"],
]) {
  const r = gate(qual, comando);
  confere(`${nome} barra`, r.exit === 2, `exit ${r.exit} ${r.stderr}`);
}

console.log('== registro no hooks.json ==');
const { hooks } = JSON.parse(fs.readFileSync(path.join(__dirname, 'hooks.json'), 'utf8'));
for (const evento of Object.keys(TETO)) {
  const grupos = hooks[evento].filter((g) => g.hooks.some((h) => h.command.endsWith(`/hooks/forma-gates.cjs" ${evento}`)));
  confere(`${evento} registra o hook uma vez, com o próprio evento e sem matcher`, grupos.length === 1 && grupos[0].matcher === undefined);
}

// A abertura roda todos os hooks juntos: em 2026-12-28 este levou 8,3 s, foi cortado em 5 s e a
// sessão do repositório conduzido ficou só com a ordem do plugin protheus.
const daAbertura = hooks.SessionStart.flatMap((g) => g.hooks).find((h) => h.command.includes('forma-gates.cjs'));
confere('na abertura o hook tem pelo menos 30 s', (daAbertura.timeout ?? 600) >= 30, `timeout: ${daAbertura.timeout}`);

console.log(`== resultado: ${ok} ok, ${falhou} falha(s) ==`);
process.exitCode = falhou === 0 ? 0 : 1;
