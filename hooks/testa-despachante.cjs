#!/usr/bin/env node
// rainforest-gate: dados-de-exemplo
'use strict';
/* Bateria de equivalencia do despachante dos gates (#811 P1, tarefa 1 do plano
 * 2026-12-20-despachante-unico, decisao D8 do design).
 *
 * O que ela prova: o veredito (exit e stderr, byte a byte) de `node hooks/despachante.cjs`,
 * nos dois modos (worker e processo, este por RAINFOREST_DESPACHANTE_OFF=1), e o mesmo que
 * o de cada gate da tabela rodado sozinho como processo, composto pela regra escrita AQUI
 * (nao importada do despachante):
 *   - algum gate saiu 2: esperado 2, stderr = concat dos stderr dos que sairam 2, na ordem da tabela;
 *   - senao algum saiu com codigo != 0: esperado 1, stderr = concat de todos (mais uma ultima
 *     linha do despachante, que a comparacao descarta);
 *   - senao: esperado 0, stderr = concat de todos, na ordem da tabela.
 *
 * O stdout (#851): JSON com o texto do stderr quando sai 0 com aviso, vazio no resto. O
 * esperado tambem e escrito aqui (`stdoutCerto`), e vale para cada caso do corpus.
 *
 * Corpus: payloads e arranjos (repo git, worktree linkado, agent_id de subagente, arquivo de
 * config) copiados das baterias de cada gate; cada caso cita o arquivo de origem. As baterias
 * `testa-gate-*` rodam cada gate como processo e ficariam verdes com o despachante quebrado:
 * esta e a que o pega.
 *
 * Nenhum caso le o texto do fonte do despachante: so o roda e olha a saida. Tudo mora num
 * mkdtemp unico (RFM_ROOT, repos, config); HOME e afins apontam para la; RAINFOREST_GATE_OFF
 * e RAINFOREST_DESPACHANTE_OFF saem do ambiente base. Todo processo leva windowsHide.
 * Duracao esperada: 1 a 3 min; rodar com `timeout: 300000`.
 */

const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RAIZ_PLUGIN = path.resolve(__dirname, '..');
const DESPACHANTE = path.join(__dirname, 'despachante.cjs');
const TABELA = JSON.parse(fs.readFileSync(path.join(__dirname, 'despachante-gates.json'), 'utf8'));
const BASE_SUB = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'busca-raiz', 'payload-bash-subagente.json'), 'utf8'));

const norm = (p) => p.split(path.sep).join('/');
const CAIXA = norm(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-despachante-'))));
const HOME_FALSO = `${CAIXA}/home`;
const DADOS = `${CAIXA}/dados`;
const PROJ = `${CAIXA}/projeto`;
for (const d of [HOME_FALSO, DADOS, `${PROJ}/.rainforest`]) fs.mkdirSync(d, { recursive: true });

const ENV = { ...process.env };
delete ENV.RAINFOREST_GATE_OFF;
delete ENV.RAINFOREST_DESPACHANTE_OFF;
delete ENV.CLAUDE_PLUGIN_ROOT;
Object.assign(ENV, {
  RFM_ROOT: DADOS,
  CLAUDE_PROJECT_DIR: PROJ,
  RFM_FERRAMENTAS_TIMEOUT_MS: '15000',
  HOME: HOME_FALSO,
  USERPROFILE: HOME_FALSO,
  APPDATA: `${HOME_FALSO}/AppData/Roaming`,
  LOCALAPPDATA: `${HOME_FALSO}/AppData/Local`,
});

function limpar() {
  try { fs.rmSync(CAIXA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) { /* resto de temp */ }
}
process.on('exit', limpar);

let ok = 0;
let falhas = 0;
function caso(titulo, cond, detalhe) {
  if (cond) { ok++; console.log(`  ok    ${titulo}`); }
  else { falhas++; console.log(`  FALHA ${titulo}${detalhe ? ` — ${String(detalhe).slice(0, 700)}` : ''}`); }
}

// ---------------------------------------------------------------------------------------
// Arranjo: repositorios git de verdade no temporario (copiados das baterias de origem)
// ---------------------------------------------------------------------------------------
function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: ENV, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
}
function escrever(arq, texto) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, texto);
}
function repoNovo(dir, base = true) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'core.autocrlf', 'false');
  if (base) {
    escrever(`${dir}/a.txt`, 'v1\n');
    git(dir, 'add', 'a.txt');
    git(dir, 'commit', '-qm', 'base');
  }
}

