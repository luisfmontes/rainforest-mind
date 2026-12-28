#!/usr/bin/env node
/**
 * Caminho leve: o leitor compartilhado do registro `leve` (D6, D7 do design
 * docs/rainforest/design/2026-10-08-fluxo-pulado-bloqueio.md).
 *
 * `scripts/estado.cjs leve --motivo "<por quê>"` grava o registro; este módulo o lê.
 * Os dois lados usam o mesmo casamento de branch, o mesmo predicado de "só leve" e o
 * mesmo mapa do trilho protheus, por isso moram aqui — uma cópia só.
 *
 * Onde o registro mora (D6):
 *   - trilho rainforest: no arquivo de estado versionado da branch,
 *     docs/rainforest/estado/*.json, no campo `leve`;
 *   - trilho protheus: no mapa `rainforest-leve.json` sob o git-common-dir
 *     (branch -> registro), fora da árvore de trabalho.
 *
 * Falha fecha: erro de leitura devolve null, ou seja, a branch não ganha o leve.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { caminhoExecutavel, gitDeHook } = require('./resolver-executavel.cjs');
const { casaSlugComBranch } = require('./slug-branch.cjs');

// Estágios que fazem um arquivo de estado ser fluxo. Espelha os de scripts/estado.cjs;
// a bateria confere a divergência com um `novo()` real.
const CHAVES_DO_FLUXO = ['arqueologia', 'design', 'plano', 'executar', 'revisar', 'verificar', 'fechar'];

/** Arquivo só com `leve` não é fluxo: nenhum bloco de estágio existe nele. */
function soLeve(estado) {
  if (!estado || typeof estado !== 'object' || estado.leve === undefined) return false;
  return !CHAVES_DO_FLUXO.some((k) => estado[k] !== undefined);
}

/** O casamento exato do `resolver` de hooks/lib/estagio-ativo.cjs (`casaSlugComBranch` de
 *  ./slug-branch.cjs): slug inteiro, sem a data ou sem o `fluxo-N-` casa com a branch sem o
 *  prefixo até a primeira barra. A forma de tarefa paralela `fluxo/<slug>-t<n>` (#613) fica de
 *  fora de propósito: o leve é um hotfix numa branch só, e não convive com tarefa paralela. */
function casaComBranch(slug, branchBase) {
  return casaSlugComBranch(slug, branchBase) === 'exato';
}

/** Registro válido: motivo texto e não vazio. Motivo vazio gravado à mão não libera a branch. */
function leveValido(registro) {
  return registro && typeof registro.motivo === 'string' && registro.motivo.trim() !== '' ? registro : null;
}

