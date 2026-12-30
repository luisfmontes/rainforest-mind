/**
 * Biblioteca do território: descoberta do `territorio.json` no registro de plugins,
 * detecção do repositório e resolução do mapa. Quem usa: scripts/territorio.cjs (bloco
 * de um estágio) e hooks/lib/conducao.cjs (predicado de condução do fluxo).
 *
 * Mesma detecção para script e hook: apontamento `.rainforest/territorio`, depois
 * `deteccao` do mapa. Sem efeito colateral: só lê, e avisa em stderr.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { gitDeHook } = require('./resolver-executavel.cjs');

const IGNORADAS = new Set(['.git', 'node_modules']);
const PROFUNDIDADE_MAX = 5;

// Mesmo padrão de `configDirsDoHarness` em saude.cjs: a declaração da sessão manda;
// sem ela, o ~/.claude padrão.
function configDir() {
  if (process.env.CLAUDE_CONFIG_DIR) return path.resolve(process.env.CLAUDE_CONFIG_DIR);
  return path.join(process.env.USERPROFILE || process.env.HOME || os.homedir(), '.claude');
}

function desabilitados() {
  try {
    const ep = JSON.parse(fs.readFileSync(path.join(configDir(), 'settings.json'), 'utf8')).enabledPlugins;
    return ep && typeof ep === 'object' ? ep : {};
  } catch {
    return {};
  }
}

function lerRegistro() {
  try {
    return (JSON.parse(fs.readFileSync(path.join(configDir(), 'plugins', 'installed_plugins.json'), 'utf8')) || {}).plugins || {};
  } catch {
    return {};
  }
}

// Plugin disponível = instalado e não desabilitado (ausente de enabledPlugins = habilitado).
function pluginsDisponiveis() {
  const ep = desabilitados();
  const ok = new Set();
  for (const chave of Object.keys(lerRegistro())) if (ep[chave] !== false) ok.add(chave.split('@')[0]);
  return ok;
}

// Bloco `conducao` opcional (D2): devolve o motivo nomeando o campo, ou undefined.
function validarConducao(c) {
  const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(c)) return 'campo conducao nao e um objeto';
  if (c.estado !== 'local') return 'campo conducao.estado deve ser "local"';
  if (c.docs !== 'gates-v2') return 'campo conducao.docs deve ser "gates-v2"';
  const ex = c.extensoes_exclusivas;
  if (!Array.isArray(ex) || ex.length === 0 || ex.some((x) => typeof x !== 'string' || !x.startsWith('.'))) {
    return 'campo conducao.extensoes_exclusivas nao e lista nao vazia de extensoes com ponto';
  }
  if (typeof c.escritor !== 'string' || !/^[^:\s]+:[^:\s]+$/.test(c.escritor)) return 'campo conducao.escritor deve ser <plugin>:<agente>';
  return undefined;
}

// A descoberta roda mais de uma vez por processo; o mesmo aviso sai uma vez so.
const avisosDados = new Set();

// Forma do manifesto (versao_contrato 0): devolve o motivo nomeando o campo, ou undefined.
function validarForma(m) {
  const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v) => typeof v === 'string' && v !== '';
  const extensoesValidas = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x.startsWith('.'));
  if (!str(m.nome)) return 'campo nome ausente ou nao e texto';
  // Bloco `conducao` (D1, D2): malformado não invalida o mapa; só a condução se perde, com aviso.
  if (m.conducao !== undefined) {
    const motivoConducao = validarConducao(m.conducao);
    if (motivoConducao) {
      const aviso = `aviso: conducao ignorada no territorio ${m.nome}: ${motivoConducao}`;
      if (!avisosDados.has(aviso)) console.error(aviso);
      avisosDados.add(aviso);
      delete m.conducao;
    }
  }
  if (m.estagios === undefined) return undefined;
  if (!obj(m.estagios)) return 'campo estagios nao e um objeto';
  const itens = { agentes: ['tipo'], mcp: ['tool'], comandos: ['id', 'comando'] };
  for (const [est, e] of Object.entries(m.estagios)) {
    const onde = `estagios.${est}`;
    if (!obj(e)) return `campo ${onde} nao e um objeto`;
    for (const [lista, campos] of Object.entries(itens)) {
      if (e[lista] === undefined) continue;
      if (!Array.isArray(e[lista])) return `campo ${onde}.${lista} nao e um array`;
      for (const [k, it] of e[lista].entries()) {
        if (!obj(it)) return `campo ${onde}.${lista}[${k}] nao e um objeto`;
        for (const c of campos) if (!str(it[c])) return `campo ${onde}.${lista}[${k}].${c} ausente ou nao e texto`;
        // D13: `extensoes` vale só em agentes e comandos; ausente, o item vale sempre, como hoje.
        if ((lista === 'agentes' || lista === 'comandos') && it.extensoes !== undefined && !extensoesValidas(it.extensoes)) {
          return `campo ${onde}.${lista}[${k}].extensoes nao e lista nao vazia de textos que comecem com ponto`;
        }
      }
    }
    if (e.skills !== undefined) {
      if (!Array.isArray(e.skills)) return `campo ${onde}.skills nao e um array`;
      const k = e.skills.findIndex((s) => !str(s));
      if (k >= 0) return `campo ${onde}.skills[${k}] nao e texto`;
    }
  }
  return undefined;
}

function descobrirCandidatos() {
  let registro;
  try {
    registro = JSON.parse(fs.readFileSync(path.join(configDir(), 'plugins', 'installed_plugins.json'), 'utf8'));
  } catch {
    return [];
  }
  const candidatos = [];
  const ep = desabilitados();
  for (const [chave, lista] of Object.entries((registro && registro.plugins) || {})) {
    if (ep[chave] === false) continue;
    for (const item of Array.isArray(lista) ? lista : []) {
      if (!item || !item.installPath) continue;
      const arq = path.join(item.installPath, 'territorio.json');
      if (!fs.existsSync(arq)) continue;
      const plugin = chave.split('@')[0];
      // A descoberta nao falha: so a resolucao sabe se este candidato e o do repositorio.
      let manifesto = null;
      let invalido;
      try {
        manifesto = JSON.parse(fs.readFileSync(arq, 'utf8'));
        if (!manifesto || typeof manifesto !== 'object' || Array.isArray(manifesto)) {
          manifesto = null;
          invalido = 'territorio.json nao e um objeto';
        } else if (manifesto.versao_contrato !== 0) {
          invalido = `versao_contrato ${manifesto.versao_contrato} nao suportada (esperado 0)`;
        } else {
          invalido = validarForma(manifesto);
        }
      } catch (e) {
        invalido = `territorio.json ilegivel: ${e.message}`;
      }
      candidatos.push({ plugin, raiz: item.installPath, manifesto, invalido });
    }
  }
  return candidatos;
}

// `.git` de verdade é arquivo `gitdir:` (worktree, submódulo) ou pasta com HEAD. Numa pasta `.git`
// vazia o git responde pelo repositório de cima.
function temGitProprio(dir) {
  const dotGit = path.join(dir, '.git');
  try {
    if (fs.statSync(dotGit).isDirectory()) return fs.existsSync(path.join(dotGit, 'HEAD'));
    return fs.readFileSync(dotGit, 'utf8').startsWith('gitdir:');
  } catch {
    return false;
  }
}

// O que o git ignora (cache de editor, anexo baixado) não diz que o repositório é do território.
// Os versionados respondem quase sempre; os novos só são listados quando eles não bastam.
// Submódulo e clone aninhado saem do `ls-files` só como pasta: a busca entra neles, cada um com o
// próprio git, na profundidade que resta. Sem `.git` próprio (submódulo não inicializado) não há o
// que ler ali: quem responde é o repositório de fora, com a mesma pasta de novo.
// null: não é repositório git, ou a raiz é pasta que o repositório de cima ignora; quem chama varre
// o disco.
function temExtensaoNoGit(raiz, extensoes, nivel) {
  const alcanca = (pastas) => nivel + pastas.length <= PROFUNDIDADE_MAX && !pastas.some((p) => IGNORADAS.has(p));
  let vazio = true;
  for (const modo of [['--cached', '--stage'], ['--others', '--exclude-standard']]) {
    const saida = gitDeHook(raiz, ['ls-files', '-z', ...modo]);
    if (saida === null) return null;
    const aninhados = [];
    for (const linha of saida.split('\0')) {
      if (!linha) continue;
      vazio = false;
      const rel = modo[0] === '--cached' ? linha.slice(linha.indexOf('\t') + 1) : linha;
      if (rel.endsWith('/') || (rel !== linha && linha.startsWith('160000 '))) {
        aninhados.push(rel.split('/').filter(Boolean));
      } else if (extensoes.includes(path.posix.extname(rel).toLowerCase()) && alcanca(rel.split('/').slice(0, -1))) {
        return true;
      }
    }
    const entrar = aninhados.filter((p) => alcanca(p) && temGitProprio(path.join(raiz, ...p)));
    if (entrar.some((p) => temExtensao(path.join(raiz, ...p), extensoes, nivel + p.length))) return true;
  }
  return vazio && !temGitProprio(raiz) && gitDeHook(raiz, ['check-ignore', '.']) !== null ? null : false;
}

function temExtensao(raiz, extensoes, nivel = 0) {
  const noGit = temExtensaoNoGit(raiz, extensoes, nivel);
  return noGit === null ? temExtensaoNoDisco(raiz, extensoes, nivel) : noGit;
}

function temExtensaoNoDisco(dir, extensoes, nivel) {
  if (nivel > PROFUNDIDADE_MAX) return false;
  let entradas;
  try {
    entradas = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const e of entradas) {
    if (e.isDirectory()) {
      if (!IGNORADAS.has(e.name) && temExtensaoNoDisco(path.join(dir, e.name), extensoes, nivel + 1)) return true;
    } else if (extensoes.includes(path.extname(e.name).toLowerCase())) {
      return true;
    }
  }
  return false;
}

function detecta(t, raiz) {
  const d = (t.manifesto && t.manifesto.deteccao) || {};
  const exts = (Array.isArray(d.extensoes) ? d.extensoes : []).filter((x) => typeof x === 'string').map((x) => x.toLowerCase());
  if (exts.length && temExtensao(raiz, exts)) return true;
  return (Array.isArray(d.arquivos) ? d.arquivos : []).some((a) => typeof a === 'string' && fs.existsSync(path.join(raiz, a)));
}

function lerApontamento(raiz) {
  try {
    const linha = fs.readFileSync(path.join(raiz, '.rainforest', 'territorio'), 'utf8').split(/\r?\n/)[0].trim();
    return linha || null;
  } catch {
    return null;
  }
}

// Candidato invalido so derruba o script quando seria o territorio deste repositorio.
function resolver(candidatos, raiz, apontado) {
  const casaComRepo = (t) => (apontado ? !!t.manifesto && t.manifesto.nome === apontado : !!t.manifesto && detecta(t, raiz));
  for (const t of candidatos) {
    if (t.invalido && !casaComRepo(t)) { console.error(`aviso: plugin ${t.plugin} ignorado: ${t.invalido}`); continue; }
    if (casaComRepo(t)) return t;
  }
  return null;
}

module.exports = {
  configDir,
  desabilitados,
  lerRegistro,
  pluginsDisponiveis,
  validarConducao,
  validarForma,
  descobrirCandidatos,
  temExtensao,
  detecta,
  lerApontamento,
  resolver,
};