// R: repo da sessao + worktree linkado (testa-gate-worktree.sh, testa-gate-repo-alheio.sh)
const R = `${CAIXA}/principal`;
repoNovo(R);
const WT = `${CAIXA}/wt`;
git(R, 'worktree', 'add', '-q', '-b', 'trabalho', WT);
// R2: outro repo, alheio (testa-gate-repo-alheio.sh)
const R2 = `${CAIXA}/outro`;
repoNovo(R2);
escrever(`${R2}/b.txt`, 'v1\n');
git(R2, 'add', 'b.txt');
git(R2, 'commit', '-qm', 'b');
// FORA: sem git
const FORA = `${CAIXA}/sem-git`;
fs.mkdirSync(FORA, { recursive: true });
// R4: 4 arquivos em stage (testa-gate-mensagem-commit.sh)
const R4 = `${CAIXA}/repo4`;
repoNovo(R4);
for (let i = 1; i <= 4; i++) { escrever(`${R4}/arquivo${i}.txt`, `linha ${i}\n`); git(R4, 'add', `arquivo${i}.txt`); }
// V: verificador reprova SEGREDO staged (testa-gate-verificador-staged.sh, caso a)
const V = `${CAIXA}/verificador`;
repoNovo(V);
escrever(`${V}/.rainforest/config.json`, '{"verificador-staged": "bash scripts/verifica.sh"}\n');
escrever(`${V}/scripts/verifica.sh`, '#!/bin/bash\nfor arquivo in "$@"; do\n  if grep -q "SEGREDO" "$arquivo" 2>/dev/null; then\n    echo "encontrado: SEGREDO no arquivo"\n    exit 1\n  fi\ndone\nexit 0\n');
escrever(`${V}/arquivo.txt`, 'contato: SEGREDO\n');
git(V, 'add', 'arquivo.txt');
// T: repo de trabalho com origin de GitHub e branch fluxo/x (testa-gate-issue-no-pr.cjs)
const T = `${CAIXA}/trabalho`;
repoNovo(T, false);
for (const n of ['a', 'b']) escrever(`${T}/scripts/${n}.cjs`, `// ${n} v1\n`);
git(T, 'add', 'scripts/a.cjs', 'scripts/b.cjs');
git(T, 'commit', '-qm', 'base');
git(CAIXA, 'init', '--bare', '-q', `${CAIXA}/origin.git`);
git(T, 'remote', 'add', 'origin', `${CAIXA}/origin.git`);
git(T, 'push', '-q', '-u', 'origin', 'main');
git(T, 'remote', 'set-url', 'origin', 'https://github.com/o/r.git');
git(T, 'checkout', '-q', '-b', 'fluxo/x');
escrever(`${T}/scripts/a.cjs`, '// a v2\n');
git(T, 'add', 'scripts/a.cjs');
git(T, 'commit', '-qm', 'mudanca a');
// F: repo com fluxo rainforest e nenhum aberto, branch fora da padrao (testa-aviso-fluxo.cjs)
const F = `${CAIXA}/fluxo`;
repoNovo(F, false);
escrever(`${F}/README.md`, 'test\n');
git(F, 'add', 'README.md');
git(F, 'commit', '-qm', 'init');
fs.mkdirSync(`${F}/docs/rainforest/estado`, { recursive: true });
git(F, 'checkout', '-q', '-b', 'test');
escrever(`${F}/scripts/x.cjs`, 'console.log("test");\n');

