#!/usr/bin/env node
/**
 * Checagem de arme da skill vigiar: verifica se a integração está ligada,
 * se a bridge da conta está acessível, e resolve os caminhos necessários.
 *
 * Uso:
 *   node scripts/vigiar-checar.cjs --conta <alias>
 *
 * Exit:
 *   0  tudo certo → stdout JSON de uma linha
 *   2  algo falta ou está errado → stderr uma linha explicando
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { ligado } = require('../hooks/lib/config.cjs');

function arg(nome) {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : null;
}

const projetoDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const conta = arg('conta');

if (!conta) {
  console.error('erro: --conta é obrigatório');
  process.exit(2);
}

// ============================================================================
// 1. Verificar se a integração está ligada
// ============================================================================

if (!ligado('integracao-whatsapp-mcp', { projeto: projetoDir })) {
  console.error('integração WhatsApp não ligada: rode /rainforest-mind:setup --ligar integracao-whatsapp-mcp --escopo usuario');
  process.exit(2);
}

// ============================================================================
// 2. Ler accounts.json
// ============================================================================

const accountsFile = process.env.WHATSAPP_ACCOUNTS_FILE || path.join(os.homedir(), '.whatsapp-mcp', 'accounts.json');

let accounts = null;
try {
  const accountsJson = fs.readFileSync(accountsFile, 'utf8');
  const parsed = JSON.parse(accountsJson);
  // Extrair as contas do formato real: { accounts: { pessoal: {...}, trabalho: {...} } }
  accounts = parsed.accounts || parsed;
} catch (err) {
  console.error(`arquivo de contas não encontrado ou inválido: ${accountsFile}`);
  process.exit(2);
}

if (!accounts || typeof accounts !== 'object' || Object.keys(accounts).length === 0) {
  console.error('nenhuma conta configurada');
  process.exit(2);
}

if (!(conta in accounts)) {
  const contasDisponiveis = Object.keys(accounts).join(', ');
  console.error(`conta "${conta}" não existe; contas disponíveis: ${contasDisponiveis}`);
  process.exit(2);
}

const accountConfig = accounts[conta];
const port = accountConfig.port;
const dir = accountConfig.dir;

// ============================================================================
// 3. Verificar bridge da conta via GET /api/status
// ============================================================================

const TOKEN_ENV = path.join(os.homedir(), '.whatsapp-mcp', 'token.env');

/**
 * Token da bridge (API_AUTH_TOKEN dela): WHATSAPP_API_AUTH_TOKEN, a variável do
 * servidor MCP, e na falta dela o token.env que o serviço da bridge carrega.
 * Devolve null se não houver. O valor nunca vai para saída nem mensagem.
 */
function lerToken() {
  let token = (process.env.WHATSAPP_API_AUTH_TOKEN || '').trim();
  if (!token) {
    let texto = '';
    try { texto = fs.readFileSync(TOKEN_ENV, 'utf8'); } catch { return null; }
    for (const linha of texto.split(/\r?\n/)) {
      const m = linha.match(/^\s*(?:export\s+)?API_AUTH_TOKEN=(.*)$/);
      if (m) token = m[1].trim().replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  // Fora do ASCII visível o http.get lança; sem token, a bridge responde 401.
  return /^[\x21-\x7e]+$/.test(token) ? token : null;
}

function verificarBridge() {
  return new Promise((resolve) => {
    const statusUrl = `http://127.0.0.1:${port}/api/status`;
    const token = lerToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const req = http.get(statusUrl, { timeout: 3000, headers }, (res) => {
      let dados = '';
      res.on('data', (chunk) => { dados += chunk; });
      res.on('end', () => {
        try {
          if (res.statusCode === 200) {
            const json = JSON.parse(dados);
            if (json.healthy === true) {
              resolve({ ok: true });
            } else {
              resolve({ ok: false, motivo: 'desconectada' });
            }
          } else if (res.statusCode === 401) {
            resolve({ ok: false, autenticacao: token ? 'o token foi recusado' : 'nenhum token foi encontrado' });
          } else {
            resolve({ ok: false, motivo: `status HTTP ${res.statusCode}` });
          }
        } catch {
          resolve({ ok: false, motivo: 'JSON inválido' });
        }
      });
    });

    req.on('error', (err) => {
      if (err.code === 'ECONNREFUSED') {
        resolve({ ok: false, motivo: 'porta recusada' });
      } else {
        resolve({ ok: false, motivo: err.message });
      }
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, motivo: 'timeout' });
    });
  });
}

/**
 * Raiz do clone do whatsapp-mcp: WHATSAPP_MCP_DIR ou, sem ela, a primeira pasta
 * acima da pasta de uma conta que tenha o watch_chat.py (a conta pedida
 * primeiro). As contas moram dentro do clone: `whatsapp-bridge` e `accounts/<alias>`.
 */
function acharWhatsappMcp() {
  if (process.env.WHATSAPP_MCP_DIR) return process.env.WHATSAPP_MCP_DIR;
  const pastas = [dir, ...Object.values(accounts).map((c) => c && c.dir)];
  if (process.platform === 'win32') pastas.push('C:/Projetos/whatsapp-mcp');
  for (const pasta of pastas) {
    if (typeof pasta !== 'string' || !path.isAbsolute(pasta)) continue;
    for (let p = path.resolve(pasta); ; p = path.dirname(p)) {
      if (fs.existsSync(path.join(p, 'scripts', 'watch_chat.py'))) return p;
      if (p === path.dirname(p)) break;
    }
  }
  return null;
}

verificarBridge().then((resultado) => {
  if (resultado.autenticacao) {
    console.error(`bridge "${conta}" (porta ${port}) respondeu, mas a autenticação falhou (HTTP 401): ${resultado.autenticacao}; confira WHATSAPP_API_AUTH_TOKEN ou API_AUTH_TOKEN em ${TOKEN_ENV}`);
    process.exit(2);
  }
  if (!resultado.ok) {
    console.error(`bridge "${conta}" (porta ${port}) fora do ar: ${resultado.motivo}`);
    process.exit(2);
  }

  // ========================================================================
  // 4. Verificar caminhos e arquivo de script
  // ========================================================================

  const whatsappMcpDir = acharWhatsappMcp();
  if (!whatsappMcpDir) {
    console.error('clone do whatsapp-mcp não encontrado a partir das pastas do accounts.json: defina WHATSAPP_MCP_DIR');
    process.exit(2);
  }
  const script = path.join(whatsappMcpDir, 'scripts', 'watch_chat.py');
  const vigiarMd = path.join(whatsappMcpDir, 'commands', 'vigiar.md');

  if (!fs.existsSync(script)) {
    console.error(`script não encontrado: ${script}`);
    process.exit(2);
  }

  // ========================================================================
  // 5. Tudo certo: devolver JSON com a configuração
  // ========================================================================

  const db = path.join(dir, 'store', 'messages.db');
  const statusUrl = `http://127.0.0.1:${port}/api/status`;

  const saida = {
    conta,
    porta: port,
    status_url: statusUrl,
    script,
    vigiar_md: vigiarMd,
    db,
  };

  console.log(JSON.stringify(saida));
  process.exit(0);
});
