/**
 * Predicado de condução (D1 a D3 do design docs/rainforest/design/2026-12-26-rainforest-conduz-protheus.md).
 *
 * `conducaoDe(gitTop, { gravando })` diz se o repositório é conduzido pelo rainforest: há trilho
 * protheus (`*.gates.json` em docs/plans, na raiz ou numa pasta do primeiro nível) E um mapa de
 * território instalado com o bloco `conducao`, E a config `fluxo` não está em `false`.
 *
 * Roda dentro de hook, a cada gravação: a checagem barata (`temTrilhoProtheus`) vem primeiro e
 * nada do registro de plugins é lido quando ela falha. Devolve o bloco da condução ou null; nunca
 * lança e nunca escreve no stdout. Avisos vão ao stderr (mapa ilegível, por `avaliar`: A5).
 *
 * Sem efeito colateral além do negativo da varredura, em `<git common dir>/rainforest-conducao.json`
 * por 24 h (D2): sem extensão exclusiva o repositório não é ADVPL, e a varredura não se repete.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { gitDeHook } = require('./resolver-executavel.cjs');
const { pastasDePlans } = require('./caminho-leve.cjs');
const { ligado } = require('./config.cjs');
const { lerRegistro, descobrirCandidatos, detecta, lerApontamento } = require('./territorio.cjs');

const UM_DIA_MS = 24 * 3600 * 1000;
const NEGATIVOS = 'rainforest-conducao.json';

// Trilho protheus: algum `*.gates.json` em <topo>/docs/plans ou em <topo>/<pasta>/docs/plans.
// Só listagem de diretório: é a checagem barata que vem antes de qualquer leitura de registro.
function temTrilhoProtheus(gitTop) {
  const dirs = [path.join(gitTop, 'docs', 'plans'), ...pastasDePlans(gitTop)];
  return dirs.some((d) => {
    try {
      return fs.readdirSync(d).some((f) => f.endsWith('.gates.json'));
    } catch {
      return false;
    }
  });
}

// Mapas válidos que declaram `conducao`. Um mapa ilegível não entra aqui: sai como aviso em `avaliar` (A5).
function mapasComConducao(todos) {
  return todos.filter((t) => t.manifesto && !t.invalido && t.manifesto.conducao !== undefined);
}

// A5: território instalado que não lê não some em silêncio. Aviso no stderr, uma vez por raiz e por
// processo. O resultado (sem mapa) não muda: quem decide é o resto de `avaliar`.
const avisados = new Set();
function avisarIlegiveis(todos) {
  for (const t of todos) {
    if (!t.invalido || avisados.has(t.raiz)) continue;
    avisados.add(t.raiz);
    console.error(`aviso: conducao ignorada no territorio ${t.plugin}: ${t.invalido}`);
  }
}

function exclusivasDe(t) {
  return t.manifesto.conducao.extensoes_exclusivas.map((x) => x.toLowerCase());
}

function conducaoDoMapa(t) {
  const c = t.manifesto.conducao;
  return {
    estado: c.estado,
    docs: c.docs,
    extensoes_exclusivas: [...c.extensoes_exclusivas],
    escritor: c.escritor,
    nome: t.manifesto.nome,
    raizPlugin: t.raiz,
  };
}

// Versão do plugin no registro: entra na chave do negativo, então plugin novo o invalida.
function versaoDo(raiz) {
  for (const lista of Object.values(lerRegistro())) {
    for (const item of Array.isArray(lista) ? lista : []) {
      if (item && item.installPath === raiz) return String(item.version || '');
    }
  }
  return '';
}

function chaveDoNegativo(gitTop, t) {
  return `${gitTop}|${t.raiz}|${versaoDo(t.raiz)}`;
}

// Arquivo do negativo no git common dir (compartilhado entre worktrees). null fora de repo git.
function arquivoDosNegativos(gitTop) {
  const saida = gitDeHook(gitTop, ['rev-parse', '--git-common-dir']);
  if (saida === null || !saida.trim()) return null;
  return path.resolve(gitTop, saida.trim(), NEGATIVOS);
}

// Erro de leitura devolve vazio: o pior caso é repetir a varredura.
function lerNegativos(arq) {
  try {
    const dados = JSON.parse(fs.readFileSync(arq, 'utf8'));
    return dados && typeof dados === 'object' && !Array.isArray(dados) ? dados : {};
  } catch {
    return {};
  }
}

// Erro de escrita não muda o resultado: só deixa de guardar o negativo.
function gravarNegativos(arq, dados) {
  try {
    fs.writeFileSync(arq, JSON.stringify(dados));
  } catch {
    // sem gravação a varredura roda de novo na próxima vez
  }
}

function negativoFresco(dados, chave, agora) {
  const quando = dados[chave];
  return typeof quando === 'number' && agora - quando < UM_DIA_MS;
}

function avaliar(gitTop, gravando) {
  if (!temTrilhoProtheus(gitTop)) return null;
  const todos = descobrirCandidatos();
  avisarIlegiveis(todos);
  const candidatos = mapasComConducao(todos);
  if (candidatos.length === 0) return null;
  if (!ligado('fluxo', { projeto: gitTop })) return null;

  // Apontamento `.rainforest/territorio` vale antes da detecção por extensão (D2).
  const apontado = lerApontamento(gitTop);
  if (apontado) {
    const t = candidatos.find((c) => c.manifesto.nome === apontado);
    return t ? conducaoDoMapa(t) : null;
  }

  const arq = arquivoDosNegativos(gitTop);

  // Gravar arquivo de extensão exclusiva responde pelo mapa sem varrer e descarta o negativo (D2).
  const ext = gravando ? path.extname(gravando).toLowerCase() : '';
  if (ext) {
    const t = candidatos.find((c) => exclusivasDe(c).includes(ext));
    if (t) {
      if (arq) {
        const dados = lerNegativos(arq);
        const chave = chaveDoNegativo(gitTop, t);
        if (chave in dados) {
          delete dados[chave];
          gravarNegativos(arq, dados);
        }
      }
      return conducaoDoMapa(t);
    }
  }

  // Negativo guardado por 24 h dispensa a varredura; positivo não se guarda.
  const dados = arq ? lerNegativos(arq) : {};
  const agora = Date.now();
  let mudou = false;
  for (const t of candidatos) {
    const chave = chaveDoNegativo(gitTop, t);
    if (negativoFresco(dados, chave, agora)) continue;
    if (detecta(t, gitTop)) return conducaoDoMapa(t);
    dados[chave] = agora;
    mudou = true;
  }
  if (mudou && arq) gravarNegativos(arq, dados);
  return null;
}

// Roda em hook: qualquer erro inesperado vira "não é conduzido", o comportamento sem mapa (D2).
function conducaoDe(gitTop, { gravando } = {}) {
  try {
    return avaliar(gitTop, gravando);
  } catch {
    return null;
  }
}

// A2: extensões exclusivas de todo mapa instalado, sem validar nada. É um filtro folgado para a trava
// de extensão: quem decide é `conducaoDe`. Leitura silenciosa (sem aviso, D2); erro pula o item e nunca lança.
function extensoesExclusivasInstaladas() {
  const exts = new Set();
  try {
    for (const lista of Object.values(lerRegistro())) {
      for (const item of Array.isArray(lista) ? lista : []) {
        try {
          const mapa = JSON.parse(fs.readFileSync(path.join(item.installPath, 'territorio.json'), 'utf8'));
          const lidas = mapa && mapa.conducao && mapa.conducao.extensoes_exclusivas;
          if (Array.isArray(lidas)) for (const x of lidas) if (typeof x === 'string') exts.add(x.toLowerCase());
        } catch {
          // item sem mapa legível: pula
        }
      }
    }
  } catch {
    // registro ilegível: nenhuma extensão exclusiva
  }
  return exts;
}

module.exports = { conducaoDe, temTrilhoProtheus, extensoesExclusivasInstaladas };