// Transcritos do gate-orquestrador (testa-gate-orquestrador.cjs): um pedido e 10 chamadas
// seguidas com 126 mil tokens de contexto, sem despacho.
function linhasOrquestrador(n = 10) {
  const linhas = [{ type: 'user', isSidechain: false, origin: { kind: 'human' }, message: { role: 'user', content: 'x' } }];
  for (let i = 0; i < n; i++) {
    linhas.push({ type: 'assistant', isSidechain: false, uuid: `u${i}`, message: { id: `m${i}`, role: 'assistant',
      content: [{ type: 'tool_use', id: `t${i}`, name: 'Read', input: {} }], usage: { input_tokens: 126000, output_tokens: 5 } } });
    linhas.push({ type: 'user', isSidechain: false, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: 'ok' }] } });
  }
  return linhas;
}
function transcrito(nome, linhas) {
  const arq = `${CAIXA}/transcritos/${nome}.jsonl`;
  escrever(arq, linhas.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return arq;
}

// ---------------------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------------------
const principal = (tool, input, cwd) => ({ session_id: 's1', cwd, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input });
const daTrava = (tool, command, arq) => ({ ...principal(tool, { command }, PROJ), tool_use_id: 'toolu_curso', transcript_path: arq });
const subagente = (tool, input, cwd) => ({ ...BASE_SUB, cwd, tool_name: tool, tool_input: input });
// dado de exemplo montado em pedacos: o arquivo inteiro leva o marcador de dados-de-exemplo
const JID = ['5500900000001', '@s.whatsapp.net'].join('');

// ---------------------------------------------------------------------------------------
// Corpus. `barram`: os gates que, rodados sozinhos, TEM de sair 2 neste payload (o corpus
// acusa se o arranjo deixar de reproduzir o bloqueio); vazio = nenhum barra.
// ---------------------------------------------------------------------------------------
const CASOS = [];
// `avisa`: o caso tem de sair 0 com stderr nao vazio (aviso do ferramentas-consulta).
function c(titulo, origem, payload, barram, avisa = false) { CASOS.push({ titulo, origem, payload, barram, avisa }); }

// --- obrigatorios
c('equivalencia: pkill node barra pelo gate-matar-por-nome', 'testa-gate-matar-por-nome.cjs',
  principal('Bash', { command: 'pkill node' }, PROJ), ['gate-matar-por-nome']);
c('equivalencia: git status libera', 'testa-gate-staging-total.sh',
  principal('Bash', { command: 'git status --porcelain' }, R), []);
c('equivalencia: aviso-fluxo barra junto de gate-worktree', 'testa-aviso-fluxo.cjs + testa-gate-worktree.sh',
  // `agent_id` NUMERICO de proposito: o aviso-fluxo so pula `agent_id` do tipo string, e o
  // gate-worktree trata qualquer valor verdadeiro como subagente. Com agent_id string os dois
  // nunca barram o mesmo Write (um so age na janela principal, o outro so no subagente).
  { ...subagente('Write', { file_path: `${F}/scripts/x.cjs`, content: 'x\n' }, F), agent_id: 1 }, ['gate-worktree', 'aviso-fluxo']);

// --- gate-worktree (testa-gate-worktree.sh)
c('equivalencia: gate-worktree subagente escreve no repo principal (Write)', 'testa-gate-worktree.sh',
  subagente('Write', { file_path: `${R}/novo.txt`, content: 'x\n' }, R), ['gate-worktree']);
c('equivalencia: gate-worktree subagente git stash no principal', 'testa-gate-worktree.sh',
  subagente('Bash', { command: 'git stash push -u' }, R), ['gate-worktree']);
c('equivalencia: gate-worktree subagente NotebookEdit no principal', 'testa-gate-worktree.sh',
  subagente('NotebookEdit', { notebook_path: `${R}/nb.ipynb`, new_source: 'x' }, R), ['gate-worktree']);
c('equivalencia: gate-worktree subagente escreve no worktree dele', 'testa-gate-worktree.sh',
  subagente('Write', { file_path: `${WT}/novo.txt`, content: 'x\n' }, WT), []);
c('equivalencia: gate-worktree janela principal escreve no repo', 'testa-gate-worktree.sh',
  principal('Write', { file_path: `${R}/x.txt`, content: 'x\n' }, R), []);

// --- gate-staging-total (testa-gate-staging-total.sh)
c('equivalencia: gate-staging-total git add -A na janela principal', 'testa-gate-staging-total.sh',
  principal('Bash', { command: 'git add -A' }, R), ['gate-staging-total']);
c('equivalencia: gate-staging-total git add -A via PowerShell', 'testa-gate-staging-total.sh',
  principal('PowerShell', { command: 'git add -A' }, R), ['gate-staging-total']);
c('equivalencia: gate-staging-total git add por caminho libera', 'testa-gate-staging-total.sh',
  principal('Bash', { command: 'git add a.txt' }, R), []);

// --- gate-verificador-staged (testa-gate-verificador-staged.sh)
c('equivalencia: gate-verificador-staged SEGREDO staged reprova no commit', 'testa-gate-verificador-staged.sh',
  principal('Bash', { command: 'git commit -m x' }, V), ['gate-verificador-staged']);
c('equivalencia: gate-verificador-staged git status nao roda o verificador', 'testa-gate-verificador-staged.sh',
  principal('Bash', { command: 'git status' }, V), []);

// --- gate-mensagem-commit (testa-gate-mensagem-commit.sh)
c('equivalencia: gate-mensagem-commit 4 arquivos so com assunto', 'testa-gate-mensagem-commit.sh',
  principal('Bash', { command: 'git commit -m "Assunto valido"' }, R4), ['gate-mensagem-commit']);
c('equivalencia: gate-mensagem-commit 4 arquivos com corpo libera', 'testa-gate-mensagem-commit.sh',
  principal('Bash', { command: 'git commit -m "Assunto valido" -m "corpo que explica o motivo"' }, R4), []);

// --- gate-fechar-issue e gate-subagente-sem-gh (testa-gate-fechar-issue.sh, testa-gate-subagente-sem-gh.cjs)
c('equivalencia: gate-fechar-issue gh issue close direto', 'testa-gate-fechar-issue.sh',
  principal('Bash', { command: 'gh issue close 12' }, PROJ), ['gate-fechar-issue']);
c('equivalencia: gh issue close de subagente barra dois gates, na ordem da tabela', 'testa-gate-subagente-sem-gh.cjs + testa-gate-fechar-issue.sh',
  subagente('Bash', { command: 'gh issue close 12' }, PROJ), ['gate-fechar-issue', 'gate-subagente-sem-gh']);
c('equivalencia: gate-fechar-issue gh issue view e leitura', 'testa-gate-fechar-issue.sh',
  principal('Bash', { command: 'echo x; gh issue view 12' }, PROJ), []);
c('equivalencia: gate-subagente-sem-gh leitura de subagente libera', 'testa-gate-subagente-sem-gh.cjs',
  subagente('Bash', { command: 'gh -R o/r issue view 12' }, PROJ), []);

// --- gate-git-verificacao (testa-gate-git-verificacao.sh)
c('equivalencia: gate-git-verificacao git commit --no-verify', 'testa-gate-git-verificacao.sh',
  principal('Bash', { command: 'git commit --no-verify -m x' }, R), ['gate-git-verificacao']);
c('equivalencia: gate-git-verificacao git push -n libera', 'testa-gate-git-verificacao.sh',
  principal('Bash', { command: 'git push -n' }, R), []);

// --- gate-publicacao-destino (testa-gate-publicacao-destino.sh)
c('equivalencia: gate-publicacao-destino JID em arquivo versionado (Write)', 'testa-gate-publicacao-destino.sh',
  principal('Write', { file_path: `${R}/test-jid.txt`, content: `contato: ${JID}\n` }, R), ['gate-publicacao-destino']);
c('equivalencia: gate-publicacao-destino JID em arquivo versionado (Edit)', 'testa-gate-publicacao-destino.sh',
  principal('Edit', { file_path: `${R}/test-jid.txt`, old_string: 'old', new_string: `contato: ${JID}\n` }, R), ['gate-publicacao-destino']);
c('equivalencia: gate-publicacao-destino conteudo limpo libera', 'testa-gate-publicacao-destino.sh',
  principal('Write', { file_path: `${R}/limpo.txt`, content: 'arquivo normal sem dados sensiveis\n' }, R), []);
c('equivalencia: gate-publicacao-destino JID fora de repo git libera', 'testa-gate-publicacao-destino.sh',
  principal('Write', { file_path: `${FORA}/arquivo.txt`, content: `contato: ${JID}\n` }, FORA), []);

// --- gate-repo-alheio (testa-gate-repo-alheio.sh)
c('equivalencia: gate-repo-alheio janela principal escreve em outro repo', 'testa-gate-repo-alheio.sh',
  principal('Write', { file_path: `${R2}/novo.txt`, content: 'x\n' }, R), ['gate-repo-alheio']);
// forma do MultiEdit que o gate le: file_path em cada edit (payMulti de testa-gate-publicacao-destino.sh)
c('equivalencia: gate-repo-alheio MultiEdit em outro repo', 'testa-gate-repo-alheio.sh + payMulti de testa-gate-publicacao-destino.sh',
  principal('MultiEdit', { edits: [{ file_path: `${R2}/b.txt`, old_string: 'v1', new_string: 'v2' }] }, R), ['gate-repo-alheio']);
c('equivalencia: gate-repo-alheio escreve no repo da sessao libera', 'testa-gate-repo-alheio.sh',
  principal('Write', { file_path: `${R}/novo.txt`, content: 'x\n' }, R), []);

// --- ferramentas-consulta (testa-ferramentas-consulta.sh): nunca barra
c('equivalencia: ferramentas-consulta executavel inexistente avisa e sai 0', 'testa-ferramentas-consulta.sh',
  principal('Bash', { command: 'foo-bar-xyz-fake arg' }, PROJ), [], true);
c('equivalencia: ferramentas-consulta git fora do ledger anuncia e sai 0', 'testa-ferramentas-consulta.sh',
  principal('Bash', { command: 'git --version' }, PROJ), [], true);

// --- gate-busca-raiz (testa-gate-busca-raiz.cjs)
c('equivalencia: gate-busca-raiz subagente find / barra', 'testa-gate-busca-raiz.cjs',
  subagente('Bash', { command: 'find / -iname accounts.json 2>/dev/null' }, PROJ), ['gate-busca-raiz']);
c('equivalencia: gate-busca-raiz find . libera', 'testa-gate-busca-raiz.cjs',
  subagente('Bash', { command: 'find . -name y' }, PROJ), []);

// --- gate-bateria-sem-timeout (testa-gate-bateria-sem-timeout.cjs)
c('equivalencia: gate-bateria-sem-timeout bateria sem timeout em subagente', 'testa-gate-bateria-sem-timeout.cjs',
  subagente('Bash', { command: 'bash hooks/testa-gate-worktree.sh 2>&1 | tail -5' }, PROJ), ['gate-bateria-sem-timeout']);
c('equivalencia: gate-bateria-sem-timeout com timeout de 600000 libera', 'testa-gate-bateria-sem-timeout.cjs',
  subagente('Bash', { command: 'bash hooks/testa-gate-worktree.sh', timeout: 600000 }, PROJ), []);

// --- gate-issue-no-pr (testa-gate-issue-no-pr.cjs)
c('equivalencia: gate-issue-no-pr Issue cita arquivo do diff do PR', 'testa-gate-issue-no-pr.cjs',
  principal('Bash', { command: 'gh issue create --repo o/r --title "Bug" --body "Defeito em scripts/a.cjs:12 no caminho feliz"' }, T), ['gate-issue-no-pr']);
c('equivalencia: gate-issue-no-pr Issue cita arquivo fora do diff', 'testa-gate-issue-no-pr.cjs',
  principal('Bash', { command: 'gh issue create --repo o/r --title "Bug" --body "Defeito em scripts/b.cjs:3"' }, T), []);

// --- gate-subagente-sem-instalar (testa-gate-subagente-sem-instalar.cjs)
c('equivalencia: gate-subagente-sem-instalar npm install em subagente', 'testa-gate-subagente-sem-instalar.cjs',
  subagente('Bash', { command: 'npm install x' }, PROJ), ['gate-subagente-sem-instalar']);
c('equivalencia: gate-subagente-sem-instalar janela principal instala', 'testa-gate-subagente-sem-instalar.cjs',
  principal('Bash', { command: 'npm install x' }, PROJ), []);

// --- gate-matar-por-nome (testa-gate-matar-por-nome.cjs)
c('equivalencia: gate-matar-por-nome Stop-Process -Name pelo PowerShell', 'testa-gate-matar-por-nome.cjs',
  subagente('PowerShell', { command: 'Stop-Process -Name node' }, PROJ), ['gate-matar-por-nome']);
c('equivalencia: gate-matar-por-nome kill por PID libera', 'testa-gate-matar-por-nome.cjs',
  subagente('Bash', { command: 'kill 4242' }, PROJ), []);

// --- gate-orquestrador (testa-gate-orquestrador.cjs)
c('equivalencia: gate-orquestrador recusa a 11a chamada seguida', 'testa-gate-orquestrador.cjs',
  daTrava('Bash', 'git status', transcrito('dez', linhasOrquestrador())), ['gate-orquestrador']);
c('equivalencia: gate-orquestrador recusa pelo PowerShell', 'testa-gate-orquestrador.cjs',
  daTrava('PowerShell', 'git status', transcrito('dez-ps', linhasOrquestrador())), ['gate-orquestrador']);
c('equivalencia: gate-orquestrador barra junto de gate-matar-por-nome, em primeiro', 'testa-gate-orquestrador.cjs + testa-gate-matar-por-nome.cjs',
  daTrava('Bash', 'pkill node', transcrito('dez-pkill', linhasOrquestrador())), ['gate-orquestrador', 'gate-matar-por-nome']);
c('equivalencia: gate-orquestrador com 9 chamadas libera', 'testa-gate-orquestrador.cjs',
  daTrava('Bash', 'git status', transcrito('nove', linhasOrquestrador(9))), []);
c('equivalencia: gate-orquestrador recusa o script do code mode', 'testa-gate-orquestrador.cjs',
  { ...daTrava('REPL', '', transcrito('dez-repl', linhasOrquestrador())), tool_input: { code: 'await Bash({ command: "git status" })' } }, ['gate-orquestrador']);
c('equivalencia: gate-orquestrador libera o comando de dentro do script', 'testa-gate-orquestrador.cjs',
  { ...daTrava('Bash', 'git status', transcrito('dez-interna', linhasOrquestrador())), tool_use_id: 'repl_1' }, []);

// --- aviso-fluxo (testa-aviso-fluxo.cjs)
c('equivalencia: aviso-fluxo Edit de codigo sem fluxo aberto', 'testa-aviso-fluxo.cjs',
  principal('Edit', { file_path: `${F}/scripts/x.cjs`, old_string: 'a', new_string: 'b' }, F), ['aviso-fluxo']);
c('equivalencia: aviso-fluxo MultiEdit de codigo sem fluxo aberto', 'testa-aviso-fluxo.cjs',
  principal('MultiEdit', { file_path: `${F}/scripts/x.cjs`, edits: [{ old_string: 'a', new_string: 'b' }] }, F), ['aviso-fluxo']);
c('equivalencia: aviso-fluxo arquivo sob docs libera', 'testa-aviso-fluxo.cjs',
  principal('Write', { file_path: `${F}/docs/nota.md`, content: 'x\n' }, F), []);

// --- matcher: ferramenta que nenhum gate examina
c('equivalencia: Read nao roda gate nenhum', 'hooks/despachante-gates.json',
  principal('Read', { file_path: `${R}/a.txt` }, R), []);
c('equivalencia: ferramenta mcp nao roda gate nenhum', 'hooks/despachante-gates.json',
  principal('mcp__x__y', { q: 'git add -A' }, R), []);

// ---------------------------------------------------------------------------------------
// Execucao: referencia independente (cada gate como processo) e despachante nos dois modos
// ---------------------------------------------------------------------------------------
function rodarProcesso(args, entrada, extraEnv) {
  return new Promise((resolve) => {
    const filho = spawn(process.execPath, args, { env: { ...ENV, ...extraEnv }, cwd: CAIXA, windowsHide: true });
    const partes = [];
    const saida = [];
    let feito = false;
    const fim = (codigo) => {
      if (feito) return;
      feito = true;
      clearTimeout(timer);
      resolve({ codigo, stderr: Buffer.concat(partes), stdout: Buffer.concat(saida).toString('utf8') });
    };
    const timer = setTimeout(() => { try { filho.kill(); } catch (_) { /* ja saiu */ } fim(-1); }, 180000);
    filho.stdout.on('data', (d) => saida.push(d));
    filho.stderr.on('data', (d) => partes.push(d));
    filho.on('error', () => fim(-2));
    filho.on('close', (cod) => fim(cod === null ? -3 : cod));
    filho.stdin.on('error', () => {});
    filho.stdin.end(entrada);
  });
}

// ferramentas-consulta grava o ledger quando descobre o executavel: apagar antes de cada
// rodada para as tres (referencia, worker, processo) verem o mesmo estado.
function zerarEstado() {
  fs.rmSync(`${DADOS}/ferramentas.jsonl`, { force: true });
}

const nomeDe = (g) => path.basename(g.arquivo).replace(/\.cjs$/, '');
const casaMatcher = (g, ferramenta) => new RegExp('^(?:' + g.matcher + ')$').test(ferramenta);

async function referencia(entrada, ferramenta) {
  const gates = TABELA.filter((g) => casaMatcher(g, ferramenta));
  zerarEstado();
  const res = await Promise.all(gates.map((g) => rodarProcesso([path.join(RAIZ_PLUGIN, g.arquivo)], entrada)));
  return gates.map((g, i) => ({ nome: nomeDe(g), codigo: res[i].codigo, stderr: res[i].stderr }));
}

// A regra de composicao, escrita aqui de proposito (nao importada do despachante).
function esperado(res) {
  const barraram = res.filter((r) => r.codigo === 2);
  if (barraram.length > 0) return { codigo: 2, stderr: Buffer.concat(barraram.map((r) => r.stderr)) };
  const falharam = res.filter((r) => r.codigo !== 0);
  if (falharam.length > 0) return { codigo: 1, stderr: Buffer.concat(res.map((r) => r.stderr)) };
  return { codigo: 0, stderr: Buffer.concat(res.map((r) => r.stderr)) };
}

// O que o harness le: no exit 0 com aviso, um JSON com o texto nos dois campos e sem decisao de
// permissao; nos outros casos, nada.
function stdoutCerto({ codigo, stderr, stdout }) {
  const texto = stderr.toString('utf8').trim();
  if (codigo !== 0 || texto === '') return stdout === '';
  let j;
  try { j = JSON.parse(stdout); } catch (_) { return false; }
  const h = j.hookSpecificOutput || {};
  return j.systemMessage === texto && h.additionalContext === texto && h.hookEventName === 'PreToolUse'
    && !stdout.includes('permissionDecision');
}

const MARCA_FALHA = Buffer.from('despachante: falhou sem barrar:');
function compara(titulo, obtido, esp) {
  let stderr = obtido.stderr;
  if (esp.codigo === 1) {
    const i = stderr.lastIndexOf(MARCA_FALHA);
    if (i < 0) { caso(titulo, false, `esperava a linha "despachante: falhou sem barrar:"; stderr: ${stderr.toString('utf8')}`); return; }
    stderr = stderr.subarray(0, i);
  }
  const certo = stdoutCerto(obtido);
  const igual = obtido.codigo === esp.codigo && Buffer.compare(stderr, esp.stderr) === 0 && certo;
  caso(titulo, igual,
    `exit esperado ${esp.codigo}, obtido ${obtido.codigo}; stderr ${Buffer.compare(stderr, esp.stderr) === 0 ? 'igual' : `DIFERENTE\n--- esperado:\n${esp.stderr.toString('utf8')}\n--- obtido:\n${stderr.toString('utf8')}`}; stdout ${certo ? 'certo' : `ERRADO: ${obtido.stdout.slice(0, 400)}`}`);
}

const cobertura = new Map(TABELA.map((g) => [nomeDe(g), { barra: 0, libera: 0 }]));

async function corpus() {
  console.log('== corpus: o despachante contra a referencia, caso a caso ==');
  for (const k of CASOS) {
    const entrada = JSON.stringify(k.payload);
    const ref = await referencia(entrada, k.payload.tool_name);
    for (const r of ref) {
      const cob = cobertura.get(r.nome);
      if (r.codigo === 2) cob.barra++;
      else if (r.codigo === 0) cob.libera++;
    }
    const barraram = ref.filter((r) => r.codigo === 2).map((r) => r.nome);
    const outros = ref.filter((r) => r.codigo !== 0 && r.codigo !== 2).map((r) => `${r.nome}=${r.codigo}`);
    caso(`referencia: ${k.titulo} barram [${k.barram.join(', ')}] (origem: ${k.origem})`,
      JSON.stringify(barraram) === JSON.stringify(k.barram) && outros.length === 0,
      `barraram [${barraram.join(', ')}]; saidas estranhas [${outros.join(', ')}]`);
    if (k.avisa) {
      const fc = ref.find((r) => r.nome === 'ferramentas-consulta');
      caso(`referencia: ${k.titulo} sai 0 com aviso no stderr (origem: ${k.origem})`,
        Boolean(fc) && fc.codigo === 0 && fc.stderr.length > 0, fc ? `codigo ${fc.codigo}; stderr vazio: ${fc.stderr.length === 0}` : 'gate fora da referencia');
    }
    const esp = esperado(ref);

    zerarEstado();
    const worker = await rodarProcesso([DESPACHANTE], entrada);
    compara(`${k.titulo} [worker] (origem: ${k.origem})`, worker, esp);
    zerarEstado();
    const processo = await rodarProcesso([DESPACHANTE], entrada, { RAINFOREST_DESPACHANTE_OFF: '1' });
    compara(`${k.titulo} [processo] (origem: ${k.origem})`, processo, esp);
  }
}

function secaoCobertura() {
  console.log('== cobertura: quantas vezes cada gate barrou e liberou, pelo exit real dos processos ==');
  let faltaBarra = [];
  let faltaLibera = [];
  for (const g of TABELA) {
    const n = nomeDe(g);
    const cob = cobertura.get(n);
    console.log(`cobertura ${n}: barra=${cob.barra} libera=${cob.libera}`);
    if (n !== 'ferramentas-consulta' && cob.barra === 0) faltaBarra.push(n);
    if (cob.libera === 0) faltaLibera.push(n);
  }
  caso('cobertura completa', faltaBarra.length === 0 && faltaLibera.length === 0,
    `sem caso que barre: [${faltaBarra.join(', ')}]; sem caso que libere: [${faltaLibera.join(', ')}]`);
}

// ---------------------------------------------------------------------------------------
// Falha e prazo: rodarGates com gates de teste, nos dois modos
// ---------------------------------------------------------------------------------------
async function falhaEPrazo() {
  console.log('== falha e prazo: gates de teste pelo rodarGates ==');
  const { rodarGates } = require('./despachante.cjs');
  const dir = `${CAIXA}/gates-de-teste`;
  const gate = (nome, codigo) => { escrever(`${dir}/${nome}.cjs`, codigo); return { arquivo: `${dir}/${nome}.cjs`, matcher: 'Bash' }; };
  const lanca = gate('lanca', "throw new Error('quebrei');\n");
  const preso = gate('preso', 'setInterval(() => {}, 1000);\n');
  const barra = gate('barra', "process.stderr.write('barrei\\n');\nprocess.exit(2);\n");
  const paradoFora = gate('parado-fora', "require('node:child_process').spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 8000)'], { windowsHide: true });\nprocess.exit(0);\n");
  const entrada = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'x' }, cwd: PROJ });

  for (const modo of ['worker', 'processo']) {
    let r = await rodarGates(entrada, [lanca], { modo });
    caso(`falha: gate que lanca excecao sai 1 com o nome [${modo}]`,
      r.codigo === 1 && r.stderr.toString('utf8').includes('falhou sem barrar: lanca'),
      `codigo ${r.codigo}; stderr ${r.stderr.toString('utf8')}`);

    const t0 = Date.now();
    r = await rodarGates(entrada, [preso], { modo, prazoMs: 2000 });
    const dt = Date.now() - t0;
    caso(`prazo: gate preso sai 1 em menos de 10 s [${modo}]`,
      r.codigo === 1 && r.stderr.toString('utf8').includes('estourou o prazo') && dt < 10000,
      `codigo ${r.codigo}; ${dt} ms; stderr ${r.stderr.toString('utf8')}`);

    const t1 = Date.now();
    r = await rodarGates(entrada, [{ ...preso, prazoMs: 1500 }], { modo });
    const dt1 = Date.now() - t1;
    caso(`prazo: prazoMs da entrada da tabela vale para o gate [${modo}]`,
      r.codigo === 1 && r.stderr.toString('utf8').includes('preso estourou o prazo de 1500 ms') && dt1 < 10000,
      `codigo ${r.codigo}; ${dt1} ms; stderr ${r.stderr.toString('utf8')}`);

    const t2 = Date.now();
    r = await rodarGates(entrada, [{ ...preso, prazoMs: 30000 }], { modo, prazoMs: 1500 });
    const dt2 = Date.now() - t2;
    caso(`prazo: prazoMs da entrada nao alarga o da chamada [${modo}]`,
      r.codigo === 1 && r.stderr.toString('utf8').includes('preso estourou o prazo de 1500 ms') && dt2 < 10000,
      `codigo ${r.codigo}; ${dt2} ms; stderr ${r.stderr.toString('utf8')}`);

    r = await rodarGates(entrada, [paradoFora], { modo, prazoMs: 1500 });
    caso(`prazo: gate parado em spawnSync e nomeado, e nao passa por gate que liberou [${modo}]`,
      r.codigo === 1 && r.stderr.toString('utf8').includes('parado-fora estourou o prazo de 1500 ms'),
      `codigo ${r.codigo}; stderr ${r.stderr.toString('utf8')}`);

    r = await rodarGates(entrada, [{ ...barra, matcher: 'Write|Edit' }, { ...barra, matcher: 'Bas' }], { modo });
    caso(`matcher: gate de outra ferramenta nao roda [${modo}]`, r.codigo === 0 && r.stderr.length === 0,
      `codigo ${r.codigo}; stderr ${r.stderr.toString('utf8')}`);

    r = await rodarGates(entrada, [barra, lanca], { modo });
    caso(`falha nao esconde bloqueio [${modo}]`,
      r.codigo === 2 && r.stderr.toString('utf8').includes('barrei'),
      `codigo ${r.codigo}; stderr ${r.stderr.toString('utf8')}`);
    r = await rodarGates(entrada, [lanca, barra], { modo });
    caso(`falha nao esconde bloqueio, com o gate que lanca primeiro [${modo}]`,
      r.codigo === 2 && r.stderr.toString('utf8') === 'barrei\n',
      `codigo ${r.codigo}; stderr ${r.stderr.toString('utf8')}`);
  }
}