/** Mapa do trilho protheus no git-common-dir (compartilhado entre worktrees). null se não é repo. */
function caminhoMapaProtheus(cwd) {
  const r = spawnSync(caminhoExecutavel('git'), ['rev-parse', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  if (r.status !== 0) return null;
  return path.resolve(cwd, r.stdout.trim(), 'rainforest-leve.json');
}

function lerLeveRainforest(gitTop, branchBase) {
  const dir = path.join(gitTop, 'docs', 'rainforest', 'estado');
  if (!fs.existsSync(dir)) return null;
  let arquivos;
  try {
    arquivos = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch (_) {
    return null;
  }
  for (const arquivo of arquivos) {
    if (!casaComBranch(arquivo.replace(/\.json$/, ''), branchBase)) continue;
    let estado;
    try {
      estado = JSON.parse(fs.readFileSync(path.join(dir, arquivo), 'utf8'));
    } catch (_) {
      continue; // JSON ilegível não carrega leve
    }
    const leve = leveValido(estado && estado.leve);
    if (leve) return leve;
  }
  return null;
}

function lerLeveProtheus(gitTop, branch) {
  const arq = caminhoMapaProtheus(gitTop);
  if (!arq || !fs.existsSync(arq)) return null;
  let mapa;
  try {
    mapa = JSON.parse(fs.readFileSync(arq, 'utf8'));
  } catch (_) {
    return null;
  }
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) return null;
  return leveValido(mapa[branch]);
}

/** Registro `leve` da branch, ou null. Lê os dois trilhos; o primeiro válido vale. */
function leveDaBranch({ gitTop, branch }) {
  if (!gitTop || !branch) return null;
  const branchBase = branch.replace(/^.*?\//, '');
  return lerLeveRainforest(gitTop, branchBase) || lerLeveProtheus(gitTop, branch);
}

const UM_DIA_MS = 24 * 3600 * 1000;

/** Um `.gates.json` decide sozinho se a branch está num fluxo protheus aberto (D10). Campo
 *  `branch` no topo: decide pela igualdade com a branch atual, sem olhar o mtime. Sem o campo:
 *  cai na recência pelo git (`recenciaPeloGit`). */
function gateAbreFluxo(dados, { branch, recente }) {
  if (typeof dados.branch === 'string') return dados.branch === branch;
  return recente();
}

/** Diretórios `<gitTop>/<pasta>/docs/plans` das pastas de primeiro nível que não começam com
 *  `.` (portaria-publicacao D1, parte 1): repositório multi-cliente guarda o plano e o
 *  `.gates.json` na pasta do cliente. Pasta com ponto (`.claude/worktrees`, `.git`) fica fora,
 *  para um worktree aninhado não abrir o trilho do principal; symlink para pasta também. */
function pastasDePlans(gitTop) {
  let entradas;
  try {
    entradas = fs.readdirSync(gitTop, { withFileTypes: true });
  } catch (_) {
    return [];
  }
  return entradas
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => path.join(gitTop, e.name, 'docs', 'plans'));
}

const gitEm = gitDeHook;

/** Recência dos `.gates.json` pelo git (zerar-issues-21 D1). `commitados`: caminhos que algum
 *  commit das últimas 24 h tocou. `sujos`: modificados, não rastreados ou ignorados, que o
 *  checkout não grava e por isso valem pelo mtime. Caminhos relativos a gitTop, com `/` e em
 *  minúsculas. null quando o git não responde (sem commit, sem git): aí a recência não abre. */
function recenciaPeloGit(gitTop, agora) {
  const desde = new Date(agora - UM_DIA_MS).toISOString();
  const log = gitEm(gitTop, ['-c', 'core.quotepath=false', 'log', `--since=${desde}`, '--format=', '--name-only', '-z', '--', '*.gates.json']);
  const status = gitEm(gitTop, ['-c', 'core.quotepath=false', 'status', '--porcelain', '-z', '--untracked-files=all', '--ignored=matching', '--', '*.gates.json']);
  if (log === null || status === null) return null;
  const commitados = new Set(log.split(/[\0\n]/).filter(Boolean).map((p) => p.toLowerCase()));
  const sujos = new Set();
  // Revisor do fluxo (zerar-issues-21): pasta inteira ignorada sai como `!! docs/plans/`, nunca
  // pelo arquivo; o que estiver dentro dela vale pelo mtime, como o ignorado por arquivo.
  const pastasSujas = [];
  const itens = status.split('\0');
  for (let i = 0; i < itens.length; i++) {
    const item = itens[i];
    if (item.length < 4) continue;
    const caminho = item.slice(3).toLowerCase();
    if (caminho.endsWith('/')) pastasSujas.push(caminho);
    else sujos.add(caminho);
    if (item[0] === 'R' || item[0] === 'C') i++;
  }
  return { commitados, sujos, pastasSujas };
}

/** Arquivos que a branch mudou desde o merge-base com a padrão do remoto (D1, parte 2), só o
 *  COMMITADO (`base..HEAD`): mudança não commitada não prova que o plano é da branch (revisão de
 *  segurança de 2026-11-18). Set de caminhos relativos a gitTop, com `/` e em minúsculas. null
 *  quando não dá para calcular (sem remoto, sem merge-base): aí o diff não libera nada. */
function arquivosDaBranch(gitTop) {
  // origin/HEAD pode apontar para ref que não existe mais: cada candidata se confere antes de usar.
  const sym = gitEm(gitTop, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const candidatas = [sym && sym.trim(), 'origin/main', 'origin/master'].filter(Boolean);
  const padrao = candidatas.find((nome) =>
    gitEm(gitTop, ['rev-parse', '--verify', '--quiet', `refs/remotes/${nome}`]) !== null) || null;
  if (!padrao) return null;
  const base = gitEm(gitTop, ['merge-base', 'HEAD', padrao]);
  if (!base || !base.trim()) return null;
  const lista = gitEm(gitTop, ['-c', 'core.quotepath=false', 'diff', '--name-only', '--no-renames', '-z', base.trim(), 'HEAD']);
  if (lista === null) return null;
  return new Set(lista.split('\0').filter(Boolean).map((p) => p.toLowerCase()));
}

/** O `.gates.json` é desta branch quando o diff dela toca o próprio arquivo ou o plano/design que
 *  ele declara (`plan.file`, `design.doc`, ou `plan`/`design` como texto). O caminho declarado se
 *  lê relativo a gitTop e relativo à pasta que contém o `docs/plans` do arquivo (`baseDir`). */
function tocadoPelaBranch(arq, dados, gitTop, baseDir, lerDiff) {
  const declarados = [
    dados.plan && typeof dados.plan === 'object' ? dados.plan.file : null,
    dados.design && typeof dados.design === 'object' ? dados.design.doc : null,
    typeof dados.plan === 'string' ? dados.plan : null,
    typeof dados.design === 'string' ? dados.design : null,
  ].filter((v) => typeof v === 'string' && v.trim() !== '');
  const absolutos = [arq];
  for (const v of declarados) absolutos.push(path.resolve(gitTop, v), path.resolve(baseDir, v));
  const candidatos = absolutos
    .map((c) => path.relative(gitTop, c).split(path.sep).join('/').toLowerCase())
    .filter((c) => c !== '' && !c.startsWith('..') && !path.isAbsolute(c));
  const diff = lerDiff();
  if (diff === null) return false;
  return candidatos.some((c) => diff.has(c));
}

/** Trilho protheus com fluxo aberto na `branch`: algum `.gates.json` de `<gitTop>/docs/plans` ou
 *  de `<gitTop>/<pasta>/docs/plans` decide aberto — pelo `gateAbreFluxo` (recência pelo git), ou, sem campo `branch`,
 *  pelo diff da branch (portaria-publicacao D1). Pasta ou
 *  arquivo ilegível (ou JSON que não é objeto) é ignorado, não derruba a leitura. */
function protheusAberto({ gitTop, branch, agora = Date.now() }) {
  const dirs = [path.join(gitTop, 'docs', 'plans'), ...pastasDePlans(gitTop)];
  let diffCache;
  const lerDiff = () => (diffCache === undefined ? (diffCache = arquivosDaBranch(gitTop)) : diffCache);
  let recenciaCache;
  const lerRecencia = () => (recenciaCache === undefined ? (recenciaCache = recenciaPeloGit(gitTop, agora)) : recenciaCache);
  for (const dirPlans of dirs) {
    let arquivos;
    try {
      arquivos = fs.readdirSync(dirPlans);
    } catch (_) {
      continue;
    }
    const baseDir = path.dirname(path.dirname(dirPlans));
    for (const f of arquivos) {
      if (!f.endsWith('.gates.json')) continue;
      const arq = path.join(dirPlans, f);
      let dados;
      let mtimeMs;
      try {
        dados = JSON.parse(fs.readFileSync(arq, 'utf8'));
        mtimeMs = fs.statSync(arq).mtimeMs;
      } catch (_) {
        continue;
      }
      if (!dados || typeof dados !== 'object') continue;
      const rel = path.relative(gitTop, arq).split(path.sep).join('/').toLowerCase();
      const recente = () => {
        const r = lerRecencia();
        if (r === null) return false;
        const sujo = r.sujos.has(rel) || r.pastasSujas.some((p) => rel.startsWith(p));
        return sujo ? agora - mtimeMs < UM_DIA_MS : r.commitados.has(rel);
      };
      if (gateAbreFluxo(dados, { branch, recente })) return true;
      if (typeof dados.branch !== 'string' && tocadoPelaBranch(arq, dados, gitTop, baseDir, lerDiff)) return true;
    }
  }
  return false;
}

/** Repositório conduzido pelo rainforest (predicado em hooks/lib/conducao.cjs, D1 a D3 do design
 *  docs/rainforest/design/2026-12-26-rainforest-conduz-protheus.md). O require é tardio e condicionado
 *  a existir o arquivo: caixas de bateria que copiam só este módulo seguem rodando sem ele. */
function conduzido(gitTop) {
  const arq = path.join(__dirname, 'conducao.cjs');
  if (!fs.existsSync(arq)) return false;
  return require(arq).conducaoDe(gitTop) !== null;
}

// Qual trilho de fluxo o repositório segue: `rainforest`, `protheus` ou null. Mora aqui
// (e não no aviso-fluxo-comum) porque o estado.cjs também usa, e esta lib já vai junto
// dele nas baterias com sandbox (revisao-bimestral-dez, volta 2).
function detectarTrilho(gitTop) {
  // Rainforest: docs/rainforest/estado/ existe
  const dirEstado = path.join(gitTop, 'docs', 'rainforest', 'estado');
  if (fs.existsSync(dirEstado)) {
    return 'rainforest';
  }

  // Repositório conduzido (mapa com `conducao` + trilho protheus; `fluxo: false` já vence em conducaoDe)
  if (conduzido(gitTop)) return 'rainforest';

  // Protheus: algum docs/plans/*.gates.json existe
  const dirPlans = path.join(gitTop, 'docs', 'plans');
  try {
    if (fs.existsSync(dirPlans)) {
      const arquivos = fs.readdirSync(dirPlans);
      if (arquivos.some(f => f.endsWith('.gates.json'))) {
        return 'protheus';
      }
    }
  } catch {}

  return null;
}

/** Há alguma pasta `docs/plans` que `protheusAberto` leria? Só para a mensagem de recusa falar do
 *  trilho protheus onde ele existe (revisão de 2026-11-18, achado 4). */
function temPastaDePlans(gitTop) {
  return [path.join(gitTop, 'docs', 'plans'), ...pastasDePlans(gitTop)].some((d) => {
    try { return fs.statSync(d).isDirectory(); } catch { return false; }
  });
}

module.exports = { leveDaBranch, leveValido, casaComBranch, soLeve, caminhoMapaProtheus, protheusAberto, temPastaDePlans, detectarTrilho, conduzido, pastasDePlans };
