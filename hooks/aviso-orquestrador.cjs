#!/usr/bin/env node
// @categoria: sensor
/**
 * Aviso de chamadas seguidas sem despachar agente (design docs/rainforest/design/2026-12-21-orquestrador-despacha.md, D2 a D10).
 *
 * PostToolBatch: roda depois de um lote de ferramentas e antes da próxima chamada ao modelo.
 * Lê o transcrito de trás para frente e conta as mensagens distintas com tool_use desde o último
 * pedido do usuário ou o último despacho de Agent/Task. Com `orquestrador-contexto-tokens` (padrão
 * 120000) de contexto e a conta em `orquestrador-chamadas` (padrão 10), devolve `additionalContext`
 * de uma linha, e repete a cada 10 chamadas.
 *
 * Protege contra: a janela principal seguir sozinha por dezenas de chamadas, relendo o contexto
 * inteiro a cada uma, quando a tarefa pedia um agente.
 * Não protege contra: quem ignora o aviso, nem transcrito gravado em formato diferente do atual.
 *
 * Nunca bloqueia: não imprime `decision` e sai sempre 0. Subagente, payload inválido, lote com
 * Agent/Task, transcrito ausente, chave desligada ou contexto abaixo do limiar: sai 0 calado.
 */

const fs = require('node:fs');
const path = require('node:path');
const { resolverConfig } = require(path.join(__dirname, 'lib', 'config.cjs'));
const { promptDoUso } = require(path.join(__dirname, '..', 'scripts', 'lib', 'uso-contexto.cjs'));

const CHUNK = 256 * 1024;
const MAX_BYTES = 4 * 1024 * 1024;
const LIMITE_PADRAO = 10;
const CONTEXTO_PADRAO = 120000;
const PESO_CACHE_LIDO = 0.1;

// Pedido de verdade do usuário: não é resultado de ferramenta, lembrete, notificação de tarefa,
// subagente nem recado de plugin. Comando de barra chega com origin `plugin`, mas é pedido.
function ehPedidoDoUsuario(reg) {
  if (reg.type !== 'user' || reg.isSidechain === true || reg.isMeta === true) return false;
  const conteudo = reg.message && reg.message.content;
  if (Array.isArray(conteudo) && conteudo.some((b) => b && b.type === 'tool_result')) return false;
  const texto = typeof conteudo === 'string'
    ? conteudo
    : Array.isArray(conteudo)
      ? conteudo.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('')
      : '';
  const t = texto.trim();
  if (t.startsWith('<task-notification') || t.startsWith('<system-reminder')) return false;
  return reg.origin === undefined
    || (reg.origin && reg.origin.kind === 'human')
    || t.startsWith('<command-name>');
}

// Pedido digitado com o turno em andamento: entra como anexo da fila, não como linha `user`.
// Notificação de tarefa usa o mesmo anexo, com outra origem.
function ehPedidoNaFila(reg) {
  const anexo = reg.attachment;
  return reg.type === 'attachment' && reg.isSidechain !== true && Boolean(anexo)
    && anexo.type === 'queued_command' && anexo.isMeta !== true
    && Boolean(anexo.origin) && anexo.origin.kind === 'human';
}

function blocosDe(reg) {
  return Array.isArray(reg.message.content) ? reg.message.content : [];
}

function despachaAgente(reg) {
  return reg.type === 'assistant' && reg.isSidechain !== true
    && blocosDe(reg).some((b) => b && b.type === 'tool_use' && (b.name === 'Agent' || b.name === 'Task'));
}