// Pelo CLI, porque o defeito so aparece na saida do processo: o rodarGates resolve no prazo mesmo
// com o worker parado numa chamada sincrona, e e o process.exit que fica esperando por ele.
async function presoEmProgramaExterno() {
  console.log('== prazo: gate parado num programa externo, pelo CLI ==');
  const dir = `${CAIXA}/cli-preso`;
  escrever(`${dir}/barra.cjs`, "process.stderr.write('barrei\\n');\nprocess.exit(2);\n");
  const PARADO = "'setTimeout(() => {}, 25000)'";
  const chamadas = {
    'spawnSync': `cp.spawnSync(process.execPath, ['-e', ${PARADO}], { windowsHide: true })`,
    'spawnSync-com-timeout-maior': `cp.spawnSync(process.execPath, ['-e', ${PARADO}], { windowsHide: true, timeout: 60000 })`,
    'execFileSync': `cp.execFileSync(process.execPath, ['-e', ${PARADO}], { windowsHide: true })`,
    'execSync': `cp.execSync('"' + process.execPath + '" -e "setTimeout(() => {}, 25000)"', { windowsHide: true })`,
  };
  escrever(`${dir}/despachante.cjs`, fs.readFileSync(DESPACHANTE, 'utf8'));
  for (const [nome, chamada] of Object.entries(chamadas)) {
    escrever(`${dir}/${nome}.cjs`, `const cp = require('node:child_process');\n${chamada};\nprocess.exit(0);\n`);
    escrever(`${dir}/despachante-gates.json`, JSON.stringify([
      { arquivo: `${dir}/${nome}.cjs`, matcher: 'Bash', prazoMs: 1500 }, { arquivo: `${dir}/barra.cjs`, matcher: 'Bash' }]));
    for (const [modo, env] of [['worker', {}], ['processo', { RAINFOREST_DESPACHANTE_OFF: '1' }]]) {
      const t0 = Date.now();
      const r = await rodarProcesso([`${dir}/despachante.cjs`], JSON.stringify({ tool_name: 'Bash', cwd: PROJ, tool_input: { command: 'x' } }), env);
      const dt = Date.now() - t0;
      caso(`prazo: gate preso em ${nome} nao segura a recusa do outro [${modo}]`,
        r.codigo === 2 && r.stderr.toString('utf8') === 'barrei\n' && dt < 10000,
        `codigo ${r.codigo}; ${dt} ms; stderr ${r.stderr.toString('utf8')}`);
    }
  }
  // O limite nao pode estragar chamada que termina: argumentos em cada formato que a API aceita.
  escrever(`${dir}/inteiras.cjs`, `const cp = require('node:child_process');
const no = process.execPath;
const saidas = [
  String(cp.execFileSync(no, ['-p', '1'])).trim(),
  cp.execFileSync(no, ['-p', '2'], { encoding: 'utf8', timeout: 20000 }).trim(),
  String(cp.execSync('"' + no + '" -p 3')).trim(),
  String(cp.spawnSync(no, ['-p', '4'], undefined).stdout).trim(),
  String(cp.spawnSync('"' + no + '" -p 5', { shell: true }).stdout).trim(),
];
let menor = 'nao estourou';
try { cp.execFileSync(no, ['-e', ${PARADO}], { timeout: 300 }); } catch (e) { menor = e.code; }
process.stderr.write(saidas.join('') + ' ' + menor);
process.exit(2);
`);
  escrever(`${dir}/despachante-gates.json`, JSON.stringify([{ arquivo: `${dir}/inteiras.cjs`, matcher: 'Bash' }]));
  const r = await rodarProcesso([`${dir}/despachante.cjs`], JSON.stringify({ tool_name: 'Bash', cwd: PROJ, tool_input: { command: 'x' } }));
  caso('prazo: chamada sincrona que termina devolve a saida de sempre, e o timeout menor dela vale',
    r.codigo === 2 && r.stderr.toString('utf8') === '12345 ETIMEDOUT', `codigo ${r.codigo}; stderr ${r.stderr.toString('utf8')}`);
}

