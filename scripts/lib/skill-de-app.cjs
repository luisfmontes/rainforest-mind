'use strict';
// Conferidor da skill de verificação de app (plano 2026-12-21, tarefa 1).
//
// POR QUE EXISTE. A skill `verificar-<app>` é a receita que o agente segue para
// subir, dirigir e limpar um app. Seção que falta, marcador que ficou pendente
// ou comando que mata processo pelo nome só aparecem quando a verificação já
// quebrou, no meio de uma sessão. Aqui a pasta é recusada antes, com arquivo e
// linha, e a recusa aparece no commit.
//
// Só fs e path: lê a pasta e devolve as recusas. Sem git e sem rede.

const fs = require('fs');
const path = require('path');

const SECOES_SKILL = ['Subir', 'Conferir', 'Dirigir', 'Prova', 'Limpar', 'Ajudantes'];
const SECOES_FUNCIONALIDADE = ['Partes', 'Como chegar', 'Como dirigir', 'Armadilhas'];

// Marcadores de algo por preencher. TODO: e TBD pedem caixa exata; "a definir"
// vale em qualquer caixa porque é prosa escrita à mão, e só como palavra inteira:
// "para definir" é frase comum.
const MARCADORES = [
  /\bTODO:/,
  /\bTBD\b/,
  /\bFIXME\b/,
  /(?<!\p{L})a definir(?!\p{L})/iu,
  /<app>/,
  /<comando>/,
  /<funcionalidade>/,
  /<preencher[^>]*>/i,
];

// Comandos que encerram processo pelo nome: podem matar o que não é deste agente.
const ENCERRA_POR_NOME = [
  /\btaskkill\b[^\n]*\/\/?im(?![a-z])/i,
  /\bpkill\b/,
  /\bkillall\b/,
  /\bStop-Process\b[^\n]*-(Name|ProcessName)\b/i,
];

const EXTENSOES_SCRIPT = ['.sh', '.cjs', '.mjs', '.js', '.ts', '.py', '.ps1'];
const ARQ_INDICE = 'funcionalidades/README.md';

function ehArquivo(p) {
  return fs.existsSync(p) && fs.statSync(p).isFile();
}

function ehPasta(p) {
  return fs.existsSync(p) && fs.statSync(p).isDirectory();
}

// BOM sai antes de qualquer conta de linha; CRLF e LF valem igual.
function lerTexto(arq) {
  return fs.readFileSync(arq, 'utf8').replace(/^\uFEFF/, '');
}

// Comentário HTML some, mas as quebras de linha ficam, para a linha dos achados não mudar.
// Trecho entre crases na mesma linha é texto: "<!--" citado ali não abre comentário.
function semComentarios(texto) {
  return texto.replace(/(`+)[^`\n]+\1|<!--[\s\S]*?-->/g, (m, crases) => (crases ? m : m.replace(/[^\n]/g, '')));
}