// Lê o transcrito de trás para frente, por blocos, sem carregar o arquivo inteiro.
function medirSequencia(caminho) {
  const vistas = new Set();
  let uso = null;
  // true = ponto de zerar: para de ler.
  const trataLinha = (linha) => {
    if (!linha.includes('"type":"assistant"') && !linha.includes('"type":"user"')
      && !linha.includes('"type":"queued_command"')) return false;
    let reg;
    try { reg = JSON.parse(linha); } catch { return false; }
    if (!reg || typeof reg !== 'object') return false;
    if (ehPedidoDoUsuario(reg) || ehPedidoNaFila(reg)) return true;
    if (reg.type !== 'assistant' || reg.isSidechain === true || !reg.message) return false;
    const id = reg.message.id || reg.uuid;
    if (uso === null && reg.message.usage) {
      const u = promptDoUso(reg.message.usage);
      if (u > 0) uso = u;
    }
    if (despachaAgente(reg)) { vistas.delete(id); return true; }
    if (blocosDe(reg).some((b) => b && b.type === 'tool_use')) {
      vistas.add(id);
    }
    return false;
  };
  const fd = fs.openSync(caminho, 'r');
  try {
    let pos = fs.fstatSync(fd).size;
    let lidos = 0;
    let resto = Buffer.alloc(0); // começo de linha cortado, à espera do bloco anterior
    while (pos > 0 && lidos < MAX_BYTES) {
      const n = Math.min(CHUNK, pos);
      const bloco = Buffer.alloc(n);
      fs.readSync(fd, bloco, 0, n, pos - n);
      pos -= n;
      lidos += n;
      const tudo = Buffer.concat([bloco, resto]);
      let inicio = 0; // no começo do arquivo a primeira linha já está inteira
      if (pos > 0) {
        const quebra = tudo.indexOf(0x0a);
        if (quebra === -1) { resto = tudo; continue; }
        resto = tudo.subarray(0, quebra);
        inicio = quebra + 1;
      }
      const linhas = tudo.subarray(inicio).toString('utf8').split('\n');
      for (let i = linhas.length - 1; i >= 0; i--) {
        if (trataLinha(linhas[i])) return { chamadas: vistas.size, uso };
      }
    }
  } finally {
    fs.closeSync(fd);
  }
  return { chamadas: vistas.size, uso };
}

function montarAviso(chamadas, uso) {
  const mil = Math.round(uso / 1000);
  const novo = Math.round((uso * PESO_CACHE_LIDO) / 1000);
  return `aviso: ${chamadas} chamadas seguidas ao modelo sem despachar agente, com ${mil} mil tokens de contexto. Cada chamada relê esse contexto inteiro e custa cerca de ${novo} mil tokens novos, seja qual for o tamanho do resultado. A regra 10 manda para agente a tarefa que pede umas 8 chamadas ou mais, inclusive de leitura e busca: leitura e busca vão para um agente Explore, execução mecânica para o rainforest-mind:executor. Se faltam só uma ou duas chamadas para terminar, terminar aqui é aceitável.`;
}

function main() {
  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    process.exit(0);
  }
  if (!payload || typeof payload !== 'object') process.exit(0);
  if (Object.prototype.hasOwnProperty.call(payload, 'agent_id')) process.exit(0);
  if (Array.isArray(payload.tool_calls)
    && payload.tool_calls.some((c) => c && (c.tool_name === 'Agent' || c.tool_name === 'Task'))) process.exit(0);
  if (typeof payload.transcript_path !== 'string' || !payload.transcript_path
    || !fs.existsSync(payload.transcript_path)) process.exit(0);
  if (typeof payload.cwd !== 'string' || !payload.cwd) process.exit(0);

  const valores = resolverConfig({ projeto: payload.cwd }).valores;
  const limite = valores['orquestrador-chamadas'] === undefined ? LIMITE_PADRAO : valores['orquestrador-chamadas'];
  const limiar = valores['orquestrador-contexto-tokens'] === undefined ? CONTEXTO_PADRAO : valores['orquestrador-contexto-tokens'];
  if (!Number.isInteger(limite) || !Number.isInteger(limiar) || limite === 0 || limiar === 0) process.exit(0);

  const { chamadas, uso } = medirSequencia(payload.transcript_path);
  if (uso === null || uso < limiar || chamadas <= limite || (chamadas - limite - 1) % limite !== 0) process.exit(0);

  fs.writeSync(1, JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PostToolBatch', additionalContext: montarAviso(chamadas, uso) },
  }) + '\n');
  process.exit(0);
}

try {
  main();
} catch {
  process.exit(0);
}
process.exit(0);