// A equivalencia compara os dois modos com o mesmo esperado: sozinha, ela nao ve o CLI preso num deles.
async function modoDoCli() {
  console.log('== modo: o CLI usa worker, e o recuo usa processo ==');
  const dir = `${CAIXA}/cli-modo`;
  escrever(`${dir}/despachante.cjs`, fs.readFileSync(DESPACHANTE, 'utf8'));
  escrever(`${dir}/diz.cjs`, "process.stderr.write((require('node:worker_threads').isMainThread ? 'processo' : 'worker') + ' ' + process.env.RFM_CAIXA);\nprocess.exit(2);\n");
  escrever(`${dir}/despachante-gates.json`, JSON.stringify([{ arquivo: `${dir}/diz.cjs`, matcher: 'Bash' }]));
  const caixa = process.platform === 'win32' ? 'sim' : 'undefined'; // no Windows o nome vale em qualquer caixa
  for (const [modo, env] of [['worker', {}], ['processo', { RAINFOREST_DESPACHANTE_OFF: '1' }]]) {
    const r = await rodarProcesso([`${dir}/despachante.cjs`], JSON.stringify({ tool_name: 'Bash', cwd: PROJ, tool_input: { command: 'x' } }), { ...env, rfm_caixa: 'sim' });
    caso(`modo: o gate roda em ${modo} e le a variavel como o processo le`, r.stderr.toString('utf8') === `${modo} ${caixa}`, r.stderr.toString('utf8'));
  }
}

