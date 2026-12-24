// Contagem do orquestrador: chamadas seguidas ao modelo sem despachar agente, lidas do transcrito.
// Compartilhada pelo aviso (hooks/aviso-orquestrador.cjs) e pelo gate (hooks/gate-orquestrador.cjs).
// Design: docs/rainforest/design/2026-12-22-trava-orquestrador.md (D5 a D8) e 2026-12-23-trava-code-mode.md (D1, D2, D4).

const fs = require('node:fs');
const path = require('node:path');
const { promptDoUso } = require(path.join(__dirname, '..', '..', 'scripts', 'lib', 'uso-contexto.cjs'));

const CHUNK = 256 * 1024;
const MAX_BYTES = 4 * 1024 * 1024;
const MARCA_RECUSA = 'trava do orquestrador:';

// Ids das chamadas que um script do code mode faz (https://code.claude.com/docs/en/code-mode).
// O script é uma chamada ao modelo, quantas ferramentas ele use.
const PREFIXOS_INTERNOS = ['repl_', 'toolu_cc_'];

function ehChamadaInterna(id) {
  return typeof id === 'string' && PREFIXOS_INTERNOS.some((p) => id.startsWith(p));
}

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

// Recusa do gate gravada no transcrito: `tool_result` com is_error e a marca nos primeiros 500
// caracteres. Sem a marca, ou sem is_error, não é recusa. Conteúdo de outro tipo: falso, sem lançar.
function ehRecusa(reg, marca = MARCA_RECUSA) {
  if (!reg || reg.type !== 'user' || reg.isSidechain === true) return false;
  const conteudo = reg.message && reg.message.content;
  if (!Array.isArray(conteudo)) return false;
  return conteudo.some((b) => {
    if (!b || b.type !== 'tool_result' || b.is_error !== true) return false;
    const c = b.content;
    const texto = typeof c === 'string'
      ? c
      : Array.isArray(c) ? c.filter((x) => x && x.type === 'text').map((x) => x.text || '').join('') : '';
    return texto.slice(0, 500).includes(marca);
  });
}

// Lê o transcrito de trás para frente, por blocos, sem carregar o arquivo inteiro.
// Devolve { chamadas, uso, recusou, truncado }. `ignorarToolUse` é o id do bloco em curso (o
// PreToolUse que está sendo decidido): a mensagem dele é descontada, porque ainda não é chamada.
function medirSequencia(caminho, { ignorarToolUse } = {}) {
  const vistas = new Set();
  let uso = null;
  let recusou = false;
  let idIgnorado = null;
  const fecha = (truncado) => ({ chamadas: vistas.size - (vistas.has(idIgnorado) ? 1 : 0), uso, recusou, truncado });
  // true = ponto de zerar: para de ler.
  const trataLinha = (linha) => {
    if (!linha.includes('"type":"assistant"') && !linha.includes('"type":"user"')
      && !linha.includes('"type":"queued_command"')) return false;
    let reg;
    try { reg = JSON.parse(linha); } catch { return false; }
    if (!reg || typeof reg !== 'object') return false;
    if (ehPedidoDoUsuario(reg) || ehPedidoNaFila(reg)) return true;
    if (ehRecusa(reg)) recusou = true;
    if (reg.type !== 'assistant' || reg.isSidechain === true || !reg.message) return false;
    const id = reg.message.id || reg.uuid;
    if (uso === null && reg.message.usage) {
      const u = promptDoUso(reg.message.usage);
      if (u > 0) uso = u;
    }
    if (typeof ignorarToolUse === 'string'
      && blocosDe(reg).some((b) => b && b.type === 'tool_use' && b.id === ignorarToolUse)) idIgnorado = id;
    if (despachaAgente(reg)) { vistas.delete(id); return true; }
    // Linha gravada pelo script do code mode: não releu o contexto, não é chamada ao modelo.
    if (reg.isVirtual !== true && blocosDe(reg).some((b) => b && b.type === 'tool_use' && !ehChamadaInterna(b.id))) {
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
        if (trataLinha(linhas[i])) return fecha(false);
      }
    }
    return fecha(pos > 0);
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { MARCA_RECUSA, ehChamadaInterna, ehRecusa, medirSequencia };
