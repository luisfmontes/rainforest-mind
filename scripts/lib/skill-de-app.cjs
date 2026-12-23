'use strict';
// Conferidor da skill de verificação de app (plano 2026-12-21, tarefa 1).
//
// POR QUE EXISTE. A skill `verificar-<app>` é a receita que o agente segue para
// subir, dirigir e limpar um app. Seção que falta, marcador que ficou pendente
// ou comando que mata processo pelo nome só aparecem quando a verificação já
// quebrou, no meio de uma sessão. Aqui a pasta é recusada antes, com arquivo e
// linha, e a recusa aparece no commit.
//
// Lê a pasta e devolve as recusas. Sem git e sem rede. Quem reconhece "matar por
// nome" é o predicado do gate-matar-por-nome, para os dois não discordarem.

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

// Formas que valem em qualquer texto de código, inclusive com o comando partido em argumentos:
// spawn('taskkill', ['/F', '/IM', 'node.exe']). O resto quem reconhece é o gate (formaPorNome).
const ENCERRA_POR_NOME = [
  /\btaskkill\b[^\n;&|]*(?:(?<!\w)[-/]{1,2}im(?![a-z])|\bimagename\b)/i,
  /\bpkill\b/,
  /\bkillall\b/,
  /\bStop-Process\b[^\n;&|]*-(Name|ProcessName)\b/i,
];