// #851: o texto de gate que libera so chega a alguem pelo stdout.
async function avisoNoStdout() {
  console.log('== aviso: gate que libera com texto, pelo CLI ==');
  const dir = `${CAIXA}/cli-aviso`;
  escrever(`${dir}/despachante.cjs`, fs.readFileSync(DESPACHANTE, 'utf8'));
  const gate = (nome, codigo) => { escrever(`${dir}/${nome}.cjs`, codigo); return { arquivo: `${dir}/${nome}.cjs`, matcher: 'Bash' }; };
  const avisa = gate('avisa', "process.stderr.write('[a] aviso com acento: não\\n');\nprocess.exit(0);\n");
  const avisa2 = gate('avisa2', "process.stderr.write('[b] outro\\n');\nprocess.exit(0);\n");
  const calado = gate('calado', 'process.exit(0);\n');
  const barra = gate('barra', "process.stderr.write('barrei\\n');\nprocess.exit(2);\n");
  const lanca = gate('lanca', "throw new Error('quebrei');\n");
  // o emoji fica com a metade alta na posicao 9000, que e onde o texto e cortado
  const enorme = gate('enorme', "process.stderr.write('x'.repeat(8999) + '😀'.repeat(10000));\nprocess.exit(0);\n");
  for (const [modo, env] of [['worker', {}], ['processo', { RAINFOREST_DESPACHANTE_OFF: '1' }]]) {
    const roda = (tabela) => {
      escrever(`${dir}/despachante-gates.json`, JSON.stringify(tabela));
      return rodarProcesso([`${dir}/despachante.cjs`], JSON.stringify({ tool_name: 'Bash', cwd: PROJ, tool_input: { command: 'x' } }), env);
    };
    let r = await roda([avisa, calado, avisa2]);
    let j = {};
    try { j = JSON.parse(r.stdout); } catch (_) { /* o caso acusa */ }
    caso(`aviso: exit 0 com aviso leva o texto nos dois campos [${modo}]`,
      r.codigo === 0 && stdoutCerto(r) && j.systemMessage === '[a] aviso com acento: não\n[b] outro', `codigo ${r.codigo}; stdout ${r.stdout}`);
    r = await roda([calado]);
    caso(`aviso: sem texto o stdout sai vazio [${modo}]`, r.codigo === 0 && r.stdout === '', `codigo ${r.codigo}; stdout ${r.stdout}`);
    r = await roda([avisa, barra]);
    caso(`aviso: com recusa o stdout sai vazio [${modo}]`, r.codigo === 2 && r.stdout === '', `codigo ${r.codigo}; stdout ${r.stdout}`);
    r = await roda([avisa, lanca]);
    caso(`aviso: com gate que lanca o stdout sai vazio [${modo}]`, r.codigo === 1 && r.stdout === '', `codigo ${r.codigo}; stdout ${r.stdout}`);
    r = await roda([enorme]);
    j = {};
    try { j = JSON.parse(r.stdout); } catch (_) { /* o caso acusa */ }
    const t = j.systemMessage || '';
    caso(`aviso: texto enorme sai cortado e sem meio emoji [${modo}]`,
      r.codigo === 0 && t.startsWith('xxx') && t.endsWith('x\n[aviso cortado]') && t.length < 10000
        && (j.hookSpecificOutput || {}).additionalContext === t && r.stderr.length === 8999 + 40000,
      `codigo ${r.codigo}; ${t.length} caracteres, fim ${JSON.stringify(t.slice(-20))}; stderr ${r.stderr.length} bytes`);
  }
}

