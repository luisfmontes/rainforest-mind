#!/usr/bin/env node
// Bateria da #811, P2 e P3 (design 2026-12-18-gates-matcher).
// 2026-12-22 (trava-orquestrador, D4): Bash 14 -> 15 e PowerShell 8 -> 9 com gate-orquestrador.cjs; leitura e busca seguem em 0.
// 2026-12-23 (trava-code-mode, D3): REPL em 1, só pelo gate-orquestrador.cjs.
// Teto: quantos hooks do plugin o PreToolUse sobe por ferramenta (um processo node cada).
// Direção: toda ferramenta que um gate examina casa o matcher dele (matcher estreito abre brecha).
// Segurança do corte: cada gate sai 0 e mudo nas ferramentas que o matcher deixou de fora.
// O matcher é lido como `^(?:<matcher>)$`, como em hooks/testa-portaria-portoes.cjs.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { caminhoExecutavel } = require('./lib/resolver-executavel.cjs');

const HOOKS = __dirname;
const pre = JSON.parse(fs.readFileSync(path.join(HOOKS, 'hooks.json'), 'utf8')).hooks.PreToolUse || [];
// Desde a 2.44.0 os 17 gates de shell e escrita não estão no hooks.json: rodam dentro de
// hooks/despachante.cjs, e a lista de cada um com o matcher mora em despachante-gates.json.
const REGISTRO = JSON.parse(fs.readFileSync(path.join(HOOKS, 'despachante-gates.json'), 'utf8'));

let ok = 0;
let falhas = 0;
function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log(`ok   ${nome}`); }
  else { falhas++; console.log(`FALHA ${nome}${detalhe ? ` — ${detalhe}` : ''}`); }
}

// Nome do arquivo de cada hook do PreToolUse que dispara para a ferramenta.
function processos(ferramenta) {
  const nomes = [];
  for (const bloco of pre) {
    const casa = bloco.matcher === undefined || new RegExp(`^(?:${bloco.matcher})$`).test(ferramenta);
    if (!casa) continue;
    for (const h of bloco.hooks || []) nomes.push(path.basename(String(h.command).replace(/"+$/, '')));
  }
  return nomes;
}

// Teto (P3)
const TETOS = {
  Read: 0, Grep: 0, Glob: 0, WebFetch: 0, WebSearch: 0, TodoWrite: 0, mcp__x__y: 0,
  Bash: 1, PowerShell: 1, Write: 1, Edit: 1, MultiEdit: 1, NotebookEdit: 1, REPL: 1, Task: 3, Agent: 3,
};
for (const [f, teto] of Object.entries(TETOS)) {
  const p = processos(f);
  checa(`teto ${f}: ${teto}`, p.length <= teto, `${p.length}: ${p.join(', ')}`);
}

// Direção (D1): as ferramentas que o fonte de cada gate examina.
const SHELL = ['Bash', 'PowerShell'];
const ESCRITA = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
const EXAMINA = {
  'gate-worktree.cjs': [...SHELL, ...ESCRITA],
  'gate-staging-total.cjs': SHELL,
  'gate-git-verificacao.cjs': ['Bash'],
  'gate-verificador-staged.cjs': SHELL,
  'gate-mensagem-commit.cjs': SHELL,
  'gate-publicacao-destino.cjs': [...SHELL, 'Write', 'Edit', 'MultiEdit'],
  'gate-repo-alheio.cjs': ESCRITA,
  'gate-fechar-issue.cjs': SHELL,
  'ferramentas-consulta.cjs': ['Bash'],
  'gate-busca-raiz.cjs': ['Bash'],
  'gate-bateria-sem-timeout.cjs': ['Bash'],
  'gate-subagente-sem-gh.cjs': ['Bash'],
  'gate-issue-no-pr.cjs': ['Bash'],
  'gate-subagente-sem-instalar.cjs': SHELL,
  'gate-matar-por-nome.cjs': SHELL,
  'aviso-fluxo.cjs': ESCRITA,
  'gate-orquestrador.cjs': [...SHELL, 'REPL'],
};
// Casa quando o gate está no registro com matcher que casa a ferramenta E o bloco do
// despachante no hooks.json casa a ferramenta: as duas pontas precisam estar certas.
const casaMatcher = (m, f) => new RegExp(`^(?:${m})$`).test(f);
const blocosDespachante = pre.filter((b) => (b.hooks || []).some((h) => String(h.command).includes('despachante.cjs')));
for (const [gate, ferramentas] of Object.entries(EXAMINA)) {
  for (const f of ferramentas) {
    const noRegistro = REGISTRO.some((g) => g.arquivo === `hooks/${gate}` && casaMatcher(g.matcher, f));
    const noDespachante = blocosDespachante.some((b) => casaMatcher(b.matcher, f));
    checa(`${gate.replace(/\.cjs$/, '')} casa ${f}`, noRegistro && noDespachante,
      `registro=${noRegistro} despachante=${noDespachante}`);
  }
}

// O script do code mode só passa pela trava: o comando de dentro dele chega aos outros gates pelo nome comum.
const examinamRepl = REGISTRO.filter((g) => casaMatcher(g.matcher, 'REPL')).map((g) => g.arquivo);
checa('REPL só passa pelo gate-orquestrador', examinamRepl.join() === 'hooks/gate-orquestrador.cjs', examinamRepl.join(', '));

// Segurança do corte: o gate ignora a ferramenta que ficou fora do matcher.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-gates-matcher-'));
try {
  const repo = path.join(tmp, 'repo');
  const raiz = path.join(tmp, 'raiz');
  fs.mkdirSync(repo);
  fs.mkdirSync(raiz);
  spawnSync(caminhoExecutavel('git'), ['init', '-q', repo], { windowsHide: true });
  const arquivo = path.join(repo, 'a.txt');
  fs.writeFileSync(arquivo, 'v1\n');
  const env = { ...process.env, RFM_ROOT: raiz };
  delete env.RAINFOREST_GATE_OFF;
  // Controle positivo: o mesmo arranjo barra quando a ferramenta é examinada. Sem ele, um
  // "ignora" verde não distingue gate que ignora de gate que nunca barra nada aqui.
  const controle = spawnSync(process.execPath, [path.join(HOOKS, 'gate-worktree.cjs')], {
    input: JSON.stringify({
      hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: arquivo, content: 'x' },
      cwd: repo, agent_id: 'a1', agent_type: 'x', session_id: 's1',
    }),
    encoding: 'utf8', env, cwd: repo, windowsHide: true, timeout: 30000,
  });
  checa('controle: gate-worktree barra Write de subagente fora de worktree', controle.status === 2,
    `exit=${controle.status} stderr=${String(controle.stderr).slice(0, 160)}`);
  for (const gate of Object.keys(EXAMINA)) {
    for (const f of ['Read', 'Grep', 'mcp__x__y', 'Task']) {
      const payload = {
        hook_event_name: 'PreToolUse', tool_name: f,
        tool_input: { file_path: arquivo, command: 'git add -A', pattern: 'x' },
        cwd: repo, agent_id: 'a1', agent_type: 'x', session_id: 's1',
      };
      const r = spawnSync(process.execPath, [path.join(HOOKS, gate)], {
        input: JSON.stringify(payload), encoding: 'utf8', env, cwd: repo, windowsHide: true, timeout: 30000,
      });
      checa(`${gate.replace(/\.cjs$/, '')} ignora ${f}`, r.status === 0 && !String(r.stdout).trim(),
        `exit=${r.status} stdout=${String(r.stdout).slice(0, 120)} stderr=${String(r.stderr).slice(0, 120)}`);
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
