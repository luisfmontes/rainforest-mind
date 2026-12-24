#!/usr/bin/env node
/**
 * Bateria do hooks/aviso-orquestrador.cjs (tarefa 3 do plano 2026-12-21-orquestrador-despacha).
 *
 * Transcritos sintéticos em caixa fora do repo, no formato que o Claude Code grava: uma linha
 * por bloco de conteúdo, message.id repetido por mensagem, origin nos pedidos, isMeta nos
 * lembretes e usage em toda linha de assistente. Todo caso roda o hook real em processo filho.
 *
 * A seção `real` roda o hook contra os 3 transcritos mais recentes de projects/ e não conta
 * como ok quando não há transcritos.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const hookPath = path.join(__dirname, 'aviso-orquestrador.cjs');
const hooksJsonPath = path.join(__dirname, 'hooks.json');

let ok = 0;
let falhas = 0;

function checa(nome, fn) {
  try {
    fn();
    console.log(`  ok   ${nome}`);
    ok++;
  } catch (e) {
    console.error(`  FALHA ${nome}: ${e.message}`);
    falhas++;
  }
}

function assert(condicao, msg) {
  if (!condicao) throw new Error(msg);
}

const caixa = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-aviso-orquestrador-'));
const raizDados = path.join(caixa, 'dados');
const projeto = path.join(caixa, 'projeto');
fs.mkdirSync(raizDados, { recursive: true });
fs.mkdirSync(projeto, { recursive: true });

let seq = 0;
const novoId = () => `m${++seq}`;
const U = 250000;

function assist(id, bloco, uso = U, extra) {
  const linha = {
    type: 'assistant',
    isSidechain: false,
    uuid: novoId(),
    message: {
      id,
      role: 'assistant',
      content: [bloco],
      usage: { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: uso - 3, output_tokens: 5 },
    },
  };
  return extra ? { ...linha, ...extra } : linha;
}

const toolUse = (nome) => ({ type: 'tool_use', id: novoId(), name: nome, input: {} });
const resultado = () => ({
  type: 'user',
  isSidechain: false,
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] },
});
const humano = (texto) => ({ type: 'user', isSidechain: false, origin: { kind: 'human' }, message: { role: 'user', content: texto } });
const notificacao = () => ({
  type: 'user',
  isSidechain: false,
  origin: { kind: 'task-notification' },
  message: { role: 'user', content: '<task-notification> tarefa concluida' },
});
const lembrete = () => ({
  type: 'user',
  isSidechain: false,
  isMeta: true,
  message: { role: 'user', content: '<system-reminder> lembrete do sistema' },
});

// n mensagens: thinking, depois `blocosPorMensagem` tool_use de Read, e um tool_result.
function lote(n, uso = U, blocosPorMensagem = 1) {
  const linhas = [];
  for (let i = 0; i < n; i++) {
    const id = novoId();
    linhas.push(assist(id, { type: 'thinking', thinking: 'pensando' }, uso));
    for (let b = 0; b < blocosPorMensagem; b++) linhas.push(assist(id, toolUse('Read'), uso));
    linhas.push(resultado());
  }
  return linhas;
}

const agente = () => [assist(novoId(), toolUse('Agent'), U), resultado()];
const readEAgente = () => {
  const id = novoId();
  return [assist(id, toolUse('Read'), U), assist(id, toolUse('Agent'), U), resultado()];
};
const comImagem = () => ({
  type: 'user',
  isSidechain: false,
  origin: { kind: 'human' },
  message: { role: 'user', content: [{ type: 'text', text: 'x' }, { type: 'image', source: {} }] },
});
const naFila = (kind, texto, extra) => ({
  type: 'attachment',
  isSidechain: false,
  attachment: { type: 'queued_command', prompt: texto, commandMode: 'prompt', origin: { kind }, ...extra },
});
const semOrigem = (texto, extra) => ({ type: 'user', isSidechain: false, message: { role: 'user', content: texto }, ...extra });
const grande = () => ({
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ç'.repeat(2048) }] },
});

let nTrans = 0;
function transcrito(linhas) {
  const p = path.join(caixa, `t${++nTrans}.jsonl`);
  fs.writeFileSync(p, linhas.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
  return p;
}

function pastaComConfig(nome, cfg) {
  const p = path.join(caixa, nome);
  fs.mkdirSync(path.join(p, '.rainforest'), { recursive: true });
  if (cfg !== undefined) fs.writeFileSync(path.join(p, '.rainforest', 'config.json'), cfg);
  return p;
}

function payloadDe(transcritoPath, extra = {}, tool = 'Read') {
  return {
    hook_event_name: 'PostToolBatch',
    session_id: 's',
    transcript_path: transcritoPath,
    cwd: projeto,
    tool_calls: [{ tool_name: tool, tool_use_id: 't', tool_input: {}, tool_response: 'x' }],
    ...extra,
  };
}

function roda(payload) {
  const env = { ...process.env, RFM_ROOT: raizDados };
  delete env.RAINFOREST_GATE_OFF;
  const input = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return spawnSync(process.execPath, [hookPath], {
    input,
    encoding: 'utf8',
    env,
    timeout: 30000,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function nada(r) {
  assert(r.status === 0, `exit ${r.status} (stderr: ${r.stderr})`);
  assert(r.stdout === '', `não devia avisar, veio: ${r.stdout}`);
  assert(r.stderr === '', `stderr: ${r.stderr}`);
}

function aviso(r, ...trechos) {
  assert(r.status === 0, `exit ${r.status} (stderr: ${r.stderr})`);
  assert(r.stderr === '', `stderr: ${r.stderr}`);
  const linhas = r.stdout.split('\n').filter((l) => l !== '');
  assert(linhas.length === 1, `esperava uma linha, veio ${linhas.length}: ${r.stdout}`);
  const j = JSON.parse(linhas[0]);
  assert(j.hookSpecificOutput && j.hookSpecificOutput.hookEventName === 'PostToolBatch', `hookEventName: ${linhas[0]}`);
  assert(!('decision' in j), 'a saída traz decision');
  const ctx = j.hookSpecificOutput.additionalContext;
  assert(typeof ctx === 'string', 'additionalContext não é string');
  for (const t of trechos) assert(ctx.includes(t), `falta "${t}" em: ${ctx}`);
  return ctx;
}

const humanoAb = humano('x');

checa('dez chamadas seguidas com 250 mil de contexto: nada', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(10)]))));
});

checa('onze chamadas com 250 mil: uma linha JSON com o aviso', () => {
  const linhas = [humanoAb, ...lote(11)];
  const ctx = aviso(
    roda(payloadDe(transcrito(linhas))),
    '11 chamadas seguidas',
    '250 mil tokens de contexto',
    'cerca de 25 mil tokens novos',
    'Explore',
    'rainforest-mind:executor',
    'uma ou duas chamadas',
  );
  assert(!ctx.includes('/compact'), 'o aviso cita /compact');
  assert(!/pare|compacte/.test(ctx), 'o aviso manda parar ou compactar');
  assert(linhas.filter((l) => JSON.stringify(l).includes('"tool_result"')).length >= 11, 'menos de 11 linhas tool_result');
});

checa('contexto 119999 não avisa e 120000 avisa', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11, 119999)]))));
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(11, 120000)]))), '11 chamadas seguidas');
});

checa('chamadas paralelas na mesma mensagem contam uma', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(10, U, 3)]))));
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(11, U, 3)]))), '11 chamadas seguidas');
});

checa('code mode: as chamadas de dentro do script não entram na conta do aviso', () => {
  const script = () => {
    const linhas = [assist(novoId(), toolUse('REPL'), U)];
    for (let i = 0; i < 6; i++) {
      const linha = assist(novoId(), { type: 'tool_use', id: `repl_${novoId()}`, name: 'Bash', input: {} }, U, { isVirtual: true });
      linha.message.usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }; // como no transcrito real
      linhas.push(linha);
    }
    return [...linhas, resultado()];
  };
  const scripts = (n) => {
    const linhas = [humanoAb];
    for (let i = 0; i < n; i++) linhas.push(...script());
    return linhas;
  };
  // 6 chamadas por script: contando as de dentro, 3 scripts dariam 21 (avisaria) e 11 dariam 77 (calaria).
  nada(roda(payloadDe(transcrito(scripts(3)), {}, 'REPL')));
  nada(roda(payloadDe(transcrito(scripts(10)), {}, 'REPL')));
  aviso(roda(payloadDe(transcrito(scripts(11)), {}, 'REPL')), 'aviso: 11 chamadas seguidas');
});

checa('thinking e texto antes do tool_use não viram chamada própria', () => {
  const linhas = [humanoAb];
  for (let i = 0; i < 11; i++) {
    const id = novoId();
    linhas.push(assist(id, { type: 'thinking', thinking: 't' }, U));
    linhas.push(assist(id, { type: 'text', text: 'x' }, U));
    linhas.push(assist(id, toolUse('Read'), U));
    linhas.push(resultado());
  }
  aviso(roda(payloadDe(transcrito(linhas))), '11 chamadas seguidas');
});

checa('despacho de Agent no histórico zera', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(15), ...agente(), ...lote(5)]))));
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(15), ...agente(), ...lote(11)]))), '11 chamadas seguidas');
});

checa('mensagem com Agent e Read em paralelo sai da conta inteira', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11), ...readEAgente()]))));
  const trocada = () => {
    const id = novoId();
    return [assist(id, toolUse('Agent'), U), assist(id, toolUse('Read'), U), resultado()];
  };
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11), ...trocada(), ...lote(10)]))));
});

checa('Agent ou Task no lote do payload: nada mesmo com 20 chamadas', () => {
  const linhas = [humanoAb, ...lote(20)];
  nada(roda(payloadDe(transcrito(linhas), {}, 'Agent')));
  nada(roda(payloadDe(transcrito(linhas), {}, 'Task')));
});

checa('pedido novo do usuário zera', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(15), humano('outro pedido'), ...lote(3)]))));
});

checa('pedido com imagem (array text e image) zera', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(15), comImagem(), ...lote(3)]))));
});

checa('comando de barra (origin plugin, command-name) zera', () => {
  nada(roda(payloadDe(transcrito([
    humanoAb, ...lote(15),
    semOrigem('<command-name>/x</command-name>', { origin: { kind: 'plugin' } }),
    ...lote(3),
  ]))));
});

checa('recado de plugin sem command-name não zera', () => {
  aviso(roda(payloadDe(transcrito([
    humanoAb, ...lote(6),
    semOrigem('The plugin sent a message', { origin: { kind: 'plugin' } }),
    ...lote(5),
  ]))), '11 chamadas seguidas');
});

checa('resumo de compactação (sem origin) zera', () => {
  nada(roda(payloadDe(transcrito([
    humanoAb, ...lote(15),
    semOrigem('This session is being continued from a previous conversation', { isCompactSummary: true }),
    ...lote(3),
  ]))));
});

checa('notificação de tarefa não zera', () => {
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(6), notificacao(), ...lote(5)]))), '11 chamadas seguidas');
});

checa('lembrete do sistema não zera', () => {
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(6), lembrete(), ...lote(5)]))), '11 chamadas seguidas');
  aviso(roda(payloadDe(transcrito([
    humanoAb, ...lote(6),
    semOrigem('<system-reminder> sem isMeta'),
    ...lote(5),
  ]))), '11 chamadas seguidas');
});

checa('pedido digitado no meio do turno (fila) zera', () => {
  const na = naFila('human', 'agora faz outra coisa', { humanTurn: true });
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(6), na, ...lote(5)]))));
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(6), na, ...lote(11)]))), '11 chamadas seguidas');
});

checa('fila sem pedido humano não zera: notificação de tarefa, outra sessão e meta', () => {
  for (const fila of [
    naFila('task-notification', '<task-notification> x', { commandMode: 'task-notification' }),
    naFila('peer', 'recado de outra sessão', { isMeta: true }),
    naFila('human', 'x', { isMeta: true }),
  ]) aviso(roda(payloadDe(transcrito([humanoAb, ...lote(6), fila, ...lote(5)]))), '11 chamadas seguidas');
});

checa('registro meta sem prefixo de lembrete não zera', () => {
  aviso(roda(payloadDe(transcrito([
    humanoAb, ...lote(6), semOrigem('aviso do harness', { isMeta: true }), ...lote(5),
  ]))), '11 chamadas seguidas');
});

checa('sidechain não conta', () => {
  const side = [];
  for (let i = 0; i < 11; i++) side.push(assist(novoId(), toolUse('Read'), U, { isSidechain: true }));
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(5), ...side]))));
  // 5 + 6 = 11 cai na grade do aviso: só fica calado porque sidechain não entra na conta.
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(5), ...side.slice(0, 6)]))));
  // O pedido que abre um subagente também é linha `user`, e não zera a conta da janela principal.
  aviso(roda(payloadDe(transcrito([
    humanoAb, ...lote(6), semOrigem('briefing do subagente', { isSidechain: true }), ...lote(5),
  ]))), '11 chamadas seguidas');
});

checa('subagente (agent_id no payload) não avisa', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11)]), { agent_id: 'a1' })));
});

checa('repete a cada 10: 20 nada, 21 avisa, 22 nada, 31 avisa', () => {
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(20)]))));
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(21)]))), '21 chamadas seguidas');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(22)]))));
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(31)]))), '31 chamadas seguidas');
});

checa('com limite 5 repete a cada 5: 7 nada, 11 avisa', () => {
  const cinco = pastaComConfig('p-cinco-grade', '{"orquestrador-chamadas":5}');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(7)]), { cwd: cinco })));
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(11)]), { cwd: cinco })), '11 chamadas seguidas');
});

checa('chave orquestrador-chamadas: 0 desliga, 5 muda o limite, inválida cai no padrão', () => {
  const zero = pastaComConfig('p-zero', '{"orquestrador-chamadas":0}');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(30)]), { cwd: zero })));
  const cinco = pastaComConfig('p-cinco', '{"orquestrador-chamadas":5}');
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(6)]), { cwd: cinco })), '6 chamadas seguidas');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(5)]), { cwd: cinco })));
  const invalida = pastaComConfig('p-invalida', '{"orquestrador-chamadas":"muitas"}');
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(11)]), { cwd: invalida })), '11 chamadas seguidas');
});

checa('chave orquestrador-contexto-tokens: 300000 e 0 seguram, 100000 vale', () => {
  const alto = pastaComConfig('p-alto', '{"orquestrador-contexto-tokens":300000}');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11)]), { cwd: alto })));
  const zero = pastaComConfig('p-ctx-zero', '{"orquestrador-contexto-tokens":0}');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11)]), { cwd: zero })));
  const baixo = pastaComConfig('p-baixo', '{"orquestrador-contexto-tokens":100000}');
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(11, 100000)]), { cwd: baixo })), '11 chamadas seguidas');
});

checa('falha calada: stdin vazio, stdin cortado, sem transcript_path, arquivo inexistente, vazio, sem cwd, sem usage', () => {
  const calados = [
    roda(''),
    roda('{'),
    roda({ hook_event_name: 'PostToolBatch', session_id: 's', cwd: projeto, tool_calls: [] }),
    roda(payloadDe(path.join(caixa, 'nao-existe.jsonl'))),
    roda(payloadDe(transcrito([]))),
    roda({ hook_event_name: 'PostToolBatch', session_id: 's', transcript_path: transcrito([humanoAb, ...lote(11)]), tool_calls: [] }),
    roda(payloadDe(transcrito([
      humanoAb,
      ...lote(11).map((l) => (l.message ? { ...l, message: { ...l.message, usage: undefined } } : l)),
    ]))),
  ];
  for (const r of calados) nada(r);
});

checa('linha corrompida no meio do transcrito não derruba a conta', () => {
  aviso(roda(payloadDe(transcrito([
    humanoAb, ...lote(5),
    '{"type":"assistant"',
    'nao e json',
    ...lote(6),
  ]))), '11 chamadas seguidas');
});

checa('sem message.id vale o uuid da linha', () => {
  const linhas = [humanoAb];
  for (let i = 0; i < 11; i++) {
    const l = assist(novoId(), toolUse('Read'), U);
    delete l.message.id;
    linhas.push(l, resultado());
  }
  aviso(roda(payloadDe(transcrito(linhas))), '11 chamadas seguidas');
});

checa('transcrito de 12 MiB com a sequência fora dos 4 MiB do fim: nada', () => {
  const linhas = [humanoAb, ...lote(11)];
  for (let i = 0; i < 3000; i++) linhas.push(grande());
  nada(roda(payloadDe(transcrito(linhas))));
});

checa('transcrito de 12 MiB com a sequência no fim avisa', () => {
  const linhas = [];
  for (let i = 0; i < 3000; i++) linhas.push(grande());
  linhas.push(humanoAb, ...lote(11));
  aviso(roda(payloadDe(transcrito(linhas))), '11 chamadas seguidas');
});

checa('linha maior que o bloco de leitura não parte a conta', () => {
  const enorme = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ç'.repeat(400000) }] } };
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(6), enorme, ...lote(5)]))), '11 chamadas seguidas');
});

// Recusa que o gate grava no transcrito (hooks/lib/sequencia-orquestrador.cjs, MARCA_RECUSA).
const recusaDoGate = () => ({
  isSidechain: false,
  type: 'user',
  message: {
    role: 'user',
    content: [{
      type: 'tool_result',
      content: 'PreToolUse:Bash hook error: [node "C:\\Users\\X\\.claude\\plugins\\cache\\rainforest-mind\\rainforest-mind\\2.43.0/hooks/gate-orquestrador.cjs"]: trava do orquestrador: 10 chamadas seguidas sem despachar agente, com 126 mil tokens de contexto.',
      is_error: true,
      tool_use_id: 'toolu_x',
    }],
  },
});

checa('recusa do gate na sequência cala o aviso da 11ª chamada', () => {
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(11)]))), '11 chamadas seguidas');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11), recusaDoGate()]))));
});

checa('recusa só no payload cala o aviso da 11ª chamada', () => {
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(11)]))), '11 chamadas seguidas');
  nada(roda(payloadDe(transcrito([humanoAb, ...lote(11)]), {
    tool_calls: [{ tool_name: 'Bash', tool_use_id: 't', tool_input: {}, tool_response: 'trava do orquestrador: 10 chamadas seguidas' }],
  })));
});

checa('depois da recusa, o aviso da 21ª chamada continua', () => {
  aviso(roda(payloadDe(transcrito([humanoAb, ...lote(10), recusaDoGate(), ...lote(11)]))), '21 chamadas seguidas');
});

checa('registro em hooks.json: PostToolBatch com um bloco sem matcher; PostToolUse com 2', () => {
  const h = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf8')).hooks;
  const b = h.PostToolBatch;
  assert(Array.isArray(b) && b.length === 1, `PostToolBatch com ${b && b.length} blocos`);
  assert(!('matcher' in b[0]), 'PostToolBatch com matcher');
  const hs = b[0].hooks;
  assert(hs.length === 1 && hs[0].command.includes('aviso-orquestrador.cjs') && hs[0].timeout === 5, `hook: ${JSON.stringify(hs)}`);
  assert(h.PostToolUse.length === 2, `PostToolUse com ${h.PostToolUse.length} blocos`);
});

// Seção real: os 3 transcritos mais recentes de projects/*/ (só leitura, sem conteúdo impresso).
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const projetos = path.join(configDir, 'projects');
let reais = [];
if (fs.existsSync(projetos)) {
  for (const pasta of fs.readdirSync(projetos)) {
    const dir = path.join(projetos, pasta);
    let nomes = [];
    try { nomes = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of nomes) {
      const p = path.join(dir, f);
      reais.push({ p, m: fs.statSync(p).mtimeMs });
    }
  }
}
reais = reais.sort((a, b) => b.m - a.m).slice(0, 3);

if (reais.length === 0) {
  console.log('real: pulada, 0 transcritos');
} else {
  checa(`real: ${reais.length} transcritos`, () => {
    for (const t of reais) {
      const r = roda(payloadDe(t.p));
      assert(r.status === 0, `exit ${r.status} num transcrito real (stderr: ${r.stderr})`);
      assert(r.stderr === '', 'stderr num transcrito real');
      const s = r.stdout.trim();
      if (s !== '') {
        const j = JSON.parse(s);
        assert(typeof j.hookSpecificOutput.additionalContext === 'string', 'additionalContext ausente num transcrito real');
      }
    }
  });
  console.log(`real: ${reais.length} transcritos`);
}

try { fs.rmSync(caixa, { recursive: true, force: true }); } catch { /* caixa temporária */ }

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
