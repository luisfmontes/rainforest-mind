#!/usr/bin/env node
// @categoria: sensor
/**
 * Stop — avisa o modelo quando o texto do turno reaparece com um termo que o
 * Luís já recusou (lista em hooks/termos-recusados.json).
 * Protege contra: termo recusado de volta no texto (ex.: "SmartClient" desktop, que não existe mais)
 * Não protege contra: menção recusada fora da lista; frase que o padrão não casa; texto só em código
 *
 * Design: docs/rainforest/design/2026-12-04-gates-comportamento.md (D3 e D4).
 *
 * Um Stop não tem canal para avisar sem barrar. O aviso é `decision: block` com o
 * motivo, uma vez por turno: `stop_hook_active` libera o turno seguinte, e o modelo
 * lê, corrige ou segue. Falso positivo custa um turno, nunca uma trava.
 *
 * Saídas silenciosas: stop_hook_active; payload com agent_id; gate desligado
 * (`aviso-termo-recusado`); lista ou transcrição ilegível (aviso no stderr).
 */

const fs = require('node:fs');
const path = require('node:path');
const { ligado } = require('./lib/config.cjs');

// Texto do assistente no turno atual: depois da última mensagem do usuário que não
// é tool_result, sem sidechain. Turno anterior fica de fora.
function textoDoTurno(transcriptPath) {
  const linhas = fs.readFileSync(transcriptPath, 'utf8').split(/\r?\n/).filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);

  let inicio = -1;
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i];
    if (l.type !== 'user' || l.isSidechain === true) continue;
    const c = l.message && l.message.content;
    const ehResultado = Array.isArray(c) && c.some((b) => b && b.type === 'tool_result');
    if (!ehResultado) { inicio = i; break; }
  }
  if (inicio === -1) return '';

  const partes = [];
  for (const l of linhas.slice(inicio + 1)) {
    if (l.type !== 'assistant' || l.isSidechain === true) continue;
    const c = l.message && l.message.content;
    if (typeof c === 'string') partes.push(c);
    else if (Array.isArray(c)) {
      for (const b of c) if (b && b.type === 'text' && b.text) partes.push(b.text);
    }
  }
  return partes.join('\n');
}

// Sem bloco de código e sem código inline: termo dentro de código não é prosa.
function semCodigo(texto) {
  return texto.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    process.stderr.write('[aviso-termo-recusado] AVISO: payload ilegível, liberando\n');
    process.exit(0);
  }

  if (process.env.RAINFOREST_GATE_OFF) process.exit(0);
  if (ev.stop_hook_active === true) process.exit(0);
  if (ev.agent_id) process.exit(0);
  if (!ev.cwd) process.exit(0);
  if (!ligado('aviso-termo-recusado', { projeto: ev.cwd })) process.exit(0);

  let termos;
  try {
    termos = JSON.parse(fs.readFileSync(path.join(__dirname, 'termos-recusados.json'), 'utf8'));
  } catch (e) {
    process.stderr.write(`[aviso-termo-recusado] AVISO: lista de termos ilegível: ${e.message}\n`);
    process.exit(0);
  }

  let texto;
  try {
    if (!ev.transcript_path || !fs.existsSync(ev.transcript_path)) {
      process.stderr.write('[aviso-termo-recusado] AVISO: transcript_path ausente ou inacessível\n');
      process.exit(0);
    }
    texto = textoDoTurno(ev.transcript_path);
  } catch (e) {
    process.stderr.write(`[aviso-termo-recusado] AVISO: erro ao ler transcrição: ${e.message}\n`);
    process.exit(0);
  }

  const frases = semCodigo(texto).split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

  for (const t of termos) {
    // Regex inválida na lista não derruba o Stop: avisa no stderr e pula o termo.
    let reUso;
    let reExclusoes;
    try {
      reUso = new RegExp(t.uso, t.flags);
      reExclusoes = (t.exclusoes || []).map((e) => new RegExp(e, t.flags));
    } catch (e) {
      process.stderr.write(`[aviso-termo-recusado] AVISO: regex inválida no termo ${t.termo}: ${e.message}
`);
      continue;
    }
    for (const frase of frases) {
      const casou = reUso.test(frase) && !reExclusoes.some((r) => r.test(frase));
      if (casou) {
        const reason = `${t.termo}: ${t.motivo} (fonte: ${t.fonte}). Reescreva a frase, ou siga se a menção era legítima.`;
        process.stdout.write(JSON.stringify({ decision: 'block', reason }));
        process.exit(0);
      }
    }
  }
  process.exit(0);
}

if (require.main === module) main();
