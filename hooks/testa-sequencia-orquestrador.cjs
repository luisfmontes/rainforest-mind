#!/usr/bin/env node
/**
 * Bateria do hooks/lib/sequencia-orquestrador.cjs (tarefa 2 do plano 2026-12-22-trava-orquestrador).
 *
 * Chama o módulo direto, sobre transcritos sintéticos numa caixa temporária, no formato que o
 * Claude Code grava: uma linha por bloco de conteúdo e message.id repetido por mensagem.
 *
 * O caso `real` lê os transcritos mais recentes de projects/ (só leitura) e nunca imprime o
 * conteúdo de uma linha. Sem recusa de outro gate achada, imprime `real: pulada` e não conta como ok.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MARCA_RECUSA, ehChamadaInterna, ehRecusa, medirSequencia } = require(path.join(__dirname, 'lib', 'sequencia-orquestrador.cjs'));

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

const caixa = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-sequencia-orquestrador-'));
let seq = 0;
const novoId = () => `m${++seq}`;
const U = 250000;

function assist(id, bloco, uso = U) {
  return {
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

let nTrans = 0;
function transcrito(linhas) {
  const p = path.join(caixa, `t${++nTrans}.jsonl`);
  fs.writeFileSync(p, linhas.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
  return p;
}

// Texto que o harness grava quando o gate recusa (stderr do hook dentro do tool_result).
const TEXTO_RECUSA = 'PreToolUse:Bash hook error: [node "C:\\Users\\X\\.claude\\plugins\\cache\\rainforest-mind\\rainforest-mind\\2.43.0/hooks/gate-orquestrador.cjs"]: trava do orquestrador: 10 chamadas seguidas sem despachar agente, com 126 mil tokens de contexto.';
const FIXTURE_RECUSA = {
  isSidechain: false,
  type: 'user',
  message: {
    role: 'user',
    content: [{ type: 'tool_result', content: TEXTO_RECUSA, is_error: true, tool_use_id: 'toolu_x' }],
  },
};
const resultadoComErro = (conteudo, isError) => ({
  isSidechain: false,
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', content: conteudo, tool_use_id: 'toolu_x', ...(isError === undefined ? {} : { is_error: isError }) }] },
});

checa('dez mensagens sem ignorar contam dez', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(10)]));
  assert(r.chamadas === 10, `chamadas: ${r.chamadas}`);
});

checa('mensagem em curso ausente do transcrito: conta dez', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(10)]), { ignorarToolUse: 'toolu_nao_existe' });
  assert(r.chamadas === 10, `chamadas: ${r.chamadas}`);
});

checa('mensagem em curso com dois comandos paralelos é descontada pelo primeiro e pelo segundo id', () => {
  const curso = novoId();
  const bash1 = toolUse('Bash');
  const bash2 = toolUse('Bash');
  const p = transcrito([humano(), ...lote(10), assist(curso, bash1), assist(curso, bash2)]);
  const pelo1 = medirSequencia(p, { ignorarToolUse: bash1.id });
  const pelo2 = medirSequencia(p, { ignorarToolUse: bash2.id });
  assert(pelo1.chamadas === 10, `pelo primeiro id: ${pelo1.chamadas}`);
  assert(pelo2.chamadas === 10, `pelo segundo id: ${pelo2.chamadas}`);
});

checa('mensagem em curso que também despacha Agent zera', () => {
  const curso = novoId();
  const read = toolUse('Read');
  const p = transcrito([humano(), ...lote(10), assist(curso, read), assist(curso, toolUse('Agent'))]);
  const r = medirSequencia(p, { ignorarToolUse: read.id });
  assert(r.chamadas === 0, `chamadas: ${r.chamadas}`);
});

checa('recusa real do harness é reconhecida', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(5), FIXTURE_RECUSA, ...lote(5)]));
  assert(r.recusou === true, `recusou: ${r.recusou}`);
});

checa('a mesma recusa antes do último pedido do usuário não conta', () => {
  const r = medirSequencia(transcrito([FIXTURE_RECUSA, humano(), ...lote(10)]));
  assert(r.recusou === false, `recusou: ${r.recusou}`);
});

checa('tool_result sem is_error com a marca não é recusa', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(3), resultadoComErro(TEXTO_RECUSA, undefined), ...lote(3)]));
  assert(r.recusou === false, `recusou: ${r.recusou}`);
});

checa('is_error sem a marca não é recusa', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(3), resultadoComErro('BLOQUEADO por outro gate', true), ...lote(3)]));
  assert(r.recusou === false, `recusou: ${r.recusou}`);
});

checa('recusa com content em array de texto é reconhecida', () => {
  const emArray = {
    isSidechain: false,
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', content: [{ type: 'text', text: TEXTO_RECUSA }], is_error: true, tool_use_id: 'toolu_x' }] },
  };
  const r = medirSequencia(transcrito([humano(), ...lote(3), emArray, ...lote(3)]));
  assert(r.recusou === true, `recusou: ${r.recusou}`);
});

checa('marca depois dos 500 primeiros caracteres não é recusa', () => {
  const tarde = resultadoComErro('x'.repeat(600) + MARCA_RECUSA, true);
  const r = medirSequencia(transcrito([humano(), ...lote(3), tarde, ...lote(3)]));
  assert(r.recusou === false, `recusou: ${r.recusou}`);
});

checa('arquivo de mais de 4 MiB sem ponto de zerar devolve truncado, e o mesmo com um pedido do usuário no fim devolve truncado: false', () => {
  const enchimento = [];
  for (let i = 0; i < 2200; i++) enchimento.push({ type: 'system', pad: 'x'.repeat(2000) });
  const sem = medirSequencia(transcrito(enchimento));
  assert(sem.truncado === true, `truncado sem pedido: ${sem.truncado}`);
  const com = medirSequencia(transcrito([...enchimento, humano()]));
  assert(com.truncado === false, `truncado com pedido no fim: ${com.truncado}`);
});

// Linha que o script do code mode grava: formato copiado de um transcrito real, com conteúdo trocado.
const USO_ZERADO = { output_tokens_details: null, input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
function interna(nome, id = `repl_${novoId()}`, virtual = true) {
  const uuid = novoId();
  return {
    type: 'assistant',
    isSidechain: false,
    uuid,
    ...(virtual ? { isVirtual: true } : {}),
    message: { id: uuid, model: '<synthetic>', role: 'assistant', content: [toolUse(nome, id)], usage: USO_ZERADO },
  };
}
const resultadoInterno = (id, conteudo = 'ok', erro = false) => ({
  type: 'user',
  isSidechain: false,
  isVirtual: true,
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: conteudo, ...(erro ? { is_error: true } : {}) }] },
});
// Um script: a mensagem do modelo com REPL e n chamadas gravadas por ele.
function script(n) {
  const linhas = [assist(novoId(), toolUse('REPL', `toolu_${novoId()}`))];
  for (let i = 0; i < n; i++) {
    const id = `repl_${novoId()}`;
    linhas.push(interna('Bash', id), resultadoInterno(id));
  }
  linhas.push(resultado());
  return linhas;
}

checa('ehChamadaInterna só reconhece os dois prefixos do code mode', () => {
  for (const id of ['repl_1', 'toolu_cc_1']) assert(ehChamadaInterna(id) === true, `${id} devia ser interna`);
  for (const id of ['toolu_01', 'repl-error-1', 'x_repl_1', '', undefined, null, 5]) assert(ehChamadaInterna(id) === false, `${id} não devia ser interna`);
});

checa('code mode: script com 40 chamadas conta uma', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(9), ...script(40)]));
  assert(r.chamadas === 10, `chamadas: ${r.chamadas}`);
  assert(r.uso === U, `o uso zerado do script apagou o contexto: ${r.uso}`);
});

checa('code mode: id interno sem isVirtual não conta', () => {
  for (const id of ['repl_a', 'toolu_cc_a']) {
    const r = medirSequencia(transcrito([humano(), ...lote(3), interna('Bash', id, false), resultadoInterno(id)]));
    assert(r.chamadas === 3, `${id}: ${r.chamadas}`);
  }
});

checa('code mode: linha de erro do script (repl-error-) não conta', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(3), interna('REPL', 'repl-error-1'), resultadoInterno('repl-error-1', 'Error', true)]));
  assert(r.chamadas === 3, `chamadas: ${r.chamadas}`);
});

checa('code mode: Agent despachado pelo script zera', () => {
  const linhas = [humano(), ...lote(5), assist(novoId(), toolUse('REPL')), interna('Read'), interna('Agent'), interna('Read'), resultado(), ...lote(2)];
  const r = medirSequencia(transcrito(linhas));
  assert(r.chamadas === 2, `chamadas: ${r.chamadas}`);
});

checa('code mode: recusa gravada pelo script é reconhecida', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(5), interna('Bash', 'repl_r'), resultadoInterno('repl_r', TEXTO_RECUSA, true), ...lote(5)]));
  assert(r.recusou === true, `recusou: ${r.recusou}`);
  assert(r.chamadas === 10, `chamadas: ${r.chamadas}`);
});

checa('code mode: mensagem só com Poll conta, e REPL com Poll na mesma mensagem conta uma', () => {
  const juntas = novoId();
  const linhas = [humano(), ...lote(3), assist(novoId(), toolUse('Poll')), resultado(), assist(juntas, toolUse('REPL')), assist(juntas, toolUse('Poll')), resultado()];
  const r = medirSequencia(transcrito(linhas));
  assert(r.chamadas === 5, `chamadas: ${r.chamadas}`);
});

// Controle com dado real: procura, nos 30 transcritos mais recentes, uma recusa de outro gate
// (texto do PreToolUse com BLOQUEADO) e confere que ehRecusa a reconhece com essa marca.
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const projetos = path.join(configDir, 'projects');
const textoDoBloco = (b) => (typeof b.content === 'string'
  ? b.content
  : Array.isArray(b.content) ? b.content.filter((x) => x && x.type === 'text').map((x) => x.text || '').join('') : '');
const ehRecusaDeOutroGate = (reg) => reg && reg.type === 'user' && reg.isSidechain !== true
  && Array.isArray(reg.message && reg.message.content)
  && reg.message.content.some((b) => b && b.type === 'tool_result' && b.is_error === true
    && textoDoBloco(b).startsWith('PreToolUse:') && textoDoBloco(b).slice(0, 500).includes('BLOQUEADO'));

let achado = null;
if (fs.existsSync(projetos)) {
  const arquivos = [];
  for (const pasta of fs.readdirSync(projetos)) {
    const dir = path.join(projetos, pasta);
    let nomes = [];
    try { nomes = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of nomes) arquivos.push({ p: path.join(dir, f), m: fs.statSync(path.join(dir, f)).mtimeMs });
  }
  arquivos.sort((a, b) => b.m - a.m);
  for (const { p } of arquivos.slice(0, 30)) {
    for (const linha of fs.readFileSync(p, 'utf8').split('\n')) {
      if (!linha.includes('BLOQUEADO') || !linha.includes('PreToolUse:')) continue;
      let reg;
      try { reg = JSON.parse(linha); } catch { continue; }
      if (ehRecusaDeOutroGate(reg)) { achado = reg; break; }
    }
    if (achado) break;
  }
}

if (achado === null) {
  console.log('real: pulada, 0 recusas');
} else {
  checa('real: recusa de outro gate', () => {
    assert(ehRecusa(achado, 'BLOQUEADO') === true, 'ehRecusa não reconheceu a recusa real de outro gate');
  });
}

try { fs.rmSync(caixa, { recursive: true, force: true }); } catch { /* caixa temporária */ }

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
