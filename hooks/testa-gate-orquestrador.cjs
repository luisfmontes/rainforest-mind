#!/usr/bin/env node
/**
 * Bateria do hooks/gate-orquestrador.cjs (tarefa 3 do plano 2026-12-22-trava-orquestrador).
 *
 * Transcritos sintéticos em caixa temporária, no formato que o Claude Code grava: uma linha por
 * bloco de conteúdo, message.id repetido por mensagem, origin nos pedidos e usage em toda linha de
 * assistente. Todo caso roda o hook real em processo filho. A linha de recusa gravada no transcrito
 * é montada com o stderr que o próprio gate escreveu na chamada anterior, não com texto digitado.
 *
 * A seção `real` roda o hook contra os 3 transcritos mais recentes de projects/ (só leitura) e não
 * conta como ok quando não há transcritos.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const hookPath = path.join(__dirname, 'gate-orquestrador.cjs');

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

const caixa = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-gate-orquestrador-'));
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

const toolUse = (nome, id = novoId()) => ({ type: 'tool_use', id, name: nome, input: {} });
const resultado = () => ({
  type: 'user',
  isSidechain: false,
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] },
});
const humano = (texto = 'x') => ({ type: 'user', isSidechain: false, origin: { kind: 'human' }, message: { role: 'user', content: texto } });

// n mensagens, cada uma com um tool_use de Read e o resultado.
function lote(n, uso = U) {
  const linhas = [];
  for (let i = 0; i < n; i++) linhas.push(assist(novoId(), toolUse('Read'), uso), resultado());
  return linhas;
}

const agente = () => [assist(novoId(), toolUse('Agent'), U), resultado()];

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

function payloadDe(transcritoPath, extra = {}, tool = 'Bash') {
  return {
    hook_event_name: 'PreToolUse',
    session_id: 's',
    transcript_path: transcritoPath,
    cwd: projeto,
    tool_name: tool,
    tool_input: { command: 'ls' },
    tool_use_id: 'toolu_curso',
    ...extra,
  };
}

function roda(payload, envExtra = {}) {
  const env = { ...process.env, RFM_ROOT: raizDados, ...envExtra };
  if (!('RAINFOREST_GATE_OFF' in envExtra)) delete env.RAINFOREST_GATE_OFF;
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

// Linha que o harness grava quando o gate recusa: o stderr real do gate dentro do tool_result.
function linhaRecusa(toolUseId, stderr) {
  return {
    isSidechain: false,
    type: 'user',
    message: {
      role: 'user',
      content: [{
        type: 'tool_result',
        content: `PreToolUse:Bash hook error: [node "gate-orquestrador.cjs"]: ${stderr.trim()}`,
        is_error: true,
        tool_use_id: toolUseId,
      }],
    },
  };
}

function nada(r) {
  assert(r.status === 0, `exit ${r.status} (stderr: ${r.stderr})`);
  assert(r.stdout === '', `stdout não vazio: ${r.stdout}`);
  assert(r.stderr === '', `stderr: ${r.stderr}`);
}

function recusa(r, ...trechos) {
  assert(r.status === 2, `exit ${r.status}, esperava 2 (stderr: ${r.stderr})`);
  assert(r.stdout === '', `stdout não vazio: ${r.stdout}`);
  assert(r.stderr.startsWith('trava do orquestrador:'), `stderr sem a marca: ${r.stderr}`);
  for (const t of trechos) assert(r.stderr.includes(t), `falta "${t}" em: ${r.stderr}`);
  return r.stderr;
}

// Recusa em curso, de 126 mil de contexto, com a conta dada pelo número de mensagens antes.
const RECUSA_PADRAO = [
  '10 chamadas seguidas', '126 mil tokens', 'Explore', 'rainforest-mind:executor',
  'repita a chamada: ela passa', 'orquestrador-trava',
];

checa('décima primeira chamada é recusada, com a mensagem em curso ausente', () => {
  recusa(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)]))), ...RECUSA_PADRAO);
});

checa('décima primeira chamada é recusada, com a mensagem em curso gravada', () => {
  const curso = novoId();
  const bash = toolUse('Bash', 'toolu_curso');
  recusa(roda(payloadDe(transcrito([humano(), ...lote(10, 126000), assist(curso, bash, 126000)]))), ...RECUSA_PADRAO);
});

checa('PowerShell também é recusado', () => {
  recusa(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)]), {}, 'PowerShell')), '10 chamadas seguidas');
});

checa('dois comandos paralelos na mensagem em curso: os dois ids são recusados', () => {
  const curso = novoId();
  const bash1 = toolUse('Bash', 'toolu_b1');
  const bash2 = toolUse('Bash', 'toolu_b2');
  const linhas = [humano(), ...lote(10, 126000), assist(curso, bash1, 126000), assist(curso, bash2, 126000)];
  recusa(roda(payloadDe(transcrito(linhas), { tool_use_id: 'toolu_b1' })), '10 chamadas seguidas');
  recusa(roda(payloadDe(transcrito(linhas), { tool_use_id: 'toolu_b2' })), '10 chamadas seguidas');
});

checa('contexto que só passa do limiar na 21ª chamada ainda recusa', () => {
  const linhas = [humano()];
  for (let i = 0; i < 19; i++) linhas.push(assist(novoId(), toolUse('Read'), 100000), resultado());
  linhas.push(assist(novoId(), toolUse('Read'), 130000), resultado());
  recusa(roda(payloadDe(transcrito(linhas))), '20 chamadas seguidas');
});

checa('despacho rearma: recusa, Agent e mais dez chamadas recusa de novo', () => {
  const r = recusa(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)]))), '10 chamadas seguidas');
  const linhas = [humano(), ...lote(10, 126000), assist(novoId(), toolUse('Read', 'toolu_recusado'), 126000), linhaRecusa('toolu_recusado', r), ...agente(), ...lote(10, 126000)];
  recusa(roda(payloadDe(transcrito(linhas))), '10 chamadas seguidas');
});

checa('tool_result que só cita a marca, sem is_error, não conta como recusa', () => {
  const semErro = {
    isSidechain: false,
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', content: 'trava do orquestrador: citada, não recusada', tool_use_id: 'toolu_x' }] },
  };
  recusa(roda(payloadDe(transcrito([humano(), ...lote(5, 126000), semErro, ...lote(5, 126000)]))), '10 chamadas seguidas');
});

checa('limite 4: com 4 e 5 mensagens antes recusa', () => {
  const cfg = pastaComConfig('p-limite-4', '{"orquestrador-chamadas":4}');
  recusa(roda(payloadDe(transcrito([humano(), ...lote(4, 126000)]), { cwd: cfg })), '4 chamadas seguidas');
  recusa(roda(payloadDe(transcrito([humano(), ...lote(5, 126000)]), { cwd: cfg })), '5 chamadas seguidas');
});

checa('repetir a chamada depois da recusa passa', () => {
  const r = roda(payloadDe(transcrito([humano(), ...lote(10, 126000)])));
  const recusada = recusa(r, '10 chamadas seguidas');
  const recusado = toolUse('Bash', 'toolu_recusado');
  const nova = toolUse('Bash', 'toolu_nova');
  const linhas = [
    humano(),
    ...lote(10, 126000),
    assist(novoId(), recusado, 126000),
    linhaRecusa('toolu_recusado', recusada),
    assist(novoId(), nova, 126000),
  ];
  nada(roda(payloadDe(transcrito(linhas), { tool_use_id: 'toolu_nova' })));
});

checa('décima chamada passa (9 mensagens antes)', () => {
  nada(roda(payloadDe(transcrito([humano(), ...lote(9, 126000)]))));
});

checa('contexto 119999 passa', () => {
  nada(roda(payloadDe(transcrito([humano(), ...lote(10, 119999)]))));
});

checa('limite 4: com 6 mensagens antes passa, e limite 1 nunca recusa', () => {
  const cfg4 = pastaComConfig('p-limite-4-passa', '{"orquestrador-chamadas":4}');
  nada(roda(payloadDe(transcrito([humano(), ...lote(6, 126000)]), { cwd: cfg4 })));
  const cfg1 = pastaComConfig('p-limite-1', '{"orquestrador-chamadas":1}');
  nada(roda(payloadDe(transcrito([humano(), ...lote(20, 126000)]), { cwd: cfg1 })));
});

checa('sem a marca, a recusa para na janela: 15 mensagens antes passa, 14 recusa', () => {
  nada(roda(payloadDe(transcrito([humano(), ...lote(15, 126000)]))));
  recusa(roda(payloadDe(transcrito([humano(), ...lote(14, 126000)]))), '14 chamadas seguidas');
});

checa('pedido novo do usuário zera', () => {
  nada(roda(payloadDe(transcrito([humano(), ...lote(15, 126000), humano('outro pedido'), ...lote(3, 126000)]))));
});

checa('Agent em paralelo com o comando na mensagem em curso passa', () => {
  const curso = novoId();
  const linhas = [humano(), ...lote(10, 126000), assist(curso, toolUse('Bash', 'toolu_curso'), 126000), assist(curso, toolUse('Agent'), 126000), resultado()];
  nada(roda(payloadDe(transcrito(linhas))));
});

checa('subagente passa (agent_id vazio)', () => {
  nada(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)]), { agent_id: '' })));
});

checa('Read passa mesmo com a sequência cheia', () => {
  nada(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)]), {}, 'Read')));
});

checa('sem tool_use_id passa', () => {
  const p = payloadDe(transcrito([humano(), ...lote(10, 126000)]));
  delete p.tool_use_id;
  nada(roda(p));
});

checa('transcrito ausente passa', () => {
  nada(roda(payloadDe(path.join(caixa, 'nao-existe.jsonl'))));
});

checa('stdin vazio e stdin que não é JSON passam', () => {
  nada(roda(''));
  nada(roda('{'));
});

checa('RAINFOREST_GATE_OFF=1 passa', () => {
  nada(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)])), { RAINFOREST_GATE_OFF: '1' }));
});

checa('orquestrador-trava false passa', () => {
  const cfg = pastaComConfig('p-trava-off', '{"orquestrador-trava":false}');
  nada(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)]), { cwd: cfg })));
});

checa('orquestrador-chamadas 0 passa', () => {
  const cfg = pastaComConfig('p-chamadas-0', '{"orquestrador-chamadas":0}');
  nada(roda(payloadDe(transcrito([humano(), ...lote(30, 126000)]), { cwd: cfg })));
});

checa('orquestrador-contexto-tokens 0 passa', () => {
  const cfg = pastaComConfig('p-contexto-0', '{"orquestrador-contexto-tokens":0}');
  nada(roda(payloadDe(transcrito([humano(), ...lote(10, 126000)]), { cwd: cfg })));
});

checa('transcrito de mais de 4 MiB sem ponto de zerar passa', () => {
  const enchimento = [];
  for (let i = 0; i < 2200; i++) enchimento.push({ type: 'system', pad: 'x'.repeat(2000) });
  nada(roda(payloadDe(transcrito([humano(), ...enchimento, ...lote(10, 126000)]))));
});

// Code mode: o modelo chama REPL, e o script grava as chamadas dele com isVirtual e uso zerado.
const interna = (nome, id) => {
  const uuid = novoId();
  return {
    type: 'assistant', isSidechain: false, isVirtual: true, uuid,
    message: { id: uuid, model: '<synthetic>', role: 'assistant', content: [toolUse(nome, id)], usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  };
};
const doRepl = (arq, extra = {}) => payloadDe(arq, { tool_input: { code: 'await Bash({ command: "ls" })' }, ...extra }, 'REPL');

checa('code mode: o script é recusado inteiro na décima primeira chamada, e repetido passa', () => {
  const recusada = recusa(roda(doRepl(transcrito([humano(), ...lote(10, 126000)]))), ...RECUSA_PADRAO);
  const linhas = [
    humano(),
    ...lote(10, 126000),
    assist(novoId(), toolUse('REPL', 'toolu_recusado'), 126000),
    linhaRecusa('toolu_recusado', recusada),
    assist(novoId(), toolUse('REPL', 'toolu_nova'), 126000),
  ];
  nada(roda(doRepl(transcrito(linhas), { tool_use_id: 'toolu_nova' })));
});

checa('code mode: comando de dentro do script passa com a sequência cheia', () => {
  const cheio = transcrito([humano(), ...lote(10, 126000)]);
  recusa(roda(payloadDe(cheio)), '10 chamadas seguidas'); // controle: o mesmo transcrito barra o comando direto
  for (const id of ['repl_1', 'toolu_cc_1']) nada(roda(payloadDe(cheio, { tool_use_id: id })));
  nada(roda(payloadDe(cheio, { tool_use_id: 'repl_2' }, 'PowerShell')));
});

checa('code mode: três scripts de 20 chamadas não enchem a conta', () => {
  const linhas = [humano()];
  for (let s = 0; s < 3; s++) {
    linhas.push(assist(novoId(), toolUse('REPL'), 126000));
    for (let i = 0; i < 20; i++) linhas.push(interna('Bash', `repl_${novoId()}`));
    linhas.push(resultado());
  }
  nada(roda(payloadDe(transcrito(linhas))));
  nada(roda(doRepl(transcrito(linhas))));
});

// Controle com dado real: os 3 transcritos mais recentes do Claude Code, só leitura.
// Cada um tem de sair 0 ou 2; com 0 o stdout e o stderr vazios; com 2 a recusa completa.
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const projetos = path.join(configDir, 'projects');
const reais = [];
if (fs.existsSync(projetos)) {
  for (const pasta of fs.readdirSync(projetos)) {
    const dir = path.join(projetos, pasta);
    let nomes = [];
    try { nomes = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of nomes) reais.push({ p: path.join(dir, f), m: fs.statSync(path.join(dir, f)).mtimeMs });
  }
}
reais.sort((a, b) => b.m - a.m);
const tres = reais.slice(0, 3);

if (tres.length === 0) {
  console.log('  real: pulada, 0 transcritos');
} else {
  checa(`real: ${tres.length} transcritos, exit 0 ou 2, stdout vazio, stderr só com recusa`, () => {
    for (const { p } of tres) {
      const r = roda(payloadDe(p, { cwd: caixa, tool_use_id: 'toolu_teste' }));
      assert(r.status === 0 || r.status === 2, `exit ${r.status} em ${path.basename(p)}`);
      assert(r.stdout === '', `stdout não vazio em ${path.basename(p)}`);
      if (r.status === 0) assert(r.stderr === '', `stderr com exit 0 em ${path.basename(p)}`);
      else assert(r.stderr.startsWith('trava do orquestrador:'), `stderr sem a marca em ${path.basename(p)}`);
    }
  });
}

try { fs.rmSync(caixa, { recursive: true, force: true }); } catch { /* caixa temporária */ }

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