// Comentário por linguagem: comando ali está desligado. No shell, "*)" é ramo de case, não comentário.
const COMENTARIO = {
  shell: /^\s*#/,
  cmd: /^\s*(?:::|@?rem\b)/i,
  codigo: /^\s*(?:#|\/\/|\*)/,
  md: /^\s*(?:#|\/\/|\*(?!\s*\)))/,
};
const TIPO_DE_SCRIPT = {
  '.sh': 'shell', '.bash': 'shell', '.ps1': 'shell', '.cmd': 'cmd', '.bat': 'cmd',
  '.cjs': 'codigo', '.mjs': 'codigo', '.js': 'codigo', '.ts': 'codigo', '.py': 'codigo',
};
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

// O que pode vir antes da cerca: recuo, citação (>) e marcador de lista, em qualquer combinação.
const ANTES_DA_CERCA = '(?:[ \\t]|>|[-*+][ \\t]|\\d+[.)][ \\t])*';
// Cerca de crases não tem outra crase na linha: ```x``` é código dentro do texto.
const ABRE_CERCA = new RegExp(`^(${ANTES_DA_CERCA})(\`{3,}(?!.*\`)|~{3,})`);
const FECHA_CERCA = /^([ \t>]*)(`{3,}|~{3,})\s*$/;

// Apaga da linha os comentários HTML fora de crases. Devolve o que sobra e se um comentário ficou
// aberto. "<!--" sem "-->" no resto do texto é texto.
function tirarComentario(t, fechaDepois) {
  let saida = '';
  let resto = t;
  for (;;) {
    const m = /(`+)[^`\n]+\1|<!--/.exec(resto);
    if (!m) return { t: saida + resto, aberto: false };
    const antes = saida + resto.slice(0, m.index);
    const depois = resto.slice(m.index + m[0].length);
    if (m[1]) {
      saida = antes + m[0];
      resto = depois;
      continue;
    }
    const fim = depois.indexOf('-->');
    if (fim < 0) return fechaDepois ? { t: antes, aberto: true } : { t: saida + resto, aberto: false };
    saida = antes;
    resto = depois.slice(fim + 3);
  }
}

// Cada linha do .md com `t` (sem comentário HTML), `cru` (como está no arquivo) e `cerca` (dentro de
// bloco de código de três crases ou ~~~). As duas coisas saem juntas porque uma esconde a outra:
// "<!--" dentro do bloco é código, e bloco dentro de comentário não é código.
// A cerca fecha com o mesmo caractere, pelo menos o mesmo tamanho e recuo até 3 além do da abertura:
// mais recuada que isso, a linha é conteúdo do bloco.
function lerLinhas(texto) {
  const crus = texto.split(/\r?\n/);
  const ultimoFecho = crus.reduce((u, t, i) => (t.includes('-->') ? i : u), -1);
  let aberta = null;
  let comentario = false;
  return crus.map((cru, i) => {
    if (aberta !== null) {
      const f = FECHA_CERCA.exec(cru);
      if (f && f[2][0] === aberta.marca[0] && f[2].length >= aberta.marca.length && f[1].length <= aberta.recuo + 3) aberta = null;
      return { t: cru, cru, cerca: true };
    }
    let t = cru;
    if (comentario) {
      const fim = cru.indexOf('-->');
      if (fim < 0) return { t: '', cru, cerca: false };
      t = cru.slice(fim + 3);
    }
    const limpa = tirarComentario(t, ultimoFecho > i);
    comentario = limpa.aberto;
    const m = ABRE_CERCA.exec(limpa.t);
    if (m) aberta = { marca: m[2], recuo: m[1].length };
    return { t: limpa.t, cru, cerca: m !== null };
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
  if (desc.valor === '' || /^[>|][-+0-9]*(?:\s+#.*)?$/.test(desc.valor)) {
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
// Link em comentário, em bloco de código ou entre crases não é link.
function conferirIndice(fdir, texto, funcs, out) {
  const citados = new Map();
  lerLinhas(texto).forEach((l, i) => {
    if (l.cerca) return;
    for (const m of l.t.replace(/(`+)[^`\n]+\1/g, '').matchAll(/\]\(([^)\s]*\.md(?:#[^)\s]*)?)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g)) {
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

// O predicado do gate, carregado só quando há comando a conferir: `detectar` não precisa dele.
function formaPorNome(comando) {
  return require('../../hooks/gate-matar-por-nome.cjs').formaPorNome(comando);
}

// `kill <nome>` só encerra por nome no PowerShell. Em código e em texto entre aspas costuma ser prosa.
const FORMA_SO_DE_SHELL = 'kill <nome>';

function encerraPorNome(t, tipo) {
  if (ENCERRA_POR_NOME.some((re) => re.test(t))) return true;
  // Citação (">") e prompt ("$" ou "PS ...>") não fazem parte do comando.
  const forma = formaPorNome(t.replace(/^\s*(?:(?:>|\$|PS[^>]*>)\s+)+/, ''));
  if (forma && (forma !== FORMA_SO_DE_SHELL || tipo !== 'codigo')) return true;
  // Comando dentro de string: execSync("kill $(pgrep node)"). A barra casa de uma forma só, senão aspa sem par
  // seguida de muitas barras não termina; a última pode vir solta antes do fecho, como em 'C:\app\' no PowerShell.
  // A string não atravessa fim de linha, nem o CR sozinho e o U+2028, que a separação em linhas não corta.
  return [...t.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\r\n\u2028\u2029])*\\?)\1/g)].some((m) => {
    const dentro = formaPorNome(m[2]);
    return dentro !== null && dentro !== FORMA_SO_DE_SHELL;
  });
}

// Linha que termina em \, crase, ^ ou | continua na de baixo: vira um comando só, na linha em que começa.
function juntarContinuacao(linhas, i) {
  let t = linhas[i].t;
  for (let j = i + 1; j < linhas.length && linhas[j].cerca && /(?:[\\^|]|\s`)\s*$/.test(t); j++) {
    t = `${t.replace(/[\\^`]\s*$/, '')} ${linhas[j].t.trim()}`;
  }
  return t;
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
  const md = ext === '.md';
  const tipo = md ? 'md' : TIPO_DE_SCRIPT[ext];
  if (!tipo) return;
  const texto = lerTexto(path.join(pasta, rel));
  const linhas = md ? lerLinhas(texto) : texto.split(/\r?\n/).map((t) => ({ t, cru: t, cerca: true }));
  linhas.forEach((l, i) => {
    if (md) {
      for (const re of MARCADORES) {
        const m = re.exec(l.cru);
        if (m) out.push([rel, i + 1, `marcador por preencher: "${m[0]}"`]);
      }
    }
    if (!l.cerca || COMENTARIO[tipo].test(l.t)) return;
    if (encerraPorNome(l.t, tipo) || encerraPorNome(juntarContinuacao(linhas, i), tipo)) {
      out.push([rel, i + 1, `encerra processo por nome: "${l.t.trim()}"`]);
    }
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
    const linhasSkill = lerLinhas(lerTexto(skill));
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
    const linhas = lerLinhas(lerTexto(path.join(fdir, f)));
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
