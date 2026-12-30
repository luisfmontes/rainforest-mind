#!/usr/bin/env node
// @categoria: bateria
/**
 * Bateria do estado local achado a partir do worktree da tarefa (D16 do design
 * docs/rainforest/design/2026-12-26-rainforest-conduz-protheus.md).
 *
 * Monta repositórios git de mentira em que `docs/rainforest/` é ignorado (info/exclude) e o estado
 * só existe no worktree da sessão. Mede o `resolver` no próprio processo, contando os
 * `git worktree list` que ele abre, e os hooks reais (veredito-revisor e portaria) por payload.
 * Tudo numa caixa temporária apagada ao sair; CLAUDE_CONFIG_DIR, USERPROFILE e HOME apontam para dentro dela.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');

const HOOKS = __dirname;
const TIMEOUT_MS = 60000;

const caixa = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'estado-ignorado-')));
process.on('exit', () => fs.rmSync(caixa, { recursive: true, force: true, maxRetries: 5 }));

const home = path.join(caixa, 'home');
const cfg = path.join(home, '.claude');
fs.mkdirSync(cfg, { recursive: true });
Object.assign(process.env, {
  HOME: home,
  USERPROFILE: home,
  CLAUDE_CONFIG_DIR: cfg,
  RFM_ROOT: path.join(caixa, 'dados'),
});
delete process.env.RFM_ESTADO_ROOT;
delete process.env.CLAUDE_PROJECT_DIR;
delete process.env.RAINFOREST_GATE_OFF;

// Embrulha o execFileSync ANTES do require da lib, que o desestrutura na carga.
const execOriginal = childProcess.execFileSync;
let listagens = 0;
let listagemFalha = false;
childProcess.execFileSync = function (arquivo, args, opcoes) {
  if (Array.isArray(args) && args.includes('worktree') && args.includes('list')) {
    listagens++;
    if (listagemFalha) throw new Error('git worktree list de mentira falhou');
  }
  return execOriginal.apply(this, arguments);
};
const { resolver } = require('./lib/estagio-ativo.cjs');
const { LINHA_EXCLUDE } = require('../scripts/estado.cjs');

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

// Roda o resolver contando as listagens; exceção vira resultado visível, não derruba a bateria.
function medir(cwd) {
  const antes = listagens;
  let r;
  try {
    r = resolver({ cwd });
  } catch (e) {
    r = `lançou: ${e.message}`;
  }
  return { r, listou: listagens - antes, txt: `${JSON.stringify(r)} com ${listagens - antes} listagem(ns)` };
}
const eh = (r, slug, estagio) => Boolean(r) && r.slug === slug && r.estagio === estagio;

function git(cwd, args) {
  const r = childProcess.spawnSync('git', args, { cwd, encoding: 'utf8', timeout: TIMEOUT_MS, windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} falhou: ${r.stderr}`);
  return r.stdout;
}

function escreve(base, rel, conteudo) {
  const arq = path.join(base, ...rel.split('/'));
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, conteudo);
  return arq;
}

let seq = 0;
function repo({ ignorado = true } = {}) {
  const r = path.join(caixa, `repo-${++seq}`);
  fs.mkdirSync(r, { recursive: true });
  git(r, ['init', '-q']);
  git(r, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  git(r, ['config', 'user.email', 'teste']);
  git(r, ['config', 'user.name', 'teste']);
  git(r, ['config', 'commit.gpgsign', 'false']);
  if (ignorado) escreve(r, '.git/info/exclude', `${LINHA_EXCLUDE}\n`);
  escreve(r, 'README', 'test\n');
  git(r, ['add', '.']);
  git(r, ['commit', '-q', '-m', 'initial']);
  return r;
}

// Worktree linkado irmão do repositório; `branch` null deixa o HEAD solto.
function arvore(r, rel, branch) {
  const dir = path.join(`${r}-wt`, ...rel.split('/'));
  git(r, ['worktree', 'add', '-q', ...(branch ? ['-b', branch] : ['--detach']), dir]);
  return dir;
}

// Estado com o primeiro estágio aberto em `estagio`.
function estado(dir, slug, estagio = 'executar') {
  const ordem = ['design', 'plano', 'executar', 'revisar', 'verificar', 'fechar'];
  const corpo = { slug, titulo: slug, criado_em: '2026-12-27', arqueologia: { status: 'dispensada' } };
  ordem.forEach((e, i) => {
    corpo[e] = { status: i < ordem.indexOf(estagio) ? (e === 'design' ? 'aprovado' : 'ok') : 'pendente' };
  });
  corpo.revisar.vereditos = [];
  return escreve(dir, `docs/rainforest/estado/${slug}.json`, JSON.stringify(corpo));
}

function hook(nome, payload, cwd) {
  const res = childProcess.spawnSync(process.execPath, [path.join(HOOKS, nome)], {
    input: JSON.stringify({ session_id: 'sess-caixa', cwd, ...payload }),
    encoding: 'utf8',
    cwd,
    timeout: TIMEOUT_MS,
    windowsHide: true,
  });
  return { status: res.status, err: res.stderr || '', out: res.stdout || '' };
}

function transcritoDoRevisor(slug, agente) {
  const base = `projects/p/sess-caixa/subagents/agent-${agente}`;
  const linhas = [
    { type: 'user', isSidechain: true, message: { role: 'user', content: `Slug: ${slug}\nRevise o diff.` } },
    { type: 'assistant', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'Sem achado.\nVEREDITO: ok' }] } },
  ];
  escreve(cfg, `${base}.meta.json`, JSON.stringify({ agentType: 'rainforest-mind:revisor' }));
  return escreve(cfg, `${base}.jsonl`, linhas.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

function main() {
  // #871: a fixture tem de exercer a forma que o iniciar grava de verdade.
  const excluido = fs.readFileSync(path.join(repo(), '.git', 'info', 'exclude'), 'utf8').split(/\r?\n/);
  caso('o exclude da bateria e a linha que o iniciar grava',
    Boolean(LINHA_EXCLUDE) && excluido.includes(LINHA_EXCLUDE), `${LINHA_EXCLUDE} em ${JSON.stringify(excluido)}`);

  // --- Pronto quando: sessão com o estado, tarefa sem ele.
  const r1 = repo();
  const sessao = arvore(r1, 'sessao', 'fluxo/saldo-lote');
  const arquivoSessao = estado(sessao, 'saldo-lote');
  const tarefa = arvore(r1, 'tarefa', 'fluxo/saldo-lote-t1');

  const naSessao = medir(sessao);
  const naTarefa = medir(tarefa);
  caso('worktree da tarefa sem estado acha o da sessao',
    eh(naSessao.r, 'saldo-lote', 'executar') && eh(naTarefa.r, 'saldo-lote', 'executar'),
    `sessão ${naSessao.txt}; tarefa ${naTarefa.txt}`);
  caso('sessao com a pasta nao procura fora (a portaria nao muda)', naSessao.listou === 0, naSessao.txt);
  caso('a busca fora do cwd e uma listagem so', naTarefa.listou === 1, naTarefa.txt);

  // O controle (pasta própria, sem fluxo da branch) prova que o exit 0 depende do estágio lido.
  const despachar = (cwd) => hook('portaria.cjs', {
    hook_event_name: 'PreToolUse',
    tool_name: 'Agent',
    tool_input: { subagent_type: 'rainforest-mind:executor', prompt: 'Tarefa de teste.', isolation: 'worktree' },
  }, cwd);
  const controle = arvore(r1, 'controle', 'fluxo/sem-fluxo');
  estado(controle, 'outro');
  const despacho = despachar(sessao);
  const recusado = despachar(controle);
  caso('portaria deixa passar o despacho feito do worktree da sessao',
    despacho.status === 0 && recusado.status === 2 && recusado.err.includes('fora-de-fluxo'),
    `sessão ${despacho.status} ${despacho.err.trim()}; controle ${recusado.status} ${recusado.err.trim()}`);

  // O teto lê plano e estado onde o fluxo mora: do worktree da tarefa ele conta, não nega.
  const teto = hook('gate-teto-despachos.cjs', {
    hook_event_name: 'PreToolUse',
    tool_name: 'Agent',
    tool_input: { subagent_type: 'rainforest-mind:executor', prompt: 'Tarefa de teste.', isolation: 'worktree' },
  }, tarefa);
  const contador = path.join(process.env.RFM_ROOT, 'fluxos', 'saldo-lote', 'despachos.json');
  caso('teto de despachos chamado do worktree da tarefa conta no fluxo da sessao',
    teto.status === 0 && naTarefa.r.raiz === path.normalize(sessao)
      && fs.existsSync(contador) && JSON.parse(fs.readFileSync(contador, 'utf8')).total === 1,
    `status ${teto.status} ${teto.err.trim()}; raiz ${naTarefa.r && naTarefa.r.raiz}`);

  // Payload SubagentStop com cwd no worktree da tarefa; o estado se lê do arquivo da sessão.
  estado(sessao, 'saldo-lote', 'revisar');
  const agente = 'agente-revisor-1';
  const parada = hook('veredito-revisor.cjs', {
    hook_event_name: 'SubagentStop',
    agent_type: 'rainforest-mind:revisor',
    agent_id: agente,
    agent_transcript_path: transcritoDoRevisor('saldo-lote', agente),
    stop_hook_active: false,
    last_assistant_message: 'Sem achado.\nVEREDITO: ok',
  }, tarefa);
  const gravado = JSON.parse(fs.readFileSync(arquivoSessao, 'utf8')).revisar.vereditos;
  caso('SubagentStop no worktree da tarefa grava o veredito no estado da sessao',
    parada.status === 0 && gravado.length === 1 && gravado[0].agente_id === agente && gravado[0].veredito === 'ok'
      && !fs.existsSync(path.join(tarefa, 'docs', 'rainforest', 'estado')),
    `status ${parada.status}; vereditos ${JSON.stringify(gravado)}; saída ${parada.out.trim()}; stderr: ${parada.err.trim()}`);

  // --- Falha do git: null, sem lançar.
  listagemFalha = true;
  const comFalha = medir(tarefa);
  listagemFalha = false;
  caso('git worktree list que falha devolve null sem lancar', comFalha.r === null && comFalha.listou === 1, comFalha.txt);

  // --- Branch de agente não casa com slug nenhum.
  const deAgente = arvore(r1, 'agente-solto', 'worktree-agent-a1b2c3');
  const solto = medir(deAgente);
  caso('branch worktree-agent segue sem estagio', solto.r === null, solto.txt);

  // --- Só o worktree linkado procura fora.
  const principal = medir(r1);
  caso('checkout principal sem a pasta nao abre processo de listagem',
    principal.r === null && principal.listou === 0, principal.txt);
  const comPasta = arvore(r1, 'outra-pasta', 'fluxo/saldo-lote-t2');
  estado(comPasta, 'sem-relacao');
  const dono = medir(comPasta);
  // A3 (era: "segue null sem procurar fora"): pasta propria sem o slug da branch agora procura fora.
  caso('worktree com a pasta propria e sem o slug procura fora e acha o da sessao (A3)',
    eh(dono.r, 'saldo-lote', 'revisar') && dono.listou === 1, dono.txt);

  // --- Estado versionado: o cwd já tem a pasta e vale a cópia dele.
  const r2 = repo({ ignorado: false });
  estado(r2, 'saldo-lote', 'plano');
  git(r2, ['add', '.']);
  git(r2, ['commit', '-q', '-m', 'estado']);
  const versionado = arvore(r2, 'tarefa', 'fluxo/saldo-lote-t1');
  estado(arvore(r2, 'sessao', 'fluxo/saldo-lote'), 'saldo-lote', 'revisar');
  const v = medir(versionado);
  caso('estado versionado vale o do cwd e nada e procurado fora',
    eh(v.r, 'saldo-lote', 'plano') && v.listou === 0, v.txt);

  // --- Dois fluxos parecidos abertos: o que não casa vem primeiro na listagem.
  const r3 = repo();
  estado(arvore(r3, 'a-saldo', 'fluxo/saldo'), 'saldo', 'plano');
  estado(arvore(r3, 'b-saldo-lote', 'fluxo/saldo-lote'), 'saldo-lote', 'executar');
  const t3 = medir(arvore(r3, 'c-tarefa', 'fluxo/saldo-lote-t1'));
  caso('dois worktrees com fluxos diferentes: vale o do slug que casa, nao o primeiro',
    eh(t3.r, 'saldo-lote', 'executar'), t3.txt);
  const t3b = medir(arvore(r3, 'd-tarefa', 'fluxo/saldo-t1'));
  caso('slug parecido mais curto casa so com o fluxo dele', eh(t3b.r, 'saldo', 'plano'), t3b.txt);

  // --- Mais de um worktree com o slug: null.
  const r4 = repo();
  estado(arvore(r4, 'sessao', 'fluxo/saldo-lote'), 'saldo-lote');
  estado(arvore(r4, 'copia', 'outra-branch'), 'saldo-lote');
  const t4 = medir(arvore(r4, 'tarefa', 'fluxo/saldo-lote-t1'));
  caso('dois worktrees com o mesmo slug devolvem null', t4.r === null && t4.listou === 1, t4.txt);

  // --- Worktree de agente, solto ou apagado do disco não é candidato.
  const r5 = repo();
  estado(arvore(r5, '.claude/worktrees/agent-abc', 'worktree-agent-abc'), 'saldo-lote', 'plano');
  const tarefa5 = arvore(r5, 'tarefa', 'fluxo/saldo-lote-t1');
  const soAgente = medir(tarefa5);
  caso('estado so em worktree de agente nao conta', soAgente.r === null, soAgente.txt);
  estado(arvore(r5, 'solto', null), 'saldo-lote', 'plano');
  const soSolto = medir(tarefa5);
  caso('estado so em worktree com HEAD solto nao conta', soSolto.r === null, soSolto.txt);
  const apagado = arvore(r5, 'apagado', 'fluxo/apagado');
  fs.rmSync(apagado, { recursive: true, force: true, maxRetries: 5 });
  estado(arvore(r5, 'sessao', 'fluxo/saldo-lote'), 'saldo-lote', 'executar');
  const comSobras = medir(tarefa5);
  caso('agente, HEAD solto e worktree apagado sao pulados e a sessao vale',
    eh(comSobras.r, 'saldo-lote', 'executar'), comSobras.txt);

  // --- A3: pasta local ignorada com estado de outro slug. O do outro worktree volta a ser achado.
  const r6 = repo();
  estado(arvore(r6, 'sessao', 'fluxo/saldo-lote'), 'saldo-lote', 'executar');
  const tarefa6 = arvore(r6, 'tarefa', 'fluxo/saldo-lote-t1');
  estado(tarefa6, 'saldo', 'plano'); // estado local de outro slug, como o piloto deixa
  const a3 = medir(tarefa6);
  caso('A3 pasta local com estado de outro slug acha o da sessao (info/exclude ignora docs/rainforest)',
    eh(a3.r, 'saldo-lote', 'executar') && a3.listou === 1, a3.txt);

  // Mesmo cenário sem a linha no info/exclude: segue como antes (a pasta local vale e nada e procurado).
  const r7 = repo({ ignorado: false });
  estado(arvore(r7, 'sessao', 'fluxo/saldo-lote'), 'saldo-lote', 'executar');
  const tarefa7 = arvore(r7, 'tarefa', 'fluxo/saldo-lote-t1');
  estado(tarefa7, 'saldo', 'plano');
  const a3b = medir(tarefa7);
  caso('A3 sem a linha no info/exclude a pasta local segue sem busca fora', a3b.r === null && a3b.listou === 0, a3b.txt);

  // Arquivo local que casa com a branch vence o do outro worktree.
  const r8 = repo();
  estado(arvore(r8, 'sessao', 'fluxo/saldo-lote'), 'saldo-lote', 'revisar');
  const tarefa8 = arvore(r8, 'tarefa', 'fluxo/saldo-lote-t1');
  estado(tarefa8, 'saldo-lote', 'plano');
  const a3c = medir(tarefa8);
  caso('A3 arquivo local que casa com a branch vence o do outro worktree',
    eh(a3c.r, 'saldo-lote', 'plano') && a3c.r.raiz === undefined && a3c.listou === 0, a3c.txt);
}

try {
  main();
} catch (e) {
  caso('bateria sem excecao', false, e.stack);
}
console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
