#!/usr/bin/env node
// Nome pelo qual as outras sessoes mandam mensagem a esta (o `to` do SendMessage, o que o
// ListAgents lista). A API de mod nao o expoe: `$.session` da o id, nao o nome. O Claude Code
// mantem `<config dir>/sessions/<pid>.json` de cada sessao aberta com `sessionId` e `name`, e
// depois de /clear o mesmo arquivo passa a carregar o id novo; o casamento e pelo id.
//
// Uso: node scripts/nome-de-mensagem.cjs --sessao <session id>
// Saida: {"nome": "<nome>"} ou {"nome": null}, sempre exit 0 (exit 2 so sem --sessao).
// O sufixo `[xxxxxx]` que o ListAgents mostra nao esta no arquivo e so desempata nomes iguais.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function nomeDaSessao(sessionId, dir) {
  let nomes = [];
  try {
    nomes = fs.readdirSync(dir).filter((n) => /^\d+\.json$/.test(n));
  } catch {
    return null;
  }
  for (const n of nomes) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
      if (r && r.sessionId === sessionId && typeof r.name === 'string' && r.name.trim() !== '') return r.name.trim();
    } catch {
      // arquivo sendo regravado ou fora de forma: o proximo
    }
  }
  return null;
}

if (require.main === module) {
  const i = process.argv.indexOf('--sessao');
  const id = i > 0 ? process.argv[i + 1] : undefined;
  if (!id) {
    console.error('uso: node scripts/nome-de-mensagem.cjs --sessao <session id>');
    process.exit(2);
  }
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'sessions');
  process.stdout.write(JSON.stringify({ nome: nomeDaSessao(id, dir) }) + '\n');
}

module.exports = { nomeDaSessao };
