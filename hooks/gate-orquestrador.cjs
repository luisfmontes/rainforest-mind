#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse (Bash, PowerShell, REPL) — recusa UMA vez a próxima chamada de terminal ou script do code
 * mode da janela principal quando já houve `orquestrador-chamadas` (padrão 10) chamadas seguidas ao modelo sem despachar
 * agente, com `orquestrador-contexto-tokens` (padrão 120000) de contexto ou mais.
 *
 * Nega: a chamada de Bash/PowerShell/REPL que passaria da 10ª chamada seguida sem despacho, com o contexto
 * no limiar. A recusa grava uma linha `tool_result` com erro no transcrito; com ela lá, repetir a
 * chamada passa. Se a marca não aparecer no transcrito, a recusa ainda para sozinha: só vale nas
 * primeiras chamadas de cada bloco de `orquestrador-chamadas` (`janela`, no máximo 5).
 *
 * Protege contra: a janela principal trabalhar sozinha por dezenas de chamadas, relendo o contexto
 * inteiro a cada uma, quando a tarefa pedia um agente. O aviso (hooks/aviso-orquestrador.cjs) sozinho
 * foi seguido de despacho em 7 de 86 vezes; a recusa obriga a escolha sem travar o trabalho.
 * Não protege contra: despacho trivial, repetição sem pensar, sequência só de leitura fora do code
 * mode (Read, Grep e Glob não passam por este gate) e script longo do code mode, que conta como uma
 * chamada.
 * Design: docs/rainforest/design/2026-12-22-trava-orquestrador.md e 2026-12-23-trava-code-mode.md
 *
 * Subagente (payload com `agent_id`), payload vazio ou inválido, ferramenta que não é Bash/PowerShell/REPL,
 * chamada feita de dentro do script do code mode,
 * `tool_use_id`/`transcript_path`/`cwd` ausentes, transcrito inexistente, `RAINFOREST_GATE_OFF`, chave
 * `orquestrador-trava` false, ou limite/limiar não inteiro ou zero: sai 0 calado.
 */

const fs = require('node:fs');
const path = require('node:path');
const { resolverConfig } = require(path.join(__dirname, 'lib', 'config.cjs'));
const { MARCA_RECUSA, ehChamadaInterna, medirSequencia } = require(path.join(__dirname, 'lib', 'sequencia-orquestrador.cjs'));

const LIMITE_PADRAO = 10;
const CONTEXTO_PADRAO = 120000;

function texto(v) {
  return typeof v === 'string' && v !== '';
}

function montarRecusa(chamadas, uso) {
  const mil = Math.round(uso / 1000);
  return `${MARCA_RECUSA} ${chamadas} chamadas seguidas sem despachar agente, com ${mil} mil tokens de contexto. ` +
    'Se ainda falta trabalho que pede umas 8 chamadas, despache agora: leitura e busca para o Explore, ' +
    'execução mecânica para o rainforest-mind:executor. Se falta pouco, ou se o trabalho depende desta ' +
    'conversa, repita a chamada: ela passa. Esta recusa acontece uma vez por sequência; a chave ' +
    'orquestrador-trava desliga.';
}

function main() {
  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    process.exit(0);
  }
  if (!payload || typeof payload !== 'object') process.exit(0);
  if (payload.tool_name !== 'Bash' && payload.tool_name !== 'PowerShell' && payload.tool_name !== 'REPL') process.exit(0);
  if (Object.prototype.hasOwnProperty.call(payload, 'agent_id')) process.exit(0);
  if (process.env.RAINFOREST_GATE_OFF) process.exit(0);
  if (!texto(payload.tool_use_id) || !texto(payload.transcript_path) || !texto(payload.cwd)) process.exit(0);
  // Recusa no meio do script do code mode o derruba com parte do trabalho feita, e só vai para o
  // transcrito quando ele termina: até lá a trava recusaria de novo. Quem é barrado é o REPL inteiro.
  if (ehChamadaInterna(payload.tool_use_id)) process.exit(0);
  if (!fs.existsSync(payload.transcript_path)) process.exit(0);

  const valores = resolverConfig({ projeto: payload.cwd }).valores;
  if (valores['orquestrador-trava'] === false) process.exit(0);
  const limite = valores['orquestrador-chamadas'] === undefined ? LIMITE_PADRAO : valores['orquestrador-chamadas'];
  const limiar = valores['orquestrador-contexto-tokens'] === undefined ? CONTEXTO_PADRAO : valores['orquestrador-contexto-tokens'];
  if (!Number.isInteger(limite) || !Number.isInteger(limiar) || limite === 0 || limiar === 0) process.exit(0);

  const { chamadas, uso, recusou, truncado } = medirSequencia(payload.transcript_path, { ignorarToolUse: payload.tool_use_id });
  const janela = Math.min(5, Math.floor(limite / 2));
  const recusa = !recusou && !truncado && uso !== null && uso >= limiar && chamadas >= limite && (chamadas - limite) % limite < janela;
  if (!recusa) process.exit(0);

  fs.writeSync(2, montarRecusa(chamadas, uso) + '\n');
  process.exit(2);
}

try {
  main();
} catch {
  process.exit(0);
}
