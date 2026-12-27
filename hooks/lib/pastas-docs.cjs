'use strict';
// Onde moram mapa, design e plano num repo. Em repo de cliente que já usa
// `docs/legado/` (arqueologia) e `docs/plans/` (design/plano), o rainforest segue
// a pasta existente em vez de criar `docs/rainforest/{mapas,design,planos}`
// paralelos. Estado de máquina (estado, portoes, reguas, varredura, projeto)
// NÃO passa por aqui: fica sempre em `docs/rainforest/`.
const fs = require('fs');
const path = require('path');
const { resolverConfig } = require('./config.cjs');

const TIPOS = ['mapas', 'design', 'planos'];

function existe(raiz, rel) {
  try {
    return fs.existsSync(path.join(raiz, rel));
  } catch {
    return false;
  }
}

function temDocsPlans(raiz) {
  try {
    return fs.readdirSync(path.join(raiz, 'docs', 'plans'))
      .some((f) => f.endsWith('-design.md') || f.endsWith('.gates.json'));
  } catch {
    return false;
  }
}

// Pasta RELATIVA à raiz, com '/'.
function pastaDe(tipo, { raiz, config } = {}) {
  if (!TIPOS.includes(tipo)) throw new Error(`tipo inválido: ${tipo}`);
  raiz = raiz || process.env.RFM_ESTADO_ROOT || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const cfg = config || resolverConfig({ projeto: raiz });
  const pastas = cfg && cfg.valores && cfg.valores.pastas;
  if (pastas && typeof pastas[tipo] === 'string' && pastas[tipo]) {
    return pastas[tipo].replace(/\\/g, '/').replace(/\/+$/, '');
  }
  if (tipo === 'mapas' && existe(raiz, 'docs/legado/COBERTURA.md')) return 'docs/legado';
  if ((tipo === 'design' || tipo === 'planos') && temDocsPlans(raiz)) return 'docs/plans';
  return `docs/rainforest/${tipo}`;
}

// Tipos que só existem em repo conduzido (o time versiona; ver D7 e D9 do design).
const TIPOS_CONDUZIDOS = ['plano-time', 'gates', 'evidencias'];

function recusa(msg) {
  const e = new Error(msg);
  e.recusa = true;
  return e;
}

// Campo `conducao` do estado do fluxo, ou null: arquivo ausente, ilegível, sem o
// campo ou slug que não é nome de arquivo (com \u0000). Pasta com `..`, caminho
// absoluto (inclusive letra de unidade) ou barra invertida lança: estado inválido.
function conducaoDoEstado(raiz, slug) {
  if (typeof slug !== 'string' || !slug || slug.includes('\u0000')) return null;
  let estado;
  try {
    estado = JSON.parse(fs.readFileSync(path.join(raiz, 'docs', 'rainforest', 'estado', `${slug}.json`), 'utf8'));
  } catch {
    return null;
  }
  const c = estado && estado.conducao;
  if (c === undefined || c === null) return null;
  if (typeof c !== 'object' || typeof c.pasta !== 'string') {
    throw recusa(`conducao invalida no estado ${slug}: esperado objeto com pasta texto`);
  }
  const pasta = c.pasta;
  if (pasta.includes('\\') || pasta.startsWith('/') || /^[A-Za-z]:/.test(pasta) || pasta.split('/').includes('..')) {
    throw recusa(`pasta de conducao invalida no estado ${slug}: ${JSON.stringify(pasta)}`);
  }
  return { ...c, pasta: pasta.replace(/\/+$/, '') };
}

function caminhoConduzido(tipo, slug, { pasta }) {
  if (tipo === 'planos') return `docs/rainforest/planos/${slug}.md`;
  const base = pasta ? `${pasta}/docs/plans` : 'docs/plans';
  if (tipo === 'design') return `${base}/${slug}-design.md`;
  if (tipo === 'plano-time') return `${base}/${slug}-plan.md`;
  if (tipo === 'gates') return `${base}/${slug}.gates.json`;
  if (tipo === 'evidencias') return `${base}/${slug}-evidencias/`;
  throw new Error(`tipo inválido: ${tipo}`);
}

// Caminho RELATIVO do doc. Mapas não leva slug: devolve a pasta.
function caminhoDoc(tipo, slug, { raiz, config } = {}) {
  raiz = raiz || process.env.RFM_ESTADO_ROOT || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const conducao = conducaoDoEstado(raiz, slug);
  if (tipo !== 'mapas' && conducao) return caminhoConduzido(tipo, slug, conducao);
  if (TIPOS_CONDUZIDOS.includes(tipo)) {
    throw recusa(`o fluxo ${slug} nao e conduzido: o tipo ${tipo} so existe em repositorio conduzido`);
  }
  const pasta = pastaDe(tipo, { raiz, config });
  if (tipo === 'mapas') return pasta;
  if (pasta === `docs/rainforest/${tipo}`) return `${pasta}/${slug}.md`;
  return `${pasta}/${slug}${tipo === 'design' ? '-design' : '-plano'}.md`;
}

// Caminho absoluto de `rel` para gravar, ou recusa: link simbólico no destino, ou pasta
// existente do caminho que resolve para fora da raiz, levaria a gravação para outro lugar.
function destinoDentro(raiz, rel) {
  const abs = path.join(raiz, rel);
  let final = null;
  try {
    final = fs.lstatSync(abs);
  } catch {
    // ainda não existe: vale a checagem do ancestral
  }
  if (final && final.isSymbolicLink()) throw recusa(`${rel} e um link simbolico: nada gravado`);
  let ancestral = path.dirname(abs);
  while (!fs.existsSync(ancestral) && path.dirname(ancestral) !== ancestral) ancestral = path.dirname(ancestral);
  const dentro = path.relative(fs.realpathSync.native(raiz), fs.realpathSync.native(ancestral));
  if (dentro === '..' || dentro.startsWith(`..${path.sep}`) || path.isAbsolute(dentro)) {
    throw recusa(`${rel} resolve para fora do repositorio: nada gravado`);
  }
  return abs;
}

module.exports = { pastaDe, caminhoDoc, conducaoDoEstado, destinoDentro };
