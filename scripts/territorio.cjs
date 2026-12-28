#!/usr/bin/env node
// @categoria: sensor
/**
 * Descobre o território do repositório e imprime o bloco de UM estágio do fluxo.
 *
 * Uso: node scripts/territorio.cjs estagio <nome> [--raiz <repo>] [--json]
 * (--json: itens do estagio como dados, sem resolver variaveis; exit 0 sempre que resolve)
 *      node scripts/territorio.cjs local gravar --chave <chave> --valor <valor> [--raiz <repo>]
 *      node scripts/territorio.cjs local ler --chave <chave> [--raiz <repo>]
 * (local: respostas do dev em ~/.rainforest/territorios/<nome>.json, D14 e D15. Exits: 0 feito;
 * 1 uso errado ou chave desconhecida; 2 valor fora do formato, arquivo local ilegivel ou repo sem
 * territorio; 3 chave nunca respondida (ler), ou falha ao gravar.)
 *
 * POR QUE EXISTE. Um território (conjunto de ferramentas e agentes de uma linguagem
 * ou domínio) vive em plugin próprio e declara, num `territorio.json`, o que cada
 * estágio do fluxo deve usar. A injeção por hook de abertura é cortada pelo teto de
 * entrega do harness, então cada skill de estágio chama este script e lê o bloco
 * impresso — script verificável por exit code, não prosa que o modelo pode ignorar.
 *
 * Saídas: 0 = bloco impresso ou `sem territorio`; 2 = contrato violado (território do
 * repositório com versao_contrato != 0 ou ilegível, ou apontamento para território
 * inexistente). Plugin inválido que não casa com o repositório: aviso em stderr, segue.
 * Sem território, nada muda para o repositório: imprime `sem territorio` e sai 0.
 *
 * Variáveis (D6, D7): `{arquivo}` vem de --arquivo; as demais, de
 * ~/.rainforest/territorios/<nome>.json. Variável usada sem valor: exit 3. Comando cujas
 * `extensoes` não incluem a do --arquivo não é impresso nem cobra variável.
 * Itens (D5): agente ou skill `<plugin>:<nome>` de plugin ausente ou desabilitado é
 * indisponível — opcional vira `aviso:` e exit 0; obrigatório sai 2.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { gravarJson } = require('./lib/gravar-atomico.cjs');
// A descoberta e a resolução do mapa moram na lib, usada também pelos hooks (condução).
const { pluginsDisponiveis, descobrirCandidatos, lerApontamento, resolver } = require('../hooks/lib/territorio.cjs');

// Condução (D4): o predicado mora em hooks/lib/conducao.cjs. Carga tardia, condicionada à existência,
// para que uma cópia desta script sem a lib siga como repositório não conduzido.
function conducaoDeRepo(raiz) {
  const arq = path.join(__dirname, '..', 'hooks', 'lib', 'conducao.cjs');
  return fs.existsSync(arq) ? require(arq).conducaoDe(raiz) : null;
}

function falha(msg) {
  console.error(msg);
  process.exit(2);
}

function indisponivel(tipo, disponiveis) {
  const i = tipo.indexOf(':');
  return i > 0 && !disponiveis.has(tipo.slice(0, i));
}

// --json: itens do estagio como dados, sem resolver variaveis e sem falhar por item
// indisponivel ou variavel faltando (quem le decide). Interface estavel para o estado.cjs.
function imprimirJson(manifesto, estagio, conducao) {
  const e = ((manifesto && manifesto.estagios) || {})[estagio] || {};
  const disponiveis = pluginsDisponiveis();
  const itens = [];
  // `extensoes` (D13) so sai quando o item o declara; ausente, o objeto segue como era.
  const ext = (it) => (it.extensoes === undefined ? {} : { extensoes: it.extensoes });
  for (const a of e.agentes || []) itens.push({ classe: 'agente', id: a.tipo, obrigatorio: a.obrigatorio === true, disponivel: !indisponivel(a.tipo, disponiveis), ...ext(a) });
  for (const m of e.mcp || []) itens.push({ classe: 'mcp', id: m.tool, obrigatorio: m.obrigatorio === true, quem: m.quem === 'agente' ? 'agente' : 'orquestrador', disponivel: true });
  for (const s of e.skills || []) itens.push({ classe: 'skill', id: s, obrigatorio: false, disponivel: !indisponivel(s, disponiveis) });
  for (const c of e.comandos || []) itens.push({ classe: 'comando', id: c.id, obrigatorio: c.obrigatorio === true, disponivel: true, ...ext(c) });
  const saida = { territorio: manifesto ? manifesto.nome : null, itens };
  // D4: a chave `conducao` existe só em repositório conduzido.
  if (conducao) saida.conducao = { escritor: conducao.escritor, extensoes_exclusivas: conducao.extensoes_exclusivas, referencia: referenciaRepoConduzido() };
  console.log(JSON.stringify(saida));
}

// Caminho do guia de condução no plugin rainforest (este script mora em scripts/). A referencia
// e da tarefa 13 e pode nao existir ainda: o caminho sai sem conferir.
function referenciaRepoConduzido() {
  return path.resolve(__dirname, '..', 'skills', 'executar', 'references', 'repo-conduzido.md');
}

// As quatro linhas `conducao:` do plano (D4, D13 a D15), literais. So le o mapa e nada grava.
function imprimirConducao(c, estagio) {
  console.log('conducao: rainforest');
  console.log(`conducao: escritor ${c.escritor} exclusivo de ${c.extensoes_exclusivas.join(',')}`);
  console.log('conducao: todo despacho com model explicito, sonnet ou haiku');
  console.log(`conducao: referencia ${referenciaRepoConduzido()}`);
}

// Pasta das respostas do dev: mesmo caminho para `estagio` (leitura) e `local` (gravação).
function arquivoLocalDe(nome) {
  return path.join(os.homedir(), '.rainforest', 'territorios', `${nome}.json`);
}

// {arquivo} vem do repo em que se trabalha (nome de arquivo pode ser de terceiro) e a linha
// impressa e executada pela skill: sem aspas, `x$(cmd).prw` vira injecao de comando. Nome so
// com caracteres seguros sai cru; o resto vai entre aspas simples POSIX. As variaveis do
// config local sao do proprio usuario e entram como fragmento de comando, sem aspas.
function citarShell(v) {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(v) ? v : "'" + v.split("'").join("'\\''") + "'";
}

// Comando com `extensoes` só vale para fonte com uma delas: num .py do mesmo repositório ele não sai
// e a variável dele não é cobrada. Sem --arquivo não há o que comparar, e todos saem.
function aplicaAoArquivo(c, arquivo) {
  if (arquivo === undefined || c.extensoes === undefined) return true;
  const ext = path.extname(arquivo).toLowerCase();
  return c.extensoes.some((x) => x.toLowerCase() === ext);
}

function imprimirEstagio(manifesto, estagio, arquivo, conducao) {
  const e = (manifesto.estagios || {})[estagio];
  const disponiveis = pluginsDisponiveis();
  const comandos = ((e && e.comandos) || []).filter((c) => aplicaAoArquivo(c, arquivo));
  for (const a of (e && e.agentes) || []) {
    if (a.obrigatorio === true && indisponivel(a.tipo, disponiveis)) falha(`agente obrigatorio indisponivel: ${a.tipo}`);
  }
  const arquivoLocal = arquivoLocalDe(manifesto.nome);
  let valores = null;
  try {
    valores = JSON.parse(fs.readFileSync(arquivoLocal, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') falha(`config local ilegivel em ${arquivoLocal}: ${err.message}`);
  }
  const usadas = new Set();
  for (const c of comandos) for (const m of c.comando.matchAll(/\{(\w+)\}/g)) if (m[1] !== 'arquivo') usadas.add(m[1]);
  const faltando = [...usadas].filter((v) => !valores || typeof valores[v] !== 'string' || !valores[v].trim());
  if (faltando.length) { console.error(`variavel sem valor em ${arquivoLocal}: ${faltando.join(', ')}`); process.exit(3); }
  console.log(`territorio: ${manifesto.nome}`);
  if (conducao) imprimirConducao(conducao, estagio);
  if (!e) {
    console.log('estagio sem declaracao');
    return;
  }
  if (e.modo) console.log(`modo: ${e.modo}`);
  for (const a of e.agentes || []) {
    if (indisponivel(a.tipo, disponiveis)) {
      console.log(`aviso: agente ${a.tipo} indisponivel, papel padrao do rainforest`);
      continue;
    }
    console.log(`agente: ${a.tipo} obrigatorio=${a.obrigatorio === true} mcp=${a.mcp || 'orquestrador'}`);
  }
  for (const m of e.mcp || []) {
    console.log(`mcp: ${m.tool} quem=${m.quem || 'orquestrador'} obrigatorio=${m.obrigatorio === true}`);
  }
  for (const s of e.skills || []) {
    console.log(indisponivel(s, disponiveis) ? `aviso: skill ${s} indisponivel, papel padrao do rainforest` : `skill: ${s}`);
  }
  for (const c of comandos) {
    const cmd = c.comando.replace(/\{(\w+)\}/g, (m, v) => (v === 'arquivo' ? (arquivo === undefined ? m : citarShell(arquivo)) : valores[v]));
    console.log(`comando: ${c.id} ${cmd} obrigatorio=${c.obrigatorio === true}`);
  }
}

// Valor do flag (`--flag valor`); ausente, ou seguido de outro flag, vira undefined.
function valorDe(resto, flag) {
  const i = resto.indexOf(flag);
  const v = i >= 0 ? resto[i + 1] : undefined;
  return v !== undefined && !v.startsWith('--') ? v : undefined;
}

function raizDe(resto) {
  return path.resolve(valorDe(resto, '--raiz') || process.cwd());
}

// Resolve o território do repositório (mesma regra para `estagio` e `local`); contrato violado sai 2.
function territorioDe(raiz) {
  const apontado = lerApontamento(raiz);
  const t = resolver(descobrirCandidatos(), raiz, apontado);
  if (!t && apontado) falha(`territorio apontado em .rainforest/territorio nao existe: ${apontado}`);
  if (t && t.invalido) falha(`plugin ${t.plugin}: ${t.invalido}`);
  return t;
}

// Respostas do dev (D14, D15): só estas chaves, cada uma com o formato conferido antes de gravar.
const CHAVES_LOCAIS = {
  sem_probat: { formato: 'sim ou nao', aceita: (v) => v === 'sim' || v === 'nao' },
  ambientes_proprios: {
    formato: 'nomes separados por virgula, cada um com letras, digitos, _, . e -',
    aceita: (v) => v.split(',').every((n) => /^[A-Za-z0-9_.-]+$/.test(n)),
  },
};

// Arquivo ausente vale como vazio. Ilegivel lança, e quem chama sai 2 sem tocar no arquivo.
function lerLocal(arq) {
  let texto;
  try {
    texto = fs.readFileSync(arq, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw new Error(`arquivo local ilegivel em ${arq}`);
  }
  let obj = null;
  try {
    obj = JSON.parse(texto);
  } catch {
    obj = null; // só o caminho vai na mensagem: o trecho do JSON pode trazer conteúdo do dev
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(`arquivo local ilegivel em ${arq}: nao e um objeto JSON`);
  return obj;
}

function cmdLocal(acao, resto) {
  const chave = valorDe(resto, '--chave');
  const valor = valorDe(resto, '--valor');
  const uso = () => {
    console.error('uso: territorio.cjs local gravar --chave <chave> --valor <valor> [--raiz <repo>] | local ler --chave <chave> [--raiz <repo>]');
    process.exit(1);
  };
  if (!['gravar', 'ler'].includes(acao) || chave === undefined) uso();
  if (acao === 'gravar' && valor === undefined) uso();
  if (!Object.prototype.hasOwnProperty.call(CHAVES_LOCAIS, chave)) {
    console.error(`chave desconhecida: ${chave} (aceitas: ${Object.keys(CHAVES_LOCAIS).join(', ')})`);
    process.exit(1);
  }
  const regra = CHAVES_LOCAIS[chave];
  if (acao === 'gravar' && !regra.aceita(valor)) {
    console.error(`valor fora do formato para ${chave}: ${regra.formato}`);
    process.exit(2);
  }
  const t = territorioDe(raizDe(resto));
  if (!t) {
    console.error('repositorio sem territorio');
    process.exit(2);
  }
  const arq = arquivoLocalDe(t.manifesto.nome);
  let valores;
  try {
    valores = lerLocal(arq);
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  if (acao === 'ler') {
    if (!Object.prototype.hasOwnProperty.call(valores, chave)) {
      console.error(`${chave} nunca foi respondida`);
      process.exit(3);
    }
    console.log(String(valores[chave]));
    return;
  }
  valores[chave] = valor;
  try {
    gravarJson(arq, valores);
  } catch (err) {
    console.error(`nao foi possivel gravar ${arq}: ${err.message}`);
    process.exit(3);
  }
  console.log(`gravado: ${chave}`);
}

function main() {
  const [sub, estagio, ...resto] = process.argv.slice(2);
  if (sub === 'local') return cmdLocal(estagio, resto);
  if (sub !== 'estagio' || !estagio) {
    console.error('uso: territorio.cjs estagio <nome> [--raiz <repo>] [--arquivo <caminho>]');
    process.exit(1);
  }
  const raiz = raizDe(resto);
  const j = resto.indexOf('--arquivo');
  const arquivo = j >= 0 ? resto[j + 1] : undefined;
  const t = territorioDe(raiz);
  const conducao = t ? conducaoDeRepo(raiz) : null;
  if (resto.includes('--json')) {
    imprimirJson(t ? t.manifesto : null, estagio, conducao);
    return;
  }
  if (!t) {
    console.log('sem territorio');
    return;
  }
  imprimirEstagio(t.manifesto, estagio, arquivo, conducao);
}

main();
