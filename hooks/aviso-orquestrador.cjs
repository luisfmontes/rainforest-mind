#!/usr/bin/env node
// @categoria: sensor
/**
 * Aviso de chamadas seguidas sem despachar agente (design docs/rainforest/design/2026-12-21-orquestrador-despacha.md, D2 a D10).
 *
 * PostToolBatch: roda depois de um lote de ferramentas e antes da próxima chamada ao modelo.
 * Lê o transcrito de trás para frente e conta as mensagens distintas com tool_use desde o último
 * pedido do usuário ou o último despacho de Agent/Task. No code mode, o script (`REPL`) conta uma vez, e
 * as chamadas que ele grava ficam fora da conta. Com `orquestrador-contexto-tokens` (padrão
 * 120000) de contexto e a conta em `orquestrador-chamadas` (padrão 10), devolve `additionalContext`
 * de uma linha, e repete a cada 10 chamadas.
 *
 * Protege contra: a janela principal seguir sozinha por dezenas de chamadas, relendo o contexto
 * inteiro a cada uma, quando a tarefa pedia um agente.
 * Não protege contra: quem ignora o aviso, nem transcrito gravado em formato diferente do atual.
 *
 * Nunca bloqueia: não imprime `decision` e sai sempre 0. Subagente, payload inválido, lote com
 * Agent/Task, transcrito ausente, chave desligada ou contexto abaixo do limiar: sai 0 calado.
 * O primeiro aviso cala quando hooks/gate-orquestrador.cjs já recusou na sequência (D8 do design 2026-12-22-trava-orquestrador).
 */

const fs = require('node:fs');
const path = require('node:path');
const { resolverConfig } = require(path.join(__dirname, 'lib', 'config.cjs'));
const { MARCA_RECUSA, medirSequencia } = require(path.join(__dirname, 'lib', 'sequencia-orquestrador.cjs'));

const LIMITE_PADRAO = 10;
const CONTEXTO_PADRAO = 120000;
const PESO_CACHE_LIDO = 0.1;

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

  const { chamadas, uso, recusou } = medirSequencia(payload.transcript_path);
  if (uso === null || uso < limiar || chamadas <= limite || (chamadas - limite - 1) % limite !== 0) process.exit(0);
  if (chamadas === limite + 1 && (recusou || JSON.stringify(payload.tool_calls || '').includes(MARCA_RECUSA))) process.exit(0);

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