// O que pode vir antes da cerca: recuo, citação (>) e marcador de lista, em qualquer combinação.
const ANTES_DA_CERCA = '(?:[ \\t]|>|[-*+][ \\t]|\\d+[.)][ \\t])*';
// Cerca de crases não tem outra crase na linha: ```x``` é código dentro do texto.
const ABRE_CERCA = new RegExp(`^(${ANTES_DA_CERCA})(\`{3,}(?!.*\`)|~{3,})`);
const FECHA_CERCA = /^([ \t>]*)(`{3,}|~{3,})\s*$/;

// Marca cada linha como dentro de bloco de código cercado (três crases ou ~~~).
// A cerca fecha com o mesmo caractere, pelo menos o mesmo tamanho e recuo até 3 além do da abertura:
// mais recuada que isso, a linha é conteúdo do bloco.
function linhasComCerca(texto) {
  let aberta = null;
  return texto.split(/\r?\n/).map((t) => {
    if (aberta === null) {
      const m = ABRE_CERCA.exec(t);
      if (m) aberta = { marca: m[2], recuo: m[1].length };
      return { t, cerca: m !== null };
    }
    const f = FECHA_CERCA.exec(t);
    if (f && f[2][0] === aberta.marca[0] && f[2].length >= aberta.marca.length && f[1].length <= aberta.recuo + 3) aberta = null;
    return { t, cerca: true };
  });
}

// Valor do campo do frontmatter sem aspas em volta: name: "x" conta como x.
function limparValor(s) {
  return s.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
}

function conferirFrontmatter(linhas, nomePasta, out) {
  const fim = linhas.findIndex((t, i) => i > 0 && t.trimEnd() === '---');
  if (linhas[0].trimEnd() !== '---' || fim < 0) {
    out.push(['SKILL.md', 1, 'frontmatter ausente']);
    return;
  }
  const campos = {};
  for (let i = 1; i < fim; i++) {
    const m = /^(name|description):(.*)$/.exec(linhas[i]);
    if (m && campos[m[1]] === undefined) campos[m[1]] = { valor: limparValor(m[2]), linha: i + 1 };
  }
  const nome = campos.name || { valor: '', linha: 1 };
  if (nome.valor !== nomePasta) {
    out.push(['SKILL.md', nome.linha, `name "${nome.valor}" não é o nome da pasta "${nomePasta}"`]);
  }
  // Descrição só vale numa linha: > e | (também >-, |+, >2) mandam o texto para as linhas de baixo, que não são lidas.
  const desc = campos.description || { valor: '', linha: 1 };
  if (desc.valor === '' || /^[>|][-+0-9]*$/.test(desc.valor)) {
    out.push(['SKILL.md', desc.linha, 'description vazia']);
  }
}

// Seção vazia: até o próximo "## " só há linha em branco ou título "###". Bloco de código conta como conteúdo.
function secaoVazia(linhas, i) {
  for (let j = i + 1; j < linhas.length; j++) {
    const l = linhas[j];
    if (!l.cerca && l.t.startsWith('## ')) break;
    if (l.cerca) return false;
    const t = l.t.trim();
    if (t === '' || t.startsWith('###')) continue;
    return false;
  }
  return true;
}

function conferirSecoes(linhas, nomes, arquivo, out) {
  for (const nome of nomes) {
    const titulos = [];
    linhas.forEach((l, i) => {
      if (!l.cerca && l.t.startsWith('## ') && l.t.slice(3).trim() === nome) titulos.push(i);
    });
    if (titulos.length === 0) {
      out.push([arquivo, 1, `falta a seção "## ${nome}"`]);
      continue;
    }
    if (titulos.length > 1) out.push([arquivo, titulos[1] + 1, `seção "## ${nome}" repetida`]);
    if (secaoVazia(linhas, titulos[0])) out.push([arquivo, titulos[0] + 1, `seção "## ${nome}" vazia`]);
  }
}

// Índice: cada funcionalidade tem link, cada link aponta para arquivo que existe, e nenhum link se repete.
// Link com :// ou que sai da pasta fica de fora. Título depois do caminho é aceito.
function conferirIndice(fdir, texto, funcs, out) {
  const citados = new Map();
  texto.split(/\r?\n/).forEach((t, i) => {
    for (const m of t.matchAll(/\]\(([^)\s]*\.md(?:#[^)\s]*)?)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g)) {
      if (m[1].includes('://')) continue;
      const nome = m[1].split('#')[0].replace(/^\.\//, '');
      if (nome.includes('/')) continue;
      if (citados.has(nome)) out.push([ARQ_INDICE, i + 1, `"${nome}" repetido no índice`]);
      else citados.set(nome, i + 1);
    }
  });
  for (const [nome, linha] of citados) {
    if (!ehArquivo(path.join(fdir, nome))) out.push([ARQ_INDICE, linha, `o índice cita "${nome}", que não existe`]);
  }
  for (const f of funcs) {
    if (!citados.has(f)) out.push([ARQ_INDICE, 1, `funcionalidade "${f}" fora do índice`]);
  }
}

function encerraPorNome(t) {
  // Linha de comentário de script não conta: o comando está desligado.
  if (/^\s*(#|\/\/|\*)/.test(t)) return false;
  if (ENCERRA_POR_NOME.some((re) => re.test(t))) return true;
  return /Get-Process/i.test(t) && /\|\s*Stop-Process/i.test(t) && !/-Id\b/i.test(t);
}

function listarArquivos(pasta, rel) {
  const out = [];
  for (const e of fs.readdirSync(path.join(pasta, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listarArquivos(pasta, r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

// Marcadores e comandos que matam processo, em todo .md e em todo script da pasta.
// Em .md só vale dentro de bloco de código: prosa pode dizer "nunca use pkill".
function conferirArquivo(pasta, rel, out) {
  const ext = path.extname(rel).toLowerCase();
  if (ext !== '.md' && !EXTENSOES_SCRIPT.includes(ext)) return;
  const linhas = linhasComCerca(lerTexto(path.join(pasta, rel)));
  linhas.forEach((l, i) => {
    if (ext === '.md') {
      for (const re of MARCADORES) {
        const m = re.exec(l.t);
        if (m) out.push([rel, i + 1, `marcador por preencher: "${m[0]}"`]);
      }
      if (!l.cerca) return;
    }
    if (encerraPorNome(l.t)) out.push([rel, i + 1, `encerra processo por nome: "${l.t.trim()}"`]);
  });
}

// SKILL.md primeiro, depois os outros arquivos por nome, e dentro de cada um pela linha.
function ordenar(out) {
  const rank = (a) => (a === 'SKILL.md' ? 0 : 1);
  return out.sort((x, y) => {
    if (rank(x[0]) !== rank(y[0])) return rank(x[0]) - rank(y[0]);
    if (x[0] !== y[0]) return x[0] < y[0] ? -1 : 1;
    return x[1] - y[1];
  });
}

/**
 * Confere uma pasta de skill. Devolve [{ arquivo, linha, motivo }], vazia quando conforme.
 * Quem chama é a CLI, que já recusa pasta inexistente e pasta sem SKILL.md.
 */
function conferirPasta(pasta) {
  const out = [];
  const nomePasta = path.basename(path.resolve(pasta));
  const skill = path.join(pasta, 'SKILL.md');
  if (!ehArquivo(skill)) {
    out.push(['SKILL.md', 1, 'frontmatter ausente']);
  } else {
    const linhasSkill = linhasComCerca(semComentarios(lerTexto(skill)));
    conferirFrontmatter(linhasSkill.map((l) => l.t), nomePasta, out);
    conferirSecoes(linhasSkill, SECOES_SKILL, 'SKILL.md', out);
  }

  const fdir = path.join(pasta, 'funcionalidades');
  const temDir = ehPasta(fdir);
  const funcs = temDir
    ? fs.readdirSync(fdir).filter((n) => n.endsWith('.md') && n !== 'README.md' && ehArquivo(path.join(fdir, n))).sort()
    : [];
  const readme = path.join(fdir, 'README.md');
  const temReadme = temDir && ehArquivo(readme);
  if (!temReadme) out.push([ARQ_INDICE, 1, 'falta o índice funcionalidades/README.md']);
  if (funcs.length === 0) out.push([ARQ_INDICE, 1, 'nenhuma funcionalidade mapeada']);
  if (temReadme) conferirIndice(fdir, lerTexto(readme), funcs, out);
  for (const f of funcs) {
    const linhas = linhasComCerca(semComentarios(lerTexto(path.join(fdir, f))));
    conferirSecoes(linhas, SECOES_FUNCIONALIDADE, `funcionalidades/${f}`, out);
  }

  for (const rel of listarArquivos(pasta, '')) conferirArquivo(pasta, rel, out);
  return ordenar(out).map(([arquivo, linha, motivo]) => ({ arquivo, linha, motivo }));
}

/** Pastas `.claude/skills/verificar-<nome>` com SKILL.md, em ordem alfabética, com caminho relativo e `/`. */
function detectar(raiz) {
  const base = path.join(raiz, '.claude', 'skills');
  if (!ehPasta(base)) return [];
  return fs
    .readdirSync(base)
    .filter((n) => n.startsWith('verificar-') && n.length > 'verificar-'.length)
    .filter((n) => ehPasta(path.join(base, n)) && ehArquivo(path.join(base, n, 'SKILL.md')))
    .sort()
    .map((n) => `.claude/skills/${n}`);
}

module.exports = { detectar, conferirPasta, ehPasta, SECOES_SKILL, SECOES_FUNCIONALIDADE };