// A equivalencia nao ve isto: a referencia dela usa a mesma ordem da tabela. O gate-orquestrador
// so reconhece a propria recusa nos primeiros 500 caracteres do tool_result; atras da recusa de
// outro gate, ele recusaria de novo a repeticao da chamada.
async function recusaUmaVez() {
  console.log('== trava do orquestrador: uma recusa so, mesmo junto da de outro gate ==');
  const linhas = linhasOrquestrador();
  const barrada = await rodarProcesso([DESPACHANTE], JSON.stringify({ ...daTrava('Bash', 'git add -A && pkill node', transcrito('uma-vez', linhas)), cwd: R }));
  const texto = barrada.stderr.toString('utf8');
  caso('uma vez: a primeira chamada e barrada pela trava e por outro gate',
    barrada.codigo === 2 && texto.includes('trava do orquestrador:') && texto.includes('BLOQUEADO pelo gate matar-por-nome')
      // a recusa dos outros gates, na frente, empurraria a marca para fora do trecho lido
      && texto.length - texto.indexOf('BLOQUEADO') > 500,
    `codigo ${barrada.codigo}; ${texto.length} caracteres; stderr ${texto}`);
  linhas.push({ type: 'user', isSidechain: false, message: { role: 'user', content: [{ type: 'tool_result', is_error: true, tool_use_id: 'toolu_antes',
    content: `PreToolUse:Bash hook error: [node "${norm(DESPACHANTE)}"]: ${texto.trim()}` }] } });
  const repetida = await rodarProcesso([DESPACHANTE], JSON.stringify(daTrava('Bash', 'git status', transcrito('uma-vez-2', linhas))));
  caso('uma vez: a chamada seguinte passa', repetida.codigo === 0, `codigo ${repetida.codigo}; stderr ${repetida.stderr.toString('utf8')}`);
}

