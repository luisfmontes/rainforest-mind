#!/usr/bin/env node
// @categoria: bateria
/**
 * Bateria do trilho conduzido (D3, D17 e D18 do design docs/rainforest/design/2026-12-26-rainforest-conduz-protheus.md).
 *
 * Cada caso roda o hook de verdade (portaria, aviso-fluxo, aviso-fluxo-shell, forma-gates) com um payload
 * real, num repositório git de mentira, com session_id próprio (o aviso do shell guarda a foto por sessão).
 * Tudo numa caixa temporária apagada ao sair; CLAUDE_CONFIG_DIR, USERPROFILE, HOME, TEMP e TMP apontam para dentro dela.
 * Nenhum caso lê a config real da máquina nem o texto do fonte.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const HOOKS = __dirname;
const FIXTURE = path.join(__dirname, '..', 'test', 'fixtures', 'territorio', 'conduzido', 'territorio.json');
const TIMEOUT_MS = 60000;
const BRAINSTORM = '/rainforest-mind:brainstorm';
const TRABALHAR = '/protheus:trabalhar';
const PRECEDENCIA = '- Neste repositório quem conduz é o rainforest-mind, começando por /rainforest-mind:brainstorm. A instrução do plugin protheus de usar /protheus:trabalhar não vale aqui, e as skills que ele sugere a cada mensagem servem só como consulta.';
const TETO_CONDUZIDO_BYTES = 900;

const caixa = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'trilho-conduzido-')));
process.on('exit', () => fs.rmSync(caixa, { recursive: true, force: true }));

let ok = 0;
let falhas = 0;
function caso(nome, cond, detalhe = '') {
  if (cond) {
    ok++;
    console.log(`ok: ${nome}`);
  } else {
    falhas++;
    console.log(`FALHA: ${nome}${detalhe ? ` — ${detalhe}` : ''}`);
  }
}

let seq = 0;
function pasta(nome) {
  const d = path.join(caixa, `${nome}-${++seq}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function escreve(base, rel, conteudo = '') {
  const arq = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, conteudo);
  return arq;
}

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: TIMEOUT_MS, windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} falhou: ${r.stderr}`);
  return r.stdout;
}

// Config de um cenário: com o mapa de exemplo instalado como plugin de mentira (conduzido), ou sem plugin.
function config({ conduzido }) {
  const cfg = pasta('cfg');
  fs.mkdirSync(path.join(cfg, 'plugins'), { recursive: true });
  const registro = { version: 2, plugins: {} };
  if (conduzido) {
    const plug = pasta('plug');
    fs.copyFileSync(FIXTURE, path.join(plug, 'territorio.json'));
    registro.plugins['caixa@teste'] = [{ scope: 'user', installPath: plug, version: '0.0.1' }];
  }
  fs.writeFileSync(path.join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify(registro));
  return cfg;
}

// Repositório de mentira com um commit. Trilho protheus na raiz (docs/plans/x.gates.json com branch
// que não é a atual: nenhum fluxo aberto). Fonte .prw exclusivo commitado, salvo prw: false.
function repo({ gates = true, prw = true, estado = false, fluxoFalse = false } = {}) {
  const r = pasta('repo');
  git(r, ['init', '-q']);
  git(r, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  git(r, ['config', 'user.email', 't@t']);
  git(r, ['config', 'user.name', 'Test']);
  escreve(r, 'README', 'test\n');
  if (gates) escreve(r, 'docs/plans/x.gates.json', '{"branch":"outra"}\n');
  if (estado) escreve(r, 'docs/rainforest/estado/.gitkeep');
  if (fluxoFalse) escreve(r, '.rainforest/config.json', JSON.stringify({ fluxo: false }));
  if (prw) escreve(r, 'cliente-a/src/fonte.prw');
  git(r, ['add', '.']);
  git(r, ['commit', '-q', '-m', 'initial']);
  return r;
}

function ambiente(cfg, cwd) {
  const home = pasta('home');
  const tmp = pasta('tmp');
  const env = {
    ...process.env,
    CLAUDE_CONFIG_DIR: cfg,
    USERPROFILE: home,
    HOME: home,
    TEMP: tmp,
    TMP: tmp,
    CLAUDE_PROJECT_DIR: cwd,
    RFM_ROOT: pasta('dados'),
    RFM_ESTADO_ROOT: cwd,
  };
  delete env.RAINFOREST_GATE_OFF;
  return env;
}

// Payload com session_id próprio, salvo quando o caso passa um (o aviso do shell guarda a foto por sessão).
function rodar(hook, payload, { cfg, cwd, args = [] }) {
  const res = spawnSync(process.execPath, [path.join(HOOKS, hook), ...args], {
    input: JSON.stringify({ session_id: `sessao-${++seq}`, cwd, ...payload }),
    encoding: 'utf8',
    env: ambiente(cfg, cwd),
    cwd,
    timeout: TIMEOUT_MS,
    windowsHide: true,
  });
  return { status: res.status, err: res.stderr || '', out: res.stdout || '' };
}

// forma-gates recebe o evento por argumento e não lê o stdin.
function forma(evento, { cfg, cwd }) {
  return rodar('forma-gates.cjs', {}, { cfg, cwd, args: [evento] });
}

const despachoExecutor = {
  hook_event_name: 'PreToolUse',
  tool_name: 'Agent',
  tool_input: { subagent_type: 'rainforest-mind:executor', prompt: 'Tarefa de teste.', isolation: 'worktree' },
};
const edicao = (abs) => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Edit',
  tool_input: { file_path: abs, old_string: 'a', new_string: 'b' },
});
const comandoShell = {
  hook_event_name: 'PostToolUse',
  tool_name: 'Bash',
  tool_input: { command: 'cp /tmp/origem lib/tela.dart' },
};

function contexto(saida) {
  return JSON.parse(saida).hookSpecificOutput.additionalContext;
}

function main() {
  const conduzidoCfg = config({ conduzido: true });
  const semMapaCfg = config({ conduzido: false });

  // Pronto 1: sem fluxo aberto, a recusa da portaria em repo conduzido é de estágio, não de trilho,
  // e manda abrir o fluxo só do rainforest. Com o fluxo em `executar`, o executor passa.
  const r1 = repo();
  const p1 = rodar('portaria.cjs', despachoExecutor, { cfg: conduzidoCfg, cwd: r1 });
  caso('portaria em conduzido sem fluxo recusa por estagio e cita so o rainforest',
    p1.status === 2 && p1.err.includes('exige executar') && p1.err.includes(BRAINSTORM) && !p1.err.includes('protheus:') && !p1.err.includes('trilho protheus'),
    `status ${p1.status}; stderr: ${p1.err.trim()}`);

  const r1b = repo();
  git(r1b, ['checkout', '-q', '-b', 'fluxo/demanda']);
  escreve(r1b, 'docs/rainforest/estado/2027-01-05-demanda.json', JSON.stringify({
    slug: '2027-01-05-demanda',
    conducao: { pasta: 'cliente-a' },
    design: { status: 'aprovado' },
    plano: { status: 'ok' },
  }));
  const p1b = rodar('portaria.cjs', despachoExecutor, { cfg: conduzidoCfg, cwd: r1b });
  caso('portaria deixa passar o executor do rainforest em conduzido com o fluxo em executar',
    p1b.status === 0, `status ${p1b.status}; stderr: ${p1b.err.trim()}`);

  // Pronto 2: aviso de código sem fluxo, em repo conduzido, manda abrir o brainstorm e não cita o protheus.
  const r2 = repo();
  const a2 = rodar('aviso-fluxo.cjs', edicao(path.join(r2, 'cliente-a', 'src', 'fonte.prw')), { cfg: conduzidoCfg, cwd: r2 });
  caso('aviso de codigo sem fluxo em conduzido cita /rainforest-mind:brainstorm e nao /protheus:trabalhar',
    a2.status === 2 && a2.err.includes(BRAINSTORM) && !a2.err.includes(TRABALHAR),
    `status ${a2.status}; stderr: ${a2.err.trim()}`);

  // Negativo guardado antes do .prw existir: o Edit do .prw novo tem de apagar o negativo e responder pelo mapa.
  const r2b = repo({ prw: false });
  rodar('aviso-fluxo.cjs', edicao(path.join(r2b, 'lib', 'tela.dart')), { cfg: conduzidoCfg, cwd: r2b });
  const negativos = path.join(r2b, '.git', 'rainforest-conducao.json');
  const havia = fs.existsSync(negativos) && Object.keys(JSON.parse(fs.readFileSync(negativos, 'utf8'))).length > 0;
  caso('negativo guardado antes do .prw novo (pre-condicao)', havia, 'o negativo nao foi gravado pela primeira chamada');
  const novo = escreve(r2b, 'cliente-a/src/novo.prw');
  const a2b = rodar('aviso-fluxo.cjs', edicao(novo), { cfg: conduzidoCfg, cwd: r2b });
  caso('gravar .prw novo apaga o negativo e o aviso cita o brainstorm',
    a2b.status === 2 && a2b.err.includes(BRAINSTORM) && !a2b.err.includes(TRABALHAR),
    `status ${a2b.status}; stderr: ${a2b.err.trim()}`);

  // Shell (PostToolUse) em repo conduzido: código novo fora de fluxo avisa com o brainstorm.
  const r3 = repo();
  const sessaoShell = { session_id: 'sessao-shell-conduzido' };
  const sh1 = rodar('aviso-fluxo-shell.cjs', { ...comandoShell, ...sessaoShell }, { cfg: conduzidoCfg, cwd: r3 });
  escreve(r3, 'lib/tela.dart', 'x');
  const sh = rodar('aviso-fluxo-shell.cjs', { ...comandoShell, ...sessaoShell }, { cfg: conduzidoCfg, cwd: r3 });
  caso('aviso do shell em conduzido cita o brainstorm e nao o protheus',
    sh1.status === 0 && sh.status === 2 && sh.err.includes(BRAINSTORM) && !sh.err.includes(TRABALHAR) && sh.err.includes('lib/tela.dart'),
    `primeira chamada ${sh1.status}; segunda ${sh.status}; stderr: ${sh.err.trim()}`);

  // Pronto 4 e D18: .dart sem fluxo em repo com fluxo rainforest comum (docs/rainforest/estado, sem trilho protheus).
  const r4 = repo({ gates: false, estado: true, prw: false });
  const a4 = rodar('aviso-fluxo.cjs', edicao(path.join(r4, 'lib', 'tela.dart')), { cfg: semMapaCfg, cwd: r4 });
  caso('Edit de .dart sem fluxo gera o aviso em repo com fluxo rainforest',
    a4.status === 2 && a4.err.includes('fluxo rainforest') && a4.err.includes(BRAINSTORM),
    `status ${a4.status}; stderr: ${a4.err.trim()}`);

  // Pronto 3: abertura (SessionStart) traz a linha de precedência, e o texto conduzido cabe em 900 bytes.
  const r5 = repo();
  const s5 = forma('SessionStart', { cfg: conduzidoCfg, cwd: r5 });
  const ctx5 = s5.status === 0 ? contexto(s5.out) : '';
  const bytes5 = Buffer.byteLength(ctx5, 'utf8');
  console.log(`info: texto conduzido do SessionStart com ${bytes5} bytes (teto ${TETO_CONDUZIDO_BYTES})`);
  caso('abertura conduzida traz a linha de precedencia transcrita',
    ctx5.split('\n').includes(PRECEDENCIA), `status ${s5.status}`);
  caso('abertura conduzida cabe no teto de 900 bytes', bytes5 <= TETO_CONDUZIDO_BYTES, `${bytes5} bytes`);

  // Vizinho: SubagentStart em repo conduzido não leva a linha.
  const sub = forma('SubagentStart', { cfg: conduzidoCfg, cwd: r5 });
  caso('SubagentStart do forma-gates em conduzido nao leva a linha',
    sub.status === 0 && sub.out.includes('- Commit:') && !sub.out.includes('quem conduz'), `status ${sub.status}`);

  // Vizinho: forma-gates fora de git sai exit 0 com a forma de hoje.
  const foraGit = pasta('nao-git');
  const f = forma('SessionStart', { cfg: conduzidoCfg, cwd: foraGit });
  caso('forma-gates fora de git sai 0 sem a linha de precedencia',
    f.status === 0 && f.out.includes('- Merge:') && f.out.includes('- PR:') && !f.out.includes('quem conduz'),
    `status ${f.status}`);

  // Vizinho: repositório protheus sem mapa segue recusando o executor e citando o protheus.
  const r6 = repo();
  const p6 = rodar('portaria.cjs', despachoExecutor, { cfg: semMapaCfg, cwd: r6 });
  caso('repo protheus sem mapa: portaria segue recusando o executor com /protheus:implement',
    p6.status === 2 && p6.err.includes('/protheus:implement'),
    `status ${p6.status}; stderr: ${p6.err.trim()}`);

  // Vizinho: repositório protheus sem mapa: o aviso segue citando /protheus:trabalhar.
  const a7 = rodar('aviso-fluxo.cjs', edicao(path.join(r6, 'cliente-a', 'src', 'fonte.prw')), { cfg: semMapaCfg, cwd: r6 });
  caso('repo protheus sem mapa: aviso segue citando /protheus:trabalhar',
    a7.status === 2 && a7.err.includes(TRABALHAR) && !a7.err.includes(BRAINSTORM),
    `status ${a7.status}; stderr: ${a7.err.trim()}`);

  // Vizinho: fluxo: false vence o mapa: o repo segue protheus, com o aviso citando /protheus:trabalhar.
  const r8 = repo({ fluxoFalse: true });
  const a8 = rodar('aviso-fluxo.cjs', edicao(path.join(r8, 'cliente-a', 'src', 'fonte.prw')), { cfg: conduzidoCfg, cwd: r8 });
  const s8 = forma('SessionStart', { cfg: conduzidoCfg, cwd: r8 });
  caso('fluxo false em repo com mapa: aviso cita /protheus:trabalhar e a abertura nao leva a linha',
    a8.status === 2 && a8.err.includes(TRABALHAR) && !a8.err.includes(BRAINSTORM) && !s8.out.includes('quem conduz'),
    `status ${a8.status}; stderr: ${a8.err.trim()}`);

  // Vizinho: repo sem fluxo nenhum com .dart fica em silencio.
  const r9 = repo({ gates: false, prw: false });
  const a9 = rodar('aviso-fluxo.cjs', edicao(path.join(r9, 'lib', 'tela.dart')), { cfg: semMapaCfg, cwd: r9 });
  caso('repo sem fluxo nenhum com .dart fica em silencio', a9.status === 0 && a9.err === '', `status ${a9.status}; stderr: ${a9.err.trim()}`);
}

main();
console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
