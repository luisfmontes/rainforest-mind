#!/usr/bin/env node
// @categoria: sensor
/**
 * Escritor único do `<slug>.gates.json` do time, em repositório conduzido (D12 a D15).
 *
 * Uso:
 *   node scripts/gates-time.cjs gravar --slug <s> --gate <g> --status <st> [--json '<obj>'] [--ambiente <n>] [--ok '<frase>'] [--raiz <repo>]
 *   node scripts/gates-time.cjs conferir --slug <s> [--pronto] [--raiz <repo>]
 *   node scripts/gates-time.cjs autorizar --slug <s> --ambiente <n> --ok '<frase>' [--raiz <repo>]
 *   node scripts/gates-time.cjs ambiente --slug <s> --nome <n> [--raiz <repo>]
 *
 * Exits: 0 feito; 1 uso errado; 2 recusa por regra; 3 falta algo no ambiente ou uma resposta do dev.
 *
 * O candidato vai para um arquivo temporário ao lado do alvo. Só o validador do plugin
 * (check-gates.py, instalado) aprovando o candidato troca o arquivo, por renomeação. Reprovado,
 * o arquivo anterior fica byte a byte igual e o temporário some em todo caminho de saída.
 *
 * Importável: `gravar`, `conferir`, `autorizar`, `ambiente` e `arquivosDaDemanda` devolvem
 * `{ status, mensagem }` (ou o próprio `arquivosDaDemanda`), sem chamar process.exit.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { caminhoExecutavel } = require('../hooks/lib/resolver-executavel.cjs');
const { caminhoDoc, conducaoDoEstado, destinoDentro } = require('../hooks/lib/pastas-docs.cjs');
const { lerRegistro, desabilitados } = require('../hooks/lib/territorio.cjs');
const { conferir: conferirPublicacao, ehPlaceholderInteiro } = require('./conferir-publicacao.cjs');

const TERRITORIO = path.join(__dirname, 'territorio.cjs');
const SCHEMA_VERSION = 2;
const EXT_IMAGEM = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const IDS_CREDENCIAL = new Set(['credencial', 'chave-conhecida']);
// Cabeçalho, JSON (também escapado dentro de log) e HAR, em que o valor vem no campo "value".
// O valor vai até espaço, aspa, barra ou vírgula; máscara com texto grudado cai na última opção.
const RE_AUTH = /(?:Authorization|\bvalue)\\?["']?\s*[:=]\s*\\?["']?(?:Basic|Bearer)\s+((?:<[^<>]*>|\*{3,}|\$\{?[\w:]+\}?|%\w+%)(?=[\s"'`\\,;)}\]]|$)|[^\s"'\\,]+)/gi;
// Máscara é só asterisco ou placeholder em palavras (`<redigido>`, ver ehPlaceholderInteiro):
// aceitar qualquer `<...>` deixaria passar o valor real embrulhado.
const RE_ASTERISCOS = /^\*{3,}$/;
// Referência de variável que é o valor inteiro não expõe segredo. O $NOME sem chaves só vale em
// maiúsculas: em minúsculas pode ser uma senha que começa com cifrão.
const RE_REFERENCIA = /^(?:\$[A-Z_][A-Z0-9_]*|\$\{(?:[Ee][Nn][Vv]:)?[A-Za-z_]\w*\}|\$[Ee][Nn][Vv]:[A-Za-z_]\w*|%[A-Za-z_]\w*%)$/;
// O usuário de usuario:senha; o de $env:NOME tem dois-pontos dentro dele.
const RE_USUARIO = /^(?:\$env:\w+:|\$\{env:\w+\}:|[^:]*:)/i;
// O login acaba no último arroba antes da barra e não atravessa aspa, ? nem #.
// Senha com `?` ou `#` conta; porta seguida deles (`http://h:80?a=b@c`) e query não são login.
const RE_URL_COM_LOGIN = /:\/\/([^\s/"'`?#]+|[^\s/"'`?#:]*:(?!\d+[?#]|[^\s/"'`]*[?#][\w.-]*=)[^\s/"'`]+)@/g;
// Usuário com cara de token de API: sem senha depois do dois-pontos, o segredo é o próprio usuário.
const RE_USUARIO_TOKEN = /^(?=.*\d)(?=.*[a-z])[\w.-]{16,}$/i;
// Opções do curl que levam segredo, por tipo: login (usuario:senha), cookie (a=b) e token inteiro.
const SEGREDO_DO_CURL = new Map([
  ['u', 'login'], ['U', 'login'], ['user', 'login'], ['proxy-user', 'login'],
  ['b', 'cookie'], ['cookie', 'cookie'], ['oauth2-bearer', 'token'],
]);
// Opções curtas do curl com valor: num bloco (-sSu a:b, -ua:b) o resto do bloco, ou o token seguinte, é o valor.
const CURTAS_COM_VALOR = 'AbcCdDeEFhHKmoPQrtTuUwxXyYz';
// Token de shell: aspas agrupam, e <com espaco> fica inteiro para a checagem de máscara.
// A aspa escapada (\") não abre nem fecha.
const RE_TOKEN = /(?:"(?:\\.|[^"\\])*"|'[^']*'|\\["']|<[^<>\n]*>|[^\s"'<]|["'<])+/g;
// Reserva para quando as aspas do comando não fecham como o shell as lê: a opção com segredo, onde estiver.
const RE_OPCAO_COM_SEGREDO = /(?:^|\s)(?:-[sSkLifgvINn]*([uUb])\s*|--(user|proxy-user|cookie|oauth2-bearer)(?:\s+|=))((?:<[^<>\n]*>|[^\s"'`\\<])+)/g;
// Nome do cabeçalho de cookie, com a aspa que o abre e a que o fecha (as duas são JSON).
const RE_COOKIE = /(["'`]?)\b(?:Set-)?Cookie(["']?)\s*:[^\S\r\n]*/gi;
// HAR: "name":"Cookie" e "value":"..." no mesmo objeto, nas duas ordens, e a lista "cookies":[{"name":..,"value":..}].
const RE_HAR_NOME_VALOR = /"name"\s*:\s*"(?:Set-)?Cookie"[^{}]{0,300}?"value"\s*:\s*"((?:\\.|[^"\\])*)"/gi;
const RE_HAR_VALOR_NOME = /"value"\s*:\s*"((?:\\.|[^"\\])*)"[^{}]{0,300}?"name"\s*:\s*"(?:Set-)?Cookie"/gi;
const RE_HAR_NOME_AUTH = /"name"\s*:\s*"(?:Proxy-)?Authorization"[^{}]{0,300}?"value"\s*:\s*"((?:\\.|[^"\\])*)"/gi;
const RE_HAR_AUTH_NOME = /"value"\s*:\s*"((?:\\.|[^"\\])*)"[^{}]{0,300}?"name"\s*:\s*"(?:Proxy-)?Authorization"/gi;
const RE_HAR_LISTA = /"cookies"\s*:\s*\[((?:[^\]"]|"(?:\\.|[^"\\])*")*)/gi;
// Valor JSON que não é texto (null, true, número, {}) não é cabeçalho.
const RE_JSON_SEM_TEXTO = /^(?:null|none|true|false|-?\d[\d.]*|\{\s*\})\s*(?:[,}\]\r\n]|$)/i;
// Objeto depois de cookie: ({"path":"/"}, { path: '/' } ou só a chave no fim da linha), JSON ou código.
const RE_OBJETO = /^\{\s*(?=\S)(?:["']?[\w$-]*["']?\s*:|\})/;
// Vários Set-Cookie num valor só: juntados por vírgula (fetch, .NET) ou por \n escapado (HAR).
const RE_ENTRE_SET_COOKIES = /(?:\\[rn]|,\s*)(?=[^\s=;,"'\\]+=)/;
// Quanto se lê depois de cada curl ou Cookie de uma linha: o orçamento da linha dividido pelas
// ocorrências dela. Uma linha normal se lê inteira; uma linha feita só de "curl curl curl" não trava.
const ORCAMENTO_DA_LINHA = 8 * 1024 * 1024;
const LEITURA_MINIMA = 256;
// Atributos de Set-Cookie que não são valor de cookie.
const ATRIBUTOS_COOKIE = new Set(['path', 'domain', 'expires', 'max-age', 'maxage', 'samesite', 'secure', 'httponly', 'priority', 'partitionkey']);
// Chave de credencial com o valor mascarado (asteriscos ou <redigido>), nas chaves do conferidor.
const RE_CHAVE_MASCARADA = /\b(?:(?:access|auth|refresh|api)[_-]?token|bearer|senha|password|api[_-]?key|apikey|secret|token|authorization)\\*["']?\s*[:=]\s*\\*["']?(\*{3,}|<[^<>\n]*>)(?=\\*["']|[\s,;&})\]]|$)/gi;
const RE_SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const RE_NOME_AMBIENTE = /^[a-z0-9_.-]+$/;
const FLAGS_COM_VALOR = new Set(['slug', 'gate', 'status', 'json', 'ambiente', 'ok', 'nome', 'raiz']);
const FLAGS_BOOLEANAS = new Set(['pronto']);
const SUBCOMANDOS = ['gravar', 'conferir', 'autorizar', 'ambiente'];

class Falha extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

// Ponto único de recusa do validador: quem reprova o candidato não grava.
function recusar(validacao) {
  throw new Falha(validacao.status, validacao.mensagem);
}

function hoje() {
  // Relógio LOCAL, como o estado.cjs: toISOString() é UTC e grava a data de amanhã à noite.
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function normal(nome) {
  return String(nome).trim().toLowerCase();
}

// Recusa de caminho/estado vinda de quem lê o estado vira recusa do script (exit 2).
function comRecusa(fn) {
  try {
    return fn();
  } catch (e) {
    if (e && e.recusa) throw new Falha(2, e.message);
    throw e;
  }
}

function checarSlug(slug) {
  if (slug === undefined || slug === '') throw new Falha(1, '--slug obrigatorio');
  if (!RE_SLUG.test(slug) || slug.includes('..')) {
    throw new Falha(2, 'slug invalido: so letras, digitos, ponto, traco e sublinhado, sem barra');
  }
}

function lerJson(v) {
  if (v === undefined) return {};
  let obj = v;
  if (typeof v === 'string') {
    try {
      obj = JSON.parse(v);
    } catch {
      throw new Falha(1, '--json nao e JSON valido'); // sem ecoar o conteudo
    }
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Falha(1, '--json tem de ser um objeto');
  return obj;
}

function git(raiz, args) {
  const r = spawnSync(caminhoExecutavel('git'), ['-c', 'core.quotepath=false', ...args], {
    cwd: raiz,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error || r.status !== 0) return null;
  return r.stdout;
}

function devDoGit(raiz) {
  const nome = (git(raiz, ['config', 'user.name']) || '').trim();
  if (!nome) throw new Falha(3, 'git config user.name vazio: defina o nome do dev no git antes de gravar');
  return nome;
}

// Branch padrão: a de origin/HEAD, senão main, senão master. null quando nenhuma existe.
function branchPadrao(raiz) {
  const candidatos = [];
  const sym = git(raiz, ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD']);
  if (sym && sym.trim().startsWith('refs/remotes/origin/')) {
    candidatos.push(sym.trim().slice('refs/remotes/'.length));
  }
  candidatos.push('main', 'master');
  for (const c of candidatos) {
    if (git(raiz, ['rev-parse', '--verify', '-q', c]) !== null) return c;
  }
  return null;
}

/**
 * Caminhos do diff entre o merge-base com a branch padrão e a árvore de trabalho, mais os não
 * rastreados que o git não ignora. Devolve null quando o git não responde.
 */
function arquivosDaDemanda(raiz) {
  const padrao = branchPadrao(raiz);
  if (padrao === null) return null;
  const base = git(raiz, ['merge-base', 'HEAD', padrao]);
  if (base === null || !base.trim()) return null;
  const diff = git(raiz, ['diff', '--name-only', '-z', base.trim()]);
  if (diff === null) return null;
  const novos = git(raiz, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (novos === null) return null;
  return [...new Set([...diff.split('\0'), ...novos.split('\0')].filter(Boolean))];
}

function estadoConduzido(raiz, slug) {
  const c = comRecusa(() => conducaoDoEstado(raiz, slug));
  if (!c) throw new Falha(2, `o fluxo ${slug} nao e conduzido: o estado nao tem o campo conducao`);
  return c;
}

function arquivoDeRegistro(raiz, slug) {
  return path.join(raiz, 'docs', 'rainforest', 'conducao', `${slug}.json`);
}

function lerRegistroConducao(raiz, slug) {
  let texto;
  try {
    texto = fs.readFileSync(arquivoDeRegistro(raiz, slug), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { aprovacoes: [], ambientes: [] };
    throw new Falha(3, `nao foi possivel ler o registro de conducao: ${e.code || e.message}`);
  }
  let obj;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Falha(2, 'registro de conducao existente nao e JSON valido: nao foi tocado');
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Falha(2, 'registro de conducao nao e objeto: nao foi tocado');
  // Os outros campos (plano_gerado, do plano-time) voltam junto: a gravação seguinte os reescreve.
  return {
    ...obj,
    aprovacoes: Array.isArray(obj.aprovacoes) ? obj.aprovacoes : [],
    ambientes: Array.isArray(obj.ambientes) ? obj.ambientes : [],
  };
}

// Deixa o registro pronto num temporário e devolve quem o efetiva: assim o gravar descobre que o
// registro não pode ser escrito antes de trocar o gates.json.
function prepararRegistroConducao(raiz, slug, reg) {
  const arq = comRecusa(() => destinoDentro(raiz, path.relative(raiz, arquivoDeRegistro(raiz, slug))));
  const tmp = `${arq}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(reg, null, 2) + '\n', 'utf8');
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw new Falha(3, `nao foi possivel gravar o registro de conducao: ${e.code || e.message}`);
  }
  return {
    descartar: () => fs.rmSync(tmp, { force: true }),
    efetivar: () => {
      try {
        fs.renameSync(tmp, arq);
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        throw new Falha(3, `nao foi possivel gravar o registro de conducao: ${e.code || e.message}`);
      }
    },
  };
}

// Respostas do dev vêm do território local (territorio.cjs local ler). Exit 3 = nunca respondida.
function respostaLocal(raiz, chave) {
  const r = spawnSync(process.execPath, [TERRITORIO, 'local', 'ler', '--chave', chave, '--raiz', raiz], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  if (r.status === 0) return r.stdout.trim();
  if (r.status === 3) return null;
  throw new Falha(3, `territorio local nao respondeu para ${chave} (exit ${r.status}): ${(r.stderr || '').trim()}`);
}

function semProbat(raiz) {
  const v = respostaLocal(raiz, 'sem_probat');
  if (v === null) {
    throw new Falha(3, `sem_probat nunca foi respondida. Grave a resposta: node scripts/territorio.cjs local gravar --chave sem_probat --valor sim|nao --raiz <repo>`);
  }
  return v;
}

function ambientesProprios(raiz) {
  const v = respostaLocal(raiz, 'ambientes_proprios');
  if (v === null) {
    throw new Falha(3, 'ambientes_proprios nunca foi respondida. Grave a lista: node scripts/territorio.cjs local gravar --chave ambientes_proprios --valor <nomes separados por virgula> --raiz <repo>');
  }
  return v.split(',').map(normal).filter(Boolean);
}

// Ambiente próprio (lista local) ou autorizado nesta demanda (registro). Null: é de cliente.
function classificarAmbiente(raiz, slug, nome) {
  const n = normal(nome);
  if (ambientesProprios(raiz).includes(n)) return 'proprio';
  if (lerRegistroConducao(raiz, slug).ambientes.some((a) => a && a.nome === n)) return 'autorizado';
  return null;
}

function exigeAmbiente(raiz, slug, nome) {
  if (classificarAmbiente(raiz, slug, nome) === null) {
    throw new Falha(2, `ambiente ${normal(nome)} e de cliente: sem ok proprio. Rode: node scripts/gates-time.cjs autorizar --slug ${slug} --ambiente ${normal(nome)} --ok '<frase literal do dev>'`);
  }
}

function exigeOk(ok, gate) {
  if (typeof ok !== 'string' || !ok.trim()) throw new Falha(2, `${gate} aprovado exige --ok com a frase literal do dev`);
}

function exigeExclusivo(raiz, conducao, gate) {
  const lista = arquivosDaDemanda(raiz);
  if (lista === null) throw new Falha(3, `${gate}: o git nao respondeu, nao da para ver os arquivos da demanda`);
  const exts = (Array.isArray(conducao.extensoes_exclusivas) ? conducao.extensoes_exclusivas : []).map((x) => String(x).toLowerCase());
  if (!lista.some((p) => exts.includes(path.extname(p).toLowerCase()))) {
    throw new Falha(2, `${gate}: a demanda nao tem arquivo exclusivo (${exts.join(', ')}), o gate nao se grava`);
  }
}

// Texto da evidência para o conferidor. O PowerShell grava log em UTF-16; lido como UTF-8 ele
// viraria letras intercaladas com NUL, que padrão nenhum reconhece. O que não se decodifica recusa.
function lerTexto(arquivo, rel) {
  const b = fs.readFileSync(arquivo);
  let codificacao = 'utf-8';
  if (b[0] === 0xff && b[1] === 0xfe) codificacao = 'utf-16le';
  else if (b[0] === 0xfe && b[1] === 0xff) codificacao = 'utf-16be';
  const texto = new TextDecoder(codificacao).decode(b);
  if (texto.includes('\0')) {
    throw new Falha(2, `evidencia ${rel} nao e imagem nem texto legivel (UTF-8 ou UTF-16 com BOM): nao da para conferir credencial`);
  }
  return texto;
}

const mascarado = (v) => RE_ASTERISCOS.test(v) || RE_REFERENCIA.test(v) || ehPlaceholderInteiro(v);
const semAspas = (s) => s.replace(/(?<!\\)\\*["']/g, '');
const leituraPor = (ocorrencias) => Math.max(LEITURA_MINIMA, Math.floor(ORCAMENTO_DA_LINHA / ocorrencias));

// usuario:senha com a senha à vista, ou token: com o token à vista.
function loginSemMascara(login) {
  const usuario = RE_USUARIO.exec(login);
  if (!usuario || mascarado(login)) return false;
  const depois = login.slice(usuario[0].length);
  return depois === '' ? RE_USUARIO_TOKEN.test(usuario[0].slice(0, -1)) : !mascarado(depois);
}

// Palavra solta só conta como segredo com tamanho ou dígito de segredo: "ok" e "enabled" são texto.
function pareceValor(t) {
  const palavra = t.split(/\s/, 1)[0];
  return palavra.length >= 16 || (palavra.length >= 8 && /\d/.test(palavra));
}

// Em Set-Cookie o primeiro par é o cookie; o que vem depois do ; é atributo (Priority=High), e só
// conta quando o valor parece segredo.
const semAtributos = (itens) => itens.filter((t, i) => i === 0 || pareceValor(t.slice(t.indexOf('=') + 1).trim()));

// Cookie: cada par nome=valor precisa ter o valor mascarado.
function cookieSemMascara(valor, set) {
  const itens = set ? valor.split(RE_ENTRE_SET_COOKIES).flatMap((c) => semAtributos(c.split(';'))) : valor.split(';');
  for (const item of itens) {
    const t = item.trim();
    const eq = t.indexOf('=');
    if (eq < 0 && !pareceValor(t)) continue;
    const nome = (eq >= 0 ? t.slice(0, eq) : t).trim().toLowerCase();
    if (ATRIBUTOS_COOKIE.has(nome)) continue;
    if (eq < 0 && /^System\.[\w.]+$/.test(t)) continue; // tipo do .NET que o PowerShell mostra no lugar do valor
    const v = semAspas(eq >= 0 ? t.slice(eq + 1) : t).trim();
    if (v !== '' && !mascarado(v)) return true;
  }
  return false;
}

// Textos de uma lista ou de um objeto, JSON ou código, até o que o fecha, com o que houver entre eles
// (null, número, lista aninhada). De um objeto ({"name":"sid","value":"x"}) saem os valores, menos o do nome e os
// dos atributos de cookie. Lista que não fecha se lê até o fim do trecho.
function textosDaLista(resto) {
  const textos = [];
  const peca = /["']|[\w$-]+|[[\]{},]/g;
  const chaveDeObjeto = /\s*:/y;
  // Aspa que não fecha também não fecha nas posições seguintes: procurar de novo a cada uma é quadrático.
  const string = { '"': /"(?:\\.|[^"\\])*"/y, "'": /'(?:\\.|[^'\\])*'/y };
  let aberto = 0;
  let chave = '';
  for (let m = peca.exec(resto); m; m = peca.exec(resto)) {
    let lido = m[0];
    if (lido === '"' || lido === "'") {
      if (!string[lido]) continue;
      string[lido].lastIndex = m.index;
      const s = string[lido].exec(resto);
      if (!s) { string[lido] = null; continue; }
      lido = s[0];
      peca.lastIndex = m.index + lido.length;
    }
    if (/^[[{]/.test(lido)) aberto++;
    else if (/^[\]}]/.test(lido) && --aberto === 0) break;
    if (/^[[\]{},]/.test(lido)) { chave = ''; continue; }
    const texto = semAspas(lido);
    chaveDeObjeto.lastIndex = m.index + lido.length;
    if (chaveDeObjeto.test(resto)) { chave = texto.trim().toLowerCase(); continue; }
    // Palavra sem aspas que não é chave é true, null ou número. O valor de um campo vai com o nome
    // dele, e fora de "value" só conta quando parece segredo ("type":"session" é configuração).
    if (/^["']/.test(lido) && chave !== 'name' && !ATRIBUTOS_COOKIE.has(chave)) {
      if (!chave || texto.includes('=')) textos.push(texto);
      else if (chave === 'value' || pareceValor(texto)) textos.push(chave + '=' + texto);
    }
    chave = '';
  }
  return textos;
}

// Os valores de um cabeçalho de cookie, a partir do que vem depois dos dois-pontos.
// JSON ("Cookie": "a=b" ou ["a=b"]): as strings. Entre aspas ('Cookie: a=b'): até a aspa que abriu,
// com no máximo as barras que ela tinha (a mais escapada é do valor). Solto: item a item, sem as
// chaves que o PowerShell põe em volta ({a=b; path=/}).
function valoresDeCookie(resto, abre, fecha, barras, limiteDaLista, set) {
  const linha = resto.split(/[\r\n]/, 1)[0];
  if (!abre && RE_OBJETO.test(resto)) return textosDaLista(resto.slice(0, limiteDaLista));
  if (fecha) {
    if (RE_JSON_SEM_TEXTO.test(resto)) return [];
    if (resto[0] === '[') return textosDaLista(resto.slice(0, limiteDaLista));
    const string = /^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/.exec(linha);
    return [string ? semAspas(string[0]) : linha.split(/[,}]/, 1)[0]];
  }
  if (!abre) {
    const solta = linha[0] === '{' ? linha.slice(1).replace(/\}\s*$/, '') : linha;
    return set ? solta.split(RE_ENTRE_SET_COOKIES).flatMap((c) => semAtributos(cookieSolto(c))) : cookieSolto(solta);
  }
  for (const m of linha.matchAll(/(?<!\\)(\\*)(["'`])/g)) {
    if (m[2] === abre && m[1].length <= barras) return [linha.slice(0, m.index)];
  }
  return [linha];
}

// Cookie sem aspas em volta: cada item entre ';', até a primeira aspa ou o fim da linha. Num par, o
// que vem depois do valor é prosa. Item sem '=' só conta com uma palavra só; o primeiro conta também
// quando a primeira palavra mistura letra e dígito ("cookie: sessao expira" é frase).
// Os atributos quem dispensa é o cookieSemMascara.
function cookieSolto(linha) {
  const itens = [];
  const par = /\s*(?:expires\s*=[^;]*|([^=;\s"'`\\]+\s*=\s*(?:(?:"[^"]*"|'[^']*')[\w+/=-]*|(?:<[^<>]*>|[^;\s"'`\\<]|<)*)))/iy;
  const prosa = /[^;"'`\\]*/y;
  for (let pos = 0; ; pos++) {
    par.lastIndex = pos;
    const m = par.exec(linha);
    prosa.lastIndex = m ? par.lastIndex : pos;
    const texto = prosa.exec(linha)[0].trim();
    if (m) itens.push(m[1] || '');
    else if (!/\s/.test(texto) || (pos === 0 && /^(?=\S*\d)(?=\S*[a-z])\S{8}/i.test(texto))) itens.push(texto);
    pos = prosa.lastIndex;
    if (linha[pos] !== ';') return itens;
  }
}

// Texto do achado quando o valor de uma opção do curl traz segredo à vista, ou null.
function segredoDoCurl(tipo, valor) {
  if (tipo === 'login') return loginSemMascara(valor) ? 'curl com dado de login sem mascara' : null;
  if (tipo === 'cookie') return valor.includes('=') && cookieSemMascara(valor) ? 'Cookie sem mascara' : null;
  return valor !== '' && !mascarado(valor) ? 'curl com dado de login sem mascara' : null;
}

// Token sem aspas que termina em ; encerra o comando (http://host; outro).
const RE_FIM_COLADO = /^[^"'\\]*;$/;

// Segredo na linha de comando do curl. Lê os tokens depois de 'curl' até o fim do comando.
function curlSemMascara(resto) {
  const tokens = (resto.match(RE_TOKEN) || []);
  for (let i = 0; i < tokens.length; i++) {
    if (/^(?:\|\|?|&&?|;)$/.test(tokens[i]) || (i > 0 && RE_FIM_COLADO.test(tokens[i - 1]))) break;
    const tok = semAspas(tokens[i]);
    let opcao = null;
    let valor = null;
    const longa = /^--([a-z0-9-]+)(?:=([\s\S]*))?$/i.exec(tok);
    if (longa) {
      opcao = longa[1];
      valor = longa[2];
    } else if (/^-[^-\s]/.test(tok)) {
      const j = [...tok].findIndex((c, k) => k > 0 && CURTAS_COM_VALOR.includes(c));
      if (j > 0) {
        opcao = tok[j];
        valor = tok.slice(j + 1) || undefined;
      }
    }
    // Longa sem segredo pode ou não levar valor: não consome o token seguinte.
    const tipo = SEGREDO_DO_CURL.get(opcao);
    if (opcao === null || (longa && !tipo)) continue;
    if (valor === undefined) valor = semAspas(tokens[++i] || '');
    const motivo = tipo ? segredoDoCurl(tipo, valor) : null;
    if (motivo) return motivo;
  }
  for (const m of resto.split(/[|;&]/, 1)[0].matchAll(RE_OPCAO_COM_SEGREDO)) {
    const motivo = segredoDoCurl(SEGREDO_DO_CURL.get(m[1] || m[2]), m[3]);
    if (motivo) return motivo;
  }
  return null;
}

// Curl, cookie e URL com login no texto inteiro: comando quebrado em linhas (barra, crase ou ^ no fim) e HAR
// indentado só se leem juntos. Lê duas vezes, como está e com a aspa escapada virando aspa (comando
// dentro de JSON): cada leitura vê o que a outra perde. Nenhuma troca muda o número de linhas.
function semMascaraNoTexto(original) {
  const achados = new Map();
  for (const texto of new Set([original, original.replace(/(?<!\\)\\+(["'])/g, '$1')])) {
    for (const a of semMascaraNaLeitura(texto)) achados.set(`${a.linha} ${a.motivo}`, a);
  }
  return [...achados.values()].sort((a, b) => a.linha - b.linha);
}

// Início de cada linha do texto; linhaEm acha a linha de uma posição por busca binária.
function iniciosDeLinha(texto) {
  const inicios = [0];
  for (const m of texto.matchAll(/\r\n|\r|\n/g)) inicios.push(m.index + m[0].length);
  return inicios;
}

function linhaEm(inicios, pos) {
  let de = 0;
  let ate = inicios.length;
  while (ate - de > 1) {
    const meio = (de + ate) >> 1;
    if (inicios[meio] <= pos) de = meio;
    else ate = meio;
  }
  return de + 1;
}

function semMascaraNaLeitura(texto) {
  const achados = [];
  const inicios = iniciosDeLinha(texto);
  const achar = (pos, motivo) => achados.push({ linha: linhaEm(inicios, pos), motivo });
  // A continuação vira espaços do mesmo tamanho: o comando fica numa linha e as posições não mudam.
  const juntado = texto.replace(/[\\`^][^\S\r\n]*(?:\r\n|\r|\n)/g, (m) => ' '.repeat(m.length));
  for (const l of juntado.matchAll(/[^\r\n]+/g)) {
    const curls = [...l[0].matchAll(/\bcurl\b(?!:\s)/gi)];
    for (const m of curls) {
      const de = m.index + m[0].length;
      const motivo = curlSemMascara(l[0].slice(de, de + leituraPor(curls.length)));
      if (motivo) achar(l.index + m.index, motivo);
    }
  }
  const cookies = [...texto.matchAll(RE_COOKIE)].map((m) => ({ m, linha: linhaEm(inicios, m.index) }));
  const porLinha = new Map();
  for (const { linha } of cookies) porLinha.set(linha, (porLinha.get(linha) || 0) + 1);
  for (const { m, linha } of cookies) {
    const abre = m[2] ? '' : m[1];
    const set = /set-/i.test(m[0]);
    let barras = 0;
    while (texto[m.index - 1 - barras] === '\\') barras++;
    const de = m.index + m[0].length;
    const resto = texto.slice(de, de + leituraPor(porLinha.get(linha)));
    if (valoresDeCookie(resto, abre, m[2], barras, leituraPor(cookies.length), set).some((v) => cookieSemMascara(v, set))) achar(m.index, 'Cookie sem mascara');
  }
  for (const m of texto.matchAll(RE_URL_COM_LOGIN)) {
    if (loginSemMascara(m[1])) achar(m.index, 'URL com senha sem mascara');
  }
  for (const re of [RE_HAR_NOME_VALOR, RE_HAR_VALOR_NOME]) {
    for (const m of texto.matchAll(re)) if (cookieSemMascara(m[1], /"set-cookie"/i.test(m[0]))) achar(m.index, 'Cookie sem mascara');
  }
  for (const re of [RE_HAR_NOME_AUTH, RE_HAR_AUTH_NOME]) {
    for (const m of texto.matchAll(re)) {
      const valor = m[1].trim();
      if (valor !== '' && !mascarado(valor) && !mascarado(valor.replace(/^[A-Za-z][\w-]*\s+/, ''))) achar(m.index, 'Authorization sem mascara');
    }
  }
  for (const m of texto.matchAll(RE_HAR_LISTA)) {
    for (const v of m[1].matchAll(/"value"\s*:\s*"((?:\\.|[^"\\])*)"/gi)) {
      const valor = semAspas(v[1]);
      if (valor !== '' && !mascarado(valor)) achar(m.index + m[0].indexOf(m[1]) + v.index, 'Cookie sem mascara');
    }
  }
  return achados;
}

// Tira a chave de credencial com o valor mascarado: é a forma que a própria recusa pede. O conferidor
// lê até o próximo espaço, e o que segue a máscara no JSON compacto viraria parte do valor. Fica quando
// a palavra seguinte tem letra e dígito de segredo ("*** abc12345").
function tirarMascarados(linha) {
  const seguinte = /["']?[^\S\n]+(\S+)/y;
  return linha.replace(RE_CHAVE_MASCARADA, (inteiro, valor, pos) => {
    if (!mascarado(valor)) return inteiro;
    seguinte.lastIndex = pos + inteiro.length;
    const palavra = (seguinte.exec(linha) || [])[1] || '';
    return !/[:=]/.test(palavra) && palavra.length >= 8 && /\d/.test(palavra) && /[a-z]/i.test(palavra) ? inteiro : ' ';
  });
}

// Tira da linha o que está mascarado, Authorization ou outra chave de credencial, e diz se sobrou um sem
// máscara (texto do achado) ou null. O resto da linha volta para o conferidor.
function separarAuth(linha) {
  let motivo = null;
  const resto = linha.replace(RE_AUTH, (inteiro, valor) => {
    if (mascarado(valor)) return '';
    // "value" solto só é do Authorization quando o valor tem cara de segredo ("Basic mensal" é texto).
    if (/^value/i.test(inteiro) && !pareceValor(valor)) return inteiro;
    motivo = 'Authorization sem mascara';
    return inteiro;
  });
  return { resto: tirarMascarados(resto), semMascara: motivo };
}

// Todo texto que entra no gates.json ou no registro passa pelo conferidor de credencial.
// A chave vai junto do valor porque senha curta em JSON só se reconhece pelo nome do campo.
function recusarCredencial(valor, onde, chave) {
  if (typeof valor === 'string') {
    const linhas = chave ? `${valor}\n${chave}: ${valor}` : valor;
    const auth = linhas.split(/\r\n|\r|\n/).map(separarAuth);
    const resto = auth.map((a) => a.resto).join('\n');
    if (auth.some((a) => a.semMascara) || semMascaraNoTexto(linhas).length || conferirPublicacao(resto).some((a) => IDS_CREDENCIAL.has(a.id))) {
      throw new Falha(2, `${onde} traz credencial, nada gravado. Tire o valor e rode de novo`);
    }
  } else if (valor && typeof valor === 'object') {
    for (const [k, v] of Object.entries(valor)) recusarCredencial(v, `${onde}.${k}`, k);
  }
}

// Os achados de credencial de UM arquivo de texto, no formato `rel:linha [motivo]`.
function achadosDoArquivo(arquivo, rel) {
  const texto = lerTexto(arquivo, rel);
  const achados = semMascaraNoTexto(texto).map((a) => `${rel}:${a.linha} [${a.motivo}]`);
  const semMascarado = texto.split(/\r\n|\r|\n/).map((linha, i) => {
    const { resto, semMascara } = separarAuth(linha);
    if (semMascara) achados.push(`${rel}:${i + 1} [${semMascara}]`);
    return resto;
  });
  for (const a of conferirPublicacao(semMascarado.join('\n'))) {
    if (IDS_CREDENCIAL.has(a.id)) achados.push(`${rel}:${a.linha} [${a.id}]`);
  }
  return achados;
}

// Varre as evidências: credencial em texto (ou Authorization sem máscara) recusa; imagem só se conta.
function escanearEvidencias(raiz, pasta) {
  const dir = path.join(raiz, pasta);
  const achados = [];
  let prints = 0;
  const andar = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        andar(p);
        continue;
      }
      if (!e.isFile()) continue;
      if (EXT_IMAGEM.has(path.extname(e.name).toLowerCase())) {
        prints += 1;
        continue;
      }
      achados.push(...achadosDoArquivo(p, path.relative(raiz, p).split(path.sep).join('/')));
    }
  };
  if (fs.existsSync(dir)) andar(dir);
  if (achados.length) {
    throw new Falha(2, `evidencia com credencial, nada gravado. Mascare e rode de novo (o valor nao aparece aqui):\n  ${achados.join('\n  ')}`);
  }
  return prints;
}

// O que sobra depois do caminho: linha e coluna, ::teste, #L3, "(3 casos)" e pontuação da frase.
const RE_SUFIXO = /(?:(?::\d+)+|::[\w.-]+|#[\w-]*|\s*\([^()]*\)|[\s"'`)\]>.,;:!?]+)$/;

function semSufixo(t) {
  let atual = t.replace(/^[\s"'`([<]+/, '');
  while (RE_SUFIXO.test(atual)) atual = atual.replace(RE_SUFIXO, '');
  return atual;
}

// Evidência do tests_unit que aponta para arquivo ou pasta do repositório é varrida como as da pasta
// de qa_e2e, da raiz ou da pasta do cliente. Frase que não é caminho passa. O valor apontado que
// existe e sai do repositório (absoluto, link ou ..) recusa, porque a evidência tem de estar onde o
// time a lê; o caminho que só começa uma frase e é de fora se ignora.
function varrerApontada(raiz, pasta, valor) {
  const apontados = new Set([valor, semSufixo(valor)]);
  // Começos da frase: o caminho (mesmo com espaço) seguido de texto. Só o que tem cara de caminho:
  // "./" ou "/" sozinhos varreriam o repositório ou o disco.
  const citados = [...valor.matchAll(/\S+/g)].slice(0, 200)
    .map((m) => semSufixo(valor.slice(0, m.index + m[0].length)))
    .filter((t) => /[\p{L}\p{N}]/u.test(t) && /[\\/]|\.\w+$/.test(t));
  const vistos = new Set();
  for (const t of new Set([...apontados, ...citados])) {
    for (const base of pasta ? ['', pasta] : ['']) varrerCaminho(raiz, base, t, apontados.has(t), vistos);
  }
}

function varrerCaminho(raiz, base, valor, apontado, vistos) {
  const nativo = process.platform === 'win32' ? valor.replace(/^\/([a-z])(?=\/|$)/i, '$1:') : valor;
  if (base && path.isAbsolute(nativo)) return;
  const bruto = path.resolve(raiz, base, nativo);
  if (vistos.has(bruto) || !fs.existsSync(bruto)) return;
  vistos.add(bruto);
  let abs;
  try {
    // Absoluto: compara os dois lados resolvidos, porque o temporário do CI vem em nome curto 8.3.
    const relativo = path.isAbsolute(nativo) ? path.relative(fs.realpathSync.native(raiz), fs.realpathSync.native(bruto)) : path.join(base, nativo);
    if (path.isAbsolute(relativo)) throw new Falha(2, 'evidencia aponta para fora do repositorio: copie para a pasta de evidencias do slug');
    abs = destinoDentro(raiz, relativo);
  } catch (e) {
    if (!apontado && (e.recusa || e instanceof Falha)) return;
    if (!e.recusa) throw e;
    throw new Falha(2, e.message);
  }
  const rel = path.relative(raiz, abs).split(path.sep).join('/');
  if (fs.statSync(abs).isDirectory()) {
    escanearEvidencias(raiz, rel);
    return;
  }
  if (!fs.statSync(abs).isFile() || EXT_IMAGEM.has(path.extname(abs).toLowerCase())) return;
  const achados = achadosDoArquivo(abs, rel);
  if (achados.length) {
    throw new Falha(2, `evidencia apontada com credencial, nada gravado. Mascare e rode de novo (o valor nao aparece aqui):\n  ${achados.join('\n  ')}`);
  }
}

// ---- Validador do plugin --------------------------------------------------------------

function acharValidador(escritor) {
  const plugin = String(escritor || '').split(':')[0];
  if (!plugin) return null;
  const registro = lerRegistro();
  const ep = desabilitados();
  for (const [chave, lista] of Object.entries(registro)) {
    if (chave.split('@')[0] !== plugin || ep[chave] === false) continue;
    for (const item of Array.isArray(lista) ? lista : []) {
      if (!item || !item.installPath) continue;
      const arq = path.join(item.installPath, 'skills', 'trabalhar', 'assets', 'check-gates.py');
      if (fs.existsSync(arq)) return arq;
    }
  }
  return null;
}

const INTERPRETADORES = [
  { exe: 'python', pre: [] },
  { exe: 'python3', pre: [] },
  { exe: 'py', pre: ['-3'] },
];

function sonda(caminho, pre) {
  const r = spawnSync(caminho, [...pre, '-c', 'import sys'], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
  return !r.error && r.status === 0;
}

// Exit 0 aprova. Exit diferente de 0 com FALHOU no stdout reprova (2). Qualquer outra coisa tenta
// o próximo interpretador; sem nenhum que sirva, sai 3 com o stderr do último.
function validar(escritor, arquivos, flags) {
  const script = acharValidador(escritor);
  if (!script) {
    return { status: 3, mensagem: `plugin ${String(escritor || '').split(':')[0] || '(sem escritor)'} ausente ou desabilitado: sem skills/trabalhar/assets/check-gates.py` };
  }
  let ultimo = '';
  for (const { exe, pre } of INTERPRETADORES) {
    const caminho = caminhoExecutavel(exe);
    if (!sonda(caminho, pre)) continue;
    const r = spawnSync(caminho, [...pre, script, ...flags, ...arquivos], {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (r.error) {
      ultimo = String(r.error.message);
      continue;
    }
    if (r.status === 0) return { status: 0, mensagem: 'check-gates: aprovado' };
    // O validador diz o arquivo na linha do FALHOU e os motivos nas seguintes: vai tudo.
    if ((r.stdout || '').includes('FALHOU')) return { status: 2, mensagem: r.stdout.trim() };
    ultimo = (r.stderr || '').trim();
  }
  return { status: 3, mensagem: `nenhum Python rodou o check-gates.py: ${ultimo || 'nenhum interpretador respondeu'}` };
}

// ---- Montagem por gate ----------------------------------------------------------------

function chavesDe(dados, permitidas, gate) {
  for (const k of Object.keys(dados)) {
    if (!permitidas.includes(k)) throw new Falha(2, `chave desconhecida no --json de ${gate}: ${k}`);
  }
}

function texto(obj, k, gate) {
  const v = obj[k];
  if (typeof v !== 'string' || !v.trim()) throw new Falha(2, `${gate}: campo ${k} obrigatorio (texto)`);
  return v;
}

function inteiro(obj, k, gate) {
  if (!Number.isInteger(obj[k])) throw new Falha(2, `${gate}: campo ${k} tem de ser inteiro`);
  return obj[k];
}

function comandoEExit(dados, status, gate) {
  chavesDe(dados, ['comando', 'exit'], gate);
  const comando = texto(dados, 'comando', gate);
  const exit = inteiro(dados, 'exit', gate);
  if (status === 'ok' && exit !== 0) throw new Falha(2, `${gate} com ok exige exit 0`);
  return { comando, exit };
}

function decisaoDe(d, exigir, ok) {
  if (d === null || typeof d !== 'object' || Array.isArray(d)) throw new Falha(2, 'design: decisao tem de ser objeto');
  const campos = ['escolha', 'alternativa_descartada', 'motivo', 'quem', 'prompt_id'];
  chavesDe(d, campos, 'design.decisao');
  const out = {};
  for (const k of campos) if (d[k] !== undefined) out[k] = texto(d, k, 'design.decisao');
  if (exigir) {
    if (out.motivo === undefined) out.motivo = ok.trim(); // a frase do --ok vale como motivo quando o json não trouxe um
    for (const k of ['escolha', 'alternativa_descartada', 'motivo', 'quem']) {
      if (out[k] === undefined) throw new Falha(2, `design aprovado: decisao.${k} obrigatorio`);
    }
  }
  return out;
}

// Data AAAA-MM-DD de uma data que existe (31 de fevereiro não existe).
function dataIso(v) {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

// hydrated_from do ambiente: objeto fechado, como o validador do time exige. Texto recusa, e a
// mensagem nomeia o campo que falta ou está errado.
function hydratedDe(h) {
  if (h === null || typeof h !== 'object' || Array.isArray(h)) throw new Falha(2, 'ambiente: hydrated_from tem de ser objeto');
  chavesDe(h, ['ambiente', 'fatia', 'schema', 'expira_em', 'at'], 'ambiente.hydrated_from');
  const out = { ambiente: texto(h, 'ambiente', 'ambiente.hydrated_from') };
  if (!Array.isArray(h.fatia) || h.fatia.length === 0 || h.fatia.some((f) => typeof f !== 'string' || !f.trim())) {
    throw new Falha(2, 'ambiente.hydrated_from: campo fatia obrigatorio (lista de textos, com ao menos um)');
  }
  out.fatia = h.fatia;
  if (typeof h.schema !== 'string' || !/^hidr_[a-z0-9_]+$/.test(h.schema)) {
    throw new Falha(2, 'ambiente.hydrated_from: campo schema tem de casar com hidr_[a-z0-9_]+');
  }
  out.schema = h.schema;
  if (!dataIso(h.expira_em)) throw new Falha(2, 'ambiente.hydrated_from: campo expira_em tem de ser AAAA-MM-DD, de uma data que existe');
  out.expira_em = h.expira_em;
  if (h.at !== undefined) out.at = texto(h, 'at', 'ambiente.hydrated_from');
  return out;
}

function montarBlocked(status, dados, agora) {
  if (status === 'aberto') {
    chavesDe(dados, ['waiting_input'], 'blocked');
    return { waiting_input: texto(dados, 'waiting_input', 'blocked'), since: agora };
  }
  chavesDe(dados, [], 'blocked');
  return null; // limpo: a chave sai do arquivo
}

const GATES = new Map([
  ['design', {
    status: ['pendente', 'aprovado', 'reprovado'], owner: 'humano', aceitaOk: true,
    montar({ status, dados, ok }) {
      chavesDe(dados, ['doc', 'decisao'], 'design');
      const campos = {};
      if (dados.doc !== undefined) campos.doc = texto(dados, 'doc', 'design');
      if (status === 'aprovado') {
        exigeOk(ok, 'design');
        if (dados.decisao === undefined) throw new Falha(2, 'design aprovado exige decisao no --json');
      }
      if (dados.decisao !== undefined) campos.decisao = decisaoDe(dados.decisao, status === 'aprovado', ok);
      return { campos, aprovacao: status === 'aprovado' ? ok.trim() : null };
    },
  }],
  ['verify', {
    status: ['pendente', 'aprovado', 'reprovado'], owner: 'humano', aceitaOk: true,
    montar({ status, dados, ok }) {
      chavesDe(dados, [], 'verify');
      if (status === 'aprovado') exigeOk(ok, 'verify');
      return { campos: {}, aprovacao: status === 'aprovado' ? ok.trim() : null };
    },
  }],
  ['plan', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina',
    montar({ dados }) {
      chavesDe(dados, ['file'], 'plan');
      const file = texto(dados, 'file', 'plan');
      // Só caminho relativo ao repositório: barra no começo, `C:` e `\\servidor` são absolutos.
      if (/^([\\/]|[A-Za-z]:)/.test(file)) throw new Falha(2, 'plan: file tem de ser caminho relativo ao repositorio (sem barra inicial nem C:)');
      if (file.split(/[\\/]+/).includes('..')) throw new Falha(2, 'plan: file sai do repositorio (..)');
      return { campos: { file } };
    },
  }],
  ['ambiente', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina',
    montar({ dados }) {
      chavesDe(dados, ['tipo', 'url', 'justificativa', 'stack', 'empresa', 'hydrated_from'], 'ambiente');
      const tipo = dados.tipo;
      if (tipo !== 'sandbox' && tipo !== 'cliente') throw new Falha(2, 'ambiente: tipo tem de ser sandbox ou cliente');
      const campos = { tipo };
      if (tipo === 'cliente') {
        if (dados.stack !== undefined) throw new Falha(2, 'ambiente cliente nao recebe stack');
        campos.url = texto(dados, 'url', 'ambiente');
        campos.justificativa = texto(dados, 'justificativa', 'ambiente');
      } else {
        if (dados.url !== undefined || dados.justificativa !== undefined) throw new Falha(2, 'ambiente sandbox nao recebe url nem justificativa');
        campos.stack = texto(dados, 'stack', 'ambiente');
      }
      if (dados.empresa !== undefined) campos.empresa = texto(dados, 'empresa', 'ambiente');
      if (dados.hydrated_from !== undefined) campos.hydrated_from = hydratedDe(dados.hydrated_from);
      return { campos };
    },
  }],
  ['lint', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina',
    montar({ status, dados, raiz, conducao }) {
      exigeExclusivo(raiz, conducao, 'lint');
      return { campos: comandoEExit(dados, status, 'lint') };
    },
  }],
  ['compile', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina', ambiente: true,
    montar({ status, dados, raiz, conducao }) {
      exigeExclusivo(raiz, conducao, 'compile');
      return { campos: comandoEExit(dados, status, 'compile') };
    },
  }],
  ['code_review', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina',
    montar({ dados, raiz, conducao }) {
      exigeExclusivo(raiz, conducao, 'code_review');
      chavesDe(dados, ['agente'], 'code_review');
      return { campos: { agente: texto(dados, 'agente', 'code_review') } };
    },
  }],
  ['spec_review', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina',
    montar({ dados }) {
      chavesDe(dados, ['agente'], 'spec_review');
      return { campos: { agente: texto(dados, 'agente', 'spec_review') } };
    },
  }],
  ['deploy', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina', ambiente: true,
    montar({ status, dados }) {
      chavesDe(dados, ['validated', 'patch'], 'deploy');
      if (dados.validated !== undefined && typeof dados.validated !== 'boolean') throw new Falha(2, 'deploy: validated tem de ser true ou false');
      if (status === 'ok' && dados.validated !== true) throw new Falha(2, 'deploy com ok exige validated: true');
      const campos = dados.validated === undefined ? {} : { validated: dados.validated };
      if (dados.patch !== undefined) campos.patch = texto(dados, 'patch', 'deploy');
      return { campos };
    },
  }],
  ['tests_unit', {
    status: ['ok', 'pendente', 'reprovado', 'dispensado'], owner: 'maquina',
    montar({ status, dados, raiz, dev, conducao }) {
      if (status === 'dispensado') {
        chavesDe(dados, [], 'tests_unit');
        if (semProbat(raiz) !== 'sim') throw new Falha(2, 'tests_unit dispensado so vale com sem_probat sim');
        return {
          campos: {
            dispensa: {
              dev,
              categoria: 'outro',
              motivo: 'sem PROBAT por decisão do dev',
              tentativa: 'nenhuma: PROBAT não usado por decisão do dev',
              registrado_em: hoje(),
            },
          },
        };
      }
      chavesDe(dados, ['evidencia'], 'tests_unit');
      if (status !== 'ok' && dados.evidencia === undefined) return { campos: {} };
      const evidencia = texto(dados, 'evidencia', 'tests_unit');
      varrerApontada(raiz, conducao.pasta || '', evidencia);
      return { campos: { evidencia } };
    },
  }],
  ['qa_e2e', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina',
    montar({ raiz, slug, dados }) {
      chavesDe(dados, ['url'], 'qa_e2e');
      escanearEvidencias(raiz, caminhoDoc('evidencias', slug, { raiz }));
      return { campos: dados.url === undefined ? {} : { url: texto(dados, 'url', 'qa_e2e') } };
    },
  }],
  ['evidence', {
    status: ['ok', 'pendente', 'reprovado'], owner: 'maquina',
    montar({ dados, raiz, slug }) {
      chavesDe(dados, ['url', 'steps_without_print'], 'evidence');
      const url = texto(dados, 'url', 'evidence');
      const steps = inteiro(dados, 'steps_without_print', 'evidence');
      if (steps < 0) throw new Falha(2, 'evidence: steps_without_print nao pode ser negativo');
      // Passo sem print recusa em qualquer status, como o validador do time.
      if (steps !== 0) throw new Falha(2, `evidence: steps_without_print tem de ser 0 em qualquer status (veio ${steps})`);
      const pasta = caminhoDoc('evidencias', slug, { raiz });
      const prints = escanearEvidencias(raiz, pasta);
      if (prints === 0) throw new Falha(2, `evidence exige ao menos um print em ${pasta}`);
      return { campos: { url, steps_without_print: steps, prints } };
    },
  }],
]);

// O que este escritor produz em cada gate, refeito a cada gravação. O resto é do time e fica.
const COMUNS = ['status', 'at', 'by', 'owner'];
const PRODUZIDOS = {
  plan: ['file'],
  lint: ['comando', 'exit'],
  compile: ['comando', 'exit'],
  code_review: ['agente'],
  spec_review: ['agente'],
  deploy: ['validated', 'patch'],
  tests_unit: ['evidencia', 'dispensa', 'failures'],
  qa_e2e: ['url'],
  evidence: ['url', 'steps_without_print', 'prints'],
  ambiente: ['tipo', 'stack', 'url', 'justificativa'],
};

// A hidratação é do ambiente em que foi feita: em outro tipo, pilha ou endereço ela não vale. O
// relatório de teste também não atravessa a dispensa.
function camposDoTime(gate, anterior, campos) {
  if (!anterior || typeof anterior !== 'object' || Array.isArray(anterior)) return {};
  if (gate === 'ambiente' && ['tipo', 'stack', 'url'].some((k) => anterior[k] !== campos[k])) return {};
  if (gate === 'tests_unit' && (anterior.dispensa || campos.dispensa)) return {};
  const refeitos = [...COMUNS, ...(PRODUZIDOS[gate] || [])];
  return Object.fromEntries(Object.entries(anterior).filter(([k]) => !refeitos.includes(k)));
}

// ---- Operações ------------------------------------------------------------------------

// O gate fica preso ao commit atual: código ainda solto na árvore não está nele, e o fechar
// recusaria só no fim. Avisa na hora; não recusa, porque arquivo solto pode não ser da demanda.
function avisarSolto(raiz, slug, gate, alvoRel) {
  const doSlug = `${path.posix.dirname(alvoRel)}/${slug}`;
  const soltos = (git(raiz, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']) || '').split('\0')
    // .rainforest/fluxos/: onde o painel do fluxo nasce quando não há pasta de dados.
    .map((l) => l.slice(3)).filter((f) => f && !f.startsWith(doSlug) && !f.startsWith('.rainforest/fluxos/'));
  if (!soltos.length) return;
  const lista = soltos.slice(0, 5).join(', ') + (soltos.length > 5 ? ` e mais ${soltos.length - 5}` : '');
  console.error(`aviso: ${gate} gravado sobre o commit atual, com arquivo fora dele: ${lista}. Se for código da demanda, faça o commit e grave o gate de novo: o fechar compara com o commit.`);
}

function gravar(opcoes = {}) {
  const { raiz, slug, gate, status, ok, ambiente } = opcoes;
  let tmp = null;
  let registro = null;
  try {
    checarSlug(slug);
    if (gate === undefined) throw new Falha(1, '--gate obrigatorio');
    if (!GATES.has(gate) && gate !== 'blocked') {
      throw new Falha(1, `gate desconhecido: ${gate}. aceitos: ${[...GATES.keys(), 'blocked'].join(', ')}`);
    }
    if (status === undefined) throw new Falha(1, '--status obrigatorio');
    const dados = lerJson(opcoes.json);
    const conducao = estadoConduzido(raiz, slug);
    const alvoRel = comRecusa(() => caminhoDoc('gates', slug, { raiz }));
    const alvo = comRecusa(() => destinoDentro(raiz, alvoRel));
    const agora = new Date().toISOString();

    const candidato = { ...lerGatesAtual(alvo) };
    candidato.schema_version = SCHEMA_VERSION;
    candidato.slug = slug;
    if (typeof conducao.branch === 'string' && conducao.branch) candidato.branch = conducao.branch;

    let aprovacao = null;
    if (gate === 'blocked') {
      if (ok !== undefined || ambiente !== undefined) throw new Falha(1, 'blocked nao recebe --ok nem --ambiente');
      if (status !== 'aberto' && status !== 'limpo') throw new Falha(2, 'blocked aceita so aberto ou limpo');
      recusarCredencial(dados, gate);
      const valor = montarBlocked(status, dados, agora);
      if (valor === null) delete candidato.blocked;
      else candidato.blocked = valor;
    } else {
      const spec = GATES.get(gate);
      if (!spec.status.includes(status)) {
        throw new Falha(2, `status ${status} nao aceito em ${gate}: aceitos ${spec.status.join(', ')}`);
      }
      if (ok !== undefined) {
        if (!spec.aceitaOk) throw new Falha(1, '--ok so vale para design e verify');
        if (status !== 'aprovado') throw new Falha(2, '--ok so vale com status aprovado');
      }
      if (ambiente !== undefined && !spec.ambiente) throw new Falha(1, '--ambiente so vale para compile e deploy');
      if (spec.ambiente) {
        if (ambiente === undefined) throw new Falha(1, `${gate} exige --ambiente <nome>`);
        exigeAmbiente(raiz, slug, ambiente);
      }
      const dev = devDoGit(raiz);
      recusarCredencial(dados, gate);
      recusarCredencial(ok, '--ok');
      const resultado = spec.montar({ status, dados, ok, raiz, slug, conducao, dev });
      aprovacao = resultado.aprovacao || null;
      candidato[gate] = { ...camposDoTime(gate, candidato[gate], resultado.campos), status, at: agora, by: dev, owner: spec.owner, ...resultado.campos };
    }

    const conteudo = JSON.stringify(candidato, null, 2) + '\n';
    tmp = `${alvo}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.mkdirSync(path.dirname(alvo), { recursive: true });
      fs.writeFileSync(tmp, conteudo, 'utf8');
    } catch (e) {
      throw new Falha(3, `nao foi possivel escrever o candidato ao lado de ${alvoRel}: ${e.code || e.message}`);
    }
    const validacao = validar(conducao.escritor, [tmp], []);
    validacao.mensagem = validacao.mensagem.split(tmp).join(alvoRel);
    if (validacao.status !== 0) recusar(validacao);
    if (aprovacao !== null || GATES_DO_CODIGO.includes(gate)) {
      const reg = lerRegistroConducao(raiz, slug);
      const head = (git(raiz, ['rev-parse', 'HEAD']) || '').trim() || null;
      if (aprovacao !== null) reg.aprovacoes.push({ gate, frase: aprovacao, data: agora, head });
      if (GATES_DO_CODIGO.includes(gate)) reg.commits = { ...reg.commits, [gate]: head };
      registro = prepararRegistroConducao(raiz, slug, reg);
    }
    const antes = registro !== null && fs.existsSync(alvo) ? fs.readFileSync(alvo) : null;
    try {
      fs.renameSync(tmp, alvo);
    } catch (e) {
      throw new Falha(3, `nao foi possivel trocar ${alvoRel}: ${e.code || e.message}`);
    }
    tmp = null;
    if (registro !== null) {
      const pronto = registro;
      registro = null;
      try {
        pronto.efetivar();
      } catch (e) {
        // Gate aprovado sem a aprovação no registro local não fica: volta o arquivo de antes.
        if (antes === null) fs.rmSync(alvo, { force: true });
        else fs.writeFileSync(alvo, antes);
        throw e;
      }
    }
    if (GATES_DO_CODIGO.includes(gate) && ['ok', 'aprovado'].includes(status)) avisarSolto(raiz, slug, gate, alvoRel);
    const aviso = gate === 'evidence' && status === 'ok' ? ' (print se confere a olho antes do commit)' : '';
    return { status: 0, mensagem: `gravado: ${gate}=${status} em ${alvoRel}${aviso}` };
  } catch (e) {
    if (e instanceof Falha) return { status: e.status, mensagem: e.message };
    throw e;
  } finally {
    if (registro !== null) registro.descartar();
    if (tmp !== null) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // limpeza do temporário: se falhar, o arquivo do alvo já está intacto
      }
    }
  }
}

// Gates que falam do código da demanda: reaberto o executar, o que foi aprovado era o código antigo.
const GATES_DO_CODIGO = ['verify', 'compile', 'lint', 'tests_unit', 'code_review', 'spec_review', 'deploy', 'qa_e2e', 'evidence'];

// A dispensa do tests_unit não fala do código: vale para o código novo.
const falaDoCodigo = (gates, g) => g in gates && !(g === 'tests_unit' && gates[g] && gates[g].status === 'dispensado');

// Cada gate do código fechado no .gates.json e o commit sobre o qual foi gravado; `head` null
// quando o registro, que é local, não diz (gravado em outra máquina). `apagado`: o registro conhece
// o gate e o arquivo não o tem mais, sem ter passado pelo `invalidar`.
function commitsDosGates({ raiz, slug }) {
  const gates = lerGatesAtual(comRecusa(() => destinoDentro(raiz, caminhoDoc('gates', slug, { raiz }))));
  const commits = lerRegistroConducao(raiz, slug).commits || {};
  return GATES_DO_CODIGO.flatMap((gate) => {
    if (!(gate in gates)) return gate in commits ? [{ gate, head: null, apagado: true }] : [];
    if (!falaDoCodigo(gates, gate) || !gates[gate] || !['ok', 'aprovado'].includes(gates[gate].status)) return [];
    return [{ gate, head: typeof commits[gate] === 'string' ? commits[gate] : null }];
  });
}

// Tira os gates do código do .gates.json (a dispensa do tests_unit é decisão do dev e fica). Sem o
// arquivo, ou sem gate a tirar, sai 0 calado e não toca em nada. O estado.cjs chama ao reabrir.
function invalidar({ raiz, slug } = {}) {
  let tmp = null;
  let registro = null;
  try {
    checarSlug(slug);
    const conducao = estadoConduzido(raiz, slug);
    const alvoRel = comRecusa(() => caminhoDoc('gates', slug, { raiz }));
    const alvo = comRecusa(() => destinoDentro(raiz, alvoRel));
    const candidato = { ...lerGatesAtual(alvo) };
    const saem = GATES_DO_CODIGO.filter((g) => falaDoCodigo(candidato, g));
    for (const g of saem) delete candidato[g];
    // O commit do gate que sai é esquecido junto: senão o fechar o daria por apagado à mão.
    const reg = lerRegistroConducao(raiz, slug);
    const esquecer = GATES_DO_CODIGO.filter((g) => !(g in candidato) && reg.commits && g in reg.commits);
    for (const g of esquecer) delete reg.commits[g];
    if (esquecer.length) registro = prepararRegistroConducao(raiz, slug, reg);
    if (!saem.length) {
      if (registro !== null) registro.efetivar();
      registro = null;
      return { status: 0, mensagem: '' };
    }
    tmp = `${alvo}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(candidato, null, 2) + '\n', 'utf8');
    const v = validar(conducao.escritor, [tmp], []);
    if (v.status !== 0) recusar({ ...v, mensagem: v.mensagem.split(tmp).join(alvoRel) });
    fs.renameSync(tmp, alvo);
    tmp = null;
    if (registro !== null) registro.efetivar();
    registro = null;
    return { status: 0, mensagem: `invalidado em ${alvoRel}: ${saem.join(', ')} (grave de novo sobre o codigo novo)` };
  } catch (e) {
    if (e instanceof Falha) return { status: e.status, mensagem: e.message };
    return { status: 3, mensagem: `nao foi possivel invalidar os gates: ${e.code || e.message}` };
  } finally {
    if (registro !== null) registro.descartar();
    if (tmp !== null) fs.rmSync(tmp, { force: true });
  }
}

function lerGatesAtual(alvo) {
  let texto;
  try {
    texto = fs.readFileSync(alvo, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new Falha(3, `nao foi possivel ler o gates.json: ${e.code || e.message}`);
  }
  let obj;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Falha(2, 'gates.json existente nao e JSON valido: nao foi tocado');
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Falha(2, 'gates.json existente nao e objeto: nao foi tocado');
  return obj;
}

function conferir(opcoes = {}) {
  try {
    const { raiz, slug, pronto } = opcoes;
    checarSlug(slug);
    const conducao = estadoConduzido(raiz, slug);
    const alvoRel = comRecusa(() => caminhoDoc('gates', slug, { raiz }));
    const alvo = path.join(raiz, alvoRel);
    if (!fs.existsSync(alvo)) throw new Falha(2, `${alvoRel} ausente: nada para conferir`);
    const v = validar(conducao.escritor, [alvo], pronto ? ['--pronto-para-subir', '--exige-tests-unit'] : []);
    if (v.status !== 0) return { status: v.status, mensagem: v.mensagem };
    return { status: 0, mensagem: pronto ? `conferido: ${alvoRel} pronto para subir` : `conferido: ${alvoRel} aprovado` };
  } catch (e) {
    if (e instanceof Falha) return { status: e.status, mensagem: e.message };
    throw e;
  }
}

function autorizar(opcoes = {}) {
  try {
    const { raiz, slug, ambiente, ok } = opcoes;
    checarSlug(slug);
    if (ambiente === undefined || ambiente === '') throw new Falha(1, '--ambiente obrigatorio');
    if (typeof ok !== 'string' || !ok.trim()) throw new Falha(1, '--ok obrigatorio: a frase literal do dev');
    recusarCredencial(ok, '--ok');
    const nome = normal(ambiente);
    if (!RE_NOME_AMBIENTE.test(nome)) throw new Falha(2, 'nome de ambiente so com letras, digitos, _, . e -');
    estadoConduzido(raiz, slug);
    const reg = lerRegistroConducao(raiz, slug);
    if (!reg.ambientes.some((a) => a && a.nome === nome)) {
      reg.ambientes.push({ nome, frase: ok.trim(), data: hoje() });
      prepararRegistroConducao(raiz, slug, reg).efetivar();
    }
    return { status: 0, mensagem: `autorizado: ambiente ${nome} neste fluxo, ate o fim da demanda` };
  } catch (e) {
    if (e instanceof Falha) return { status: e.status, mensagem: e.message };
    throw e;
  }
}

function ambiente(opcoes = {}) {
  try {
    const { raiz, slug, nome } = opcoes;
    checarSlug(slug);
    if (nome === undefined || normal(nome) === '') throw new Falha(1, '--nome obrigatorio');
    estadoConduzido(raiz, slug);
    const classe = classificarAmbiente(raiz, slug, nome);
    if (classe === null) throw new Falha(2, `ambiente ${normal(nome)} e de cliente: sem ok proprio. Use autorizar antes de compilar ou publicar nele`);
    return { status: 0, mensagem: `ambiente ${normal(nome)}: ${classe === 'proprio' ? 'proprio (lista local)' : 'autorizado neste fluxo'}` };
  } catch (e) {
    if (e instanceof Falha) return { status: e.status, mensagem: e.message };
    throw e;
  }
}

// ---- CLI ------------------------------------------------------------------------------

function lerFlags(resto) {
  const f = {};
  for (let i = 0; i < resto.length; i++) {
    const t = resto[i];
    if (!t.startsWith('--')) throw new Falha(1, `argumento solto: ${t}`);
    const nome = t.slice(2);
    if (FLAGS_BOOLEANAS.has(nome)) {
      f[nome] = true;
      continue;
    }
    if (!FLAGS_COM_VALOR.has(nome)) throw new Falha(1, `flag desconhecida: ${t}`);
    const v = resto[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Falha(1, `${t} sem valor`);
    f[nome] = v;
    i++;
  }
  return f;
}

function principal(argv) {
  const [sub, ...resto] = argv;
  try {
    if (!SUBCOMANDOS.includes(sub)) {
      throw new Falha(1, `uso: gates-time.cjs <${SUBCOMANDOS.join('|')}> [flags]`);
    }
    const f = lerFlags(resto);
    const raiz = path.resolve(f.raiz || process.cwd());
    if (sub === 'gravar') return gravar({ raiz, slug: f.slug, gate: f.gate, status: f.status, json: f.json, ambiente: f.ambiente, ok: f.ok });
    if (sub === 'conferir') return conferir({ raiz, slug: f.slug, pronto: f.pronto === true });
    if (sub === 'autorizar') return autorizar({ raiz, slug: f.slug, ambiente: f.ambiente, ok: f.ok });
    return ambiente({ raiz, slug: f.slug, nome: f.nome });
  } catch (e) {
    if (e instanceof Falha) return { status: e.status, mensagem: e.message };
    throw e;
  }
}

if (require.main === module) {
  const r = principal(process.argv.slice(2));
  if (r.status === 0) console.log(r.mensagem);
  else console.error(r.mensagem);
  process.exit(r.status);
}

module.exports = { gravar, invalidar, commitsDosGates, conferir, autorizar, ambiente, arquivosDaDemanda, GATES, Falha };