async function payloadIlegivel() {
  console.log('== payload ilegivel ==');
  for (const [nome, entrada] of [['nao e json', 'não é json'], ['vazio', ''], ['sem tool_name', '{"cwd":"x"}']]) {
    const r = await rodarProcesso([DESPACHANTE], entrada);
    caso(nome === 'nao e json' ? 'payload ilegivel sai 0' : `payload ilegivel sai 0 (${nome})`,
      r.codigo === 0 && r.stderr.length === 0, `codigo ${r.codigo}; stderr ${r.stderr.toString('utf8')}`);
  }
}

(async () => {
  console.log(`(caixa de areia: ${CAIXA})`);
  await corpus();
  secaoCobertura();
  await falhaEPrazo();
  await presoEmProgramaExterno();
  await modoDoCli();
  await avisoNoStdout();
  await recusaUmaVez();
  await payloadIlegivel();
  console.log(`\n== resultado: ${ok} ok, ${falhas} falha(s) ==`);
  process.exitCode = falhas === 0 ? 0 : 1;
})().catch((e) => {
  console.log(`  FALHA bateria interrompida — ${(e && e.stack) || e}`);
  console.log(`\n== resultado: ${ok} ok, ${falhas + 1} falha(s) ==`);
  process.exitCode = 1;
});
