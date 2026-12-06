#!/usr/bin/env node
// Livro de repos: uma linha JSON por avaliação de repositório, fora do git.
// Uso: node scripts/livro.cjs <registrar [--revisita] | listar [--contar] | buscar <termo> | importar --tabela <md> | --help>
//
// Entrada do `registrar`: um objeto JSON lido inteiro do stdin. Campos aceitos:
// repo, data, veredito (obrigatórios) e reprovou_em, ultimo_push, relatorio (opcionais).
// `revisita_de` é escrito pelo script; a entrada nunca o traz.
//
// A raiz sai da mesma cadeia de níveis que o ideias.cjs usa (RFM_ROOT vence tudo).
const fs = require("fs");
const path = require("path");
const os = require("os");
const { comTrava, lerVivo, parseLinhas } = require(path.join(__dirname, "..", "hooks", "lib", "trava-jsonl.cjs"));
const { gravarBackup } = require(path.join(__dirname, "lib", "backup-rotativo.cjs"));
const { classificarVeredito, extrairTabelaAvaliados, CORTE_PADRAO } = require(path.join(__dirname, "conferir-livro-de-repos.cjs"));

const RAIZ = (() => {
  const plugin = path.resolve(__dirname, "..");
  try {
    const { resolverRaiz } = require("../hooks/lib/raiz.cjs");
    return resolverRaiz({ plugin }).raiz || path.join(os.homedir(), ".rainforest");
  } catch {
    return path.join(os.homedir(), ".rainforest");
  }
})();
const ALVO = path.join(RAIZ, "livro-de-repos.jsonl");
const DIR_BACKUP = path.join(RAIZ, ".livro-backups");
const TRAVA = path.join(RAIZ, ".livro.lock");

const OBRIGATORIOS = ["repo", "data", "veredito"];
const OPCIONAIS = ["reprovou_em", "ultimo_push", "relatorio"];
const ACEITOS = [...OBRIGATORIOS, ...OPCIONAIS];

// Relatórios de avaliação de repo que moram em `<raiz>/relatorios-repos/` (D4).
// Um relatorio citado na tabela que não está nesta lista fica em `relatorios/` do plugin.
const LISTA_D4 = [
  "2026-08-21-batedor-proposta-de-testador-robusto.md",
  "2026-08-25-avaliacao-christopherkahler-base.md",
  "2026-08-26-batedor-seis-repos-indicados.md",
  "2026-08-28-batedor-repos.md",
  "2026-09-23-batedor-doze-repos-indicados.md",
  "2026-09-23-fast-jev-e-laya-poda-por-classificador.md",
  "2026-09-29-batedor-strands-reef-flowsint.md",
  "2026-10-09-batedor-revisitas-e-busca.md",
  "2026-10-10-anti-slop-tres-repos.md",
  "2026-10-10-claude-cockpit-troca-de-conta.md",
  "2026-10-16-batedor-buscas-e-revisitas.md",
  "2026-10-17-buildpartner-plugin.md",
  "2026-10-23-batedor-ronda.md",
  "2026-10-24-releitura-do-livro.md",
  "2026-11-06-salvos-instagram.md",
  "2026-12-02-harness2.md",
  "2026-12-02-obscura.md",
  "2026-12-06-icm-van-clief.md",
];

const USO = `uso: node scripts/livro.cjs <subcomando>
  registrar [--revisita]   lê um objeto JSON do stdin e grava uma linha
  listar [--contar]        imprime o livro (ou só o número de linhas)
  buscar <termo>           imprime as linhas cujo repo contém o termo
  importar --tabela <md>   grava a tabela "## Avaliados" num livro vazio`;

// Erro de entrada: exit 2. Uso errado: exit 1 com o uso impresso.
class Erro extends Error {}
class Uso extends Error {}

function normalizarRepo(repo) {
  return String(repo).trim().toLowerCase();
}

// Toda leitura do livro passa por aqui. Linha JSON válida que não é objeto
// (null, número, string, array) corrompe o livro: parseLinhas aceita, e o
// acesso a `.repo` quebraria com stack. Aqui vira erro comum, sem stack.
function lerLivro() {
  const linhas = lerVivo(ALVO, { exigeExistir: false });
  parseLinhas(linhas, ALVO).forEach((o, i) => {
    if (o === null || typeof o !== "object" || Array.isArray(o)) {
      throw new Error(`livro corrompido na linha ${i + 1}`);
    }
  });
  return linhas;
}

function parseEntrada(texto) {
  let obj;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Erro("entrada não é um objeto JSON");
  }
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Erro("entrada não é um objeto JSON");
  }
  return obj;
}

function validarEntrada(novo) {
  for (const campo of Object.keys(novo)) {
    if (!ACEITOS.includes(campo)) throw new Erro(`campo desconhecido: ${campo}`);
  }
  for (const campo of OBRIGATORIOS) {
    if (typeof novo[campo] !== "string" || novo[campo].trim() === "") {
      throw new Erro(`campo obrigatório ausente: ${campo}`);
    }
  }
  for (const campo of OPCIONAIS) {
    if (campo in novo && typeof novo[campo] !== "string") {
      throw new Erro(`campo ${campo} deve ser string`);
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(novo.data)) throw new Erro(`data inválida: ${novo.data}`);
  // Forma AAAA-MM-DD não basta: 2026-13-45 passa na regex. A data tem de existir.
  // Data impossível dá Invalid Date, e toISOString() lançaria: por isso o isNaN antes.
  const dataReal = new Date(`${novo.data}T00:00:00Z`);
  if (Number.isNaN(dataReal.getTime()) || dataReal.toISOString().slice(0, 10) !== novo.data) {
    throw new Erro(`data inválida: ${novo.data}`);
  }
  if (novo.data > CORTE_PADRAO) {
    const c = classificarVeredito(novo.veredito);
    if (c.tipo !== "ok") throw new Erro(`veredito recusado: ${c.motivo}`);
  }
  return novo;
}

// Gravação verificada: copia a de ideias.cjs. Escreve em .tmp, troca por
// renameSync, relê do disco e confere byte a byte as linhas que não são alvo.
// Se algo falhar, reverte pelo backup; sem backup (arquivo não existia),
// remove o que acabou de criar.
function gravar(linhasAntes, linhasDepois, alvos, rotulo) {
  const existia = fs.existsSync(ALVO);
  const backup = existia ? gravarBackup(ALVO, DIR_BACKUP, { teto: 10, prefixo: "livro" }) : null;

  const tmp = ALVO.replace(/\.jsonl$/, ".jsonl.tmp");
  fs.writeFileSync(tmp, linhasDepois.join("\n") + "\n", "utf8");
  fs.renameSync(tmp, ALVO);

  const relidas = lerVivo(ALVO);
  const problemas = [];
  if (relidas.length !== linhasDepois.length) {
    problemas.push(`contagem no disco ${relidas.length} != esperada ${linhasDepois.length}`);
  }
  let intocadas = 0;
  const limite = Math.min(linhasAntes.length, relidas.length);
  for (let i = 0; i < limite; i++) {
    if (alvos.has(i)) continue;
    if (linhasAntes[i] === relidas[i]) intocadas += 1;
    else problemas.push(`linha ${i + 1} mudou e não devia`);
  }
  try {
    parseLinhas(relidas, ALVO);
  } catch (e) {
    problemas.push(e.message);
  }

  const naoAlvo = linhasAntes.length - [...alvos].filter((i) => i < linhasAntes.length).length;
  console.log(`  contagem: ${linhasAntes.length} -> ${relidas.length}`);
  console.log(`  linhas nao-alvo identicas byte a byte: ${intocadas}/${naoAlvo}`);

  if (problemas.length) {
    if (backup) fs.copyFileSync(backup.backup, ALVO);
    else fs.unlinkSync(ALVO);
    throw new Error(`${rotulo} REVERTIDO — ${problemas.join("; ")}`);
  }
  console.log(`  ${rotulo}: ok`);
}

function registrar(args) {
  let revisita = false;
  for (const a of args) {
    if (a === "--revisita") revisita = true;
    else throw new Uso(`argumento desconhecido para registrar: ${a}`);
  }

  const novo = validarEntrada(parseEntrada(fs.readFileSync(0, "utf8")));
  const chave = normalizarRepo(novo.repo);

  // Raiz só existe depois de a entrada passar; a trava precisa dela.
  fs.mkdirSync(RAIZ, { recursive: true });
  comTrava(TRAVA, () => {
    const antes = lerLivro();
    const objs = parseLinhas(antes, ALVO);
    const iguais = objs.filter((o) => typeof o.repo === "string" && normalizarRepo(o.repo) === chave);
    const ultima = iguais[iguais.length - 1];

    if (ultima && !revisita) throw new Erro(`repo já registrado em ${ultima.data}; use --revisita`);
    if (!ultima && revisita) throw new Erro(`--revisita sem registro anterior de ${novo.repo}`);

    const linha = { ...novo };
    if (revisita) linha.revisita_de = ultima.data;
    const depois = [...antes, JSON.stringify(linha)];
    gravar(antes, depois, new Set([antes.length]), "registrar");
    console.log(`registrado: ${novo.repo} (${depois.length} linhas no livro)`);
  });
  return 0;
}

function listar(args) {
  let contar = false;
  for (const a of args) {
    if (a === "--contar") contar = true;
    else throw new Uso(`argumento desconhecido para listar: ${a}`);
  }
  const linhas = lerLivro();
  if (linhas.length === 0) {
    console.log("livro vazio");
  } else if (contar) {
    console.log(String(linhas.length));
  } else {
    for (const l of linhas) console.log(l);
  }
  return 0;
}

function buscar(args) {
  if (args.length !== 1) throw new Uso("buscar precisa de exatamente um termo");
  const termo = args[0].toLowerCase();
  const linhas = lerLivro();
  if (linhas.length === 0) {
    console.log("livro vazio");
    return 0;
  }
  const objs = parseLinhas(linhas, ALVO);
  // Só a última linha pode ser descartada por parseLinhas, então o índice bate.
  let achou = false;
  objs.forEach((o, i) => {
    if (String(o.repo || "").toLowerCase().includes(termo)) {
      console.log(linhas[i]);
      achou = true;
    }
  });
  if (!achou) console.log("nenhum");
  return 0;
}

// Primeiro relatorio citado em qualquer célula da linha, com o caminho que ele tem na raiz.
function relatorioDaLinha(cels) {
  const m = cels.join(" ").match(/relatorios\/([A-Za-z0-9._-]+\.md)/);
  if (!m) return undefined;
  return LISTA_D4.includes(m[1]) ? `relatorios-repos/${m[1]}` : `relatorios/${m[1]}`;
}

// Converte as linhas da tabela em JSONL, sem rejulgar veredito nem duplicata (D3).
// `revisita_de` aponta para a ocorrência anterior mais próxima do mesmo repo.
function linhasDaTabela(linhasTabela) {
  const saida = [];
  const ultimaData = new Map();
  for (const { cels } of linhasTabela) {
    const repo = cels[0].replace(/^`+|`+$/g, "");
    const chave = normalizarRepo(repo);
    const linha = { repo, data: cels[1], veredito: cels[2] };
    if (cels.length > 3) linha.reprovou_em = cels[3];
    if (cels.length > 4) linha.ultimo_push = cels[4];
    const relatorio = relatorioDaLinha(cels);
    if (relatorio) linha.relatorio = relatorio;
    if (ultimaData.has(chave)) linha.revisita_de = ultimaData.get(chave);
    ultimaData.set(chave, cels[1]);
    saida.push(JSON.stringify(linha));
  }
  return saida;
}

// Conferência da tabela antes de gravar nada (D3). A primeira linha tem de ser o
// cabeçalho Repo | Data | Veredito nas colunas 1 a 3; cada linha de dado tem repo
// não vazio e data em AAAA-MM-DD. Recusa com Erro, e importar devolve exit 1.
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function validarTabela(extraida) {
  const cab = extraida.cabecalho.map((c) => c.trim());
  const cabecalhoOk = ["Repo", "Data", "Veredito"].every((nome, i) => cab[i] === nome);
  if (!cabecalhoOk) throw new Erro(`cabeçalho da tabela inesperado: ${cab.join(" | ")}`);
  for (const { numeroNoArquivo, cels } of extraida.linhas) {
    const repo = cels[0].replace(/^`+|`+$/g, "").trim();
    if (repo === "") throw new Erro(`linha ${numeroNoArquivo} da tabela: repo vazio`);
    if (!DATA_ISO.test(cels[1])) {
      throw new Erro(`linha ${numeroNoArquivo} da tabela: data fora de AAAA-MM-DD: ${cels[1]}`);
    }
  }
}

function importar(args) {
  if (args.length !== 2 || args[0] !== "--tabela") throw new Uso("importar precisa de --tabela <arquivo.md>");
  const tabela = args[1];
  if (!fs.existsSync(tabela)) {
    console.error(`tabela não encontrada: ${tabela}`);
    return 1;
  }
  const extraida = extrairTabelaAvaliados(fs.readFileSync(tabela, "utf8"));
  if (extraida.erro) {
    console.error(extraida.erro);
    return 1;
  }
  try {
    validarTabela(extraida);
  } catch (e) {
    if (!(e instanceof Erro)) throw e;
    console.error(e.message);
    return 1;
  }
  if (extraida.linhas.length === 0) {
    console.error('tabela sob "## Avaliados" não tem linhas de dados');
    return 1;
  }
  const novas = linhasDaTabela(extraida.linhas);

  fs.mkdirSync(RAIZ, { recursive: true });
  comTrava(TRAVA, () => {
    const vivas = lerLivro();
    if (vivas.length > 0) throw new Erro(`destino já tem ${vivas.length} linha(s); importar só grava em livro vazio`);
    gravar([], novas, new Set(), "importar");
    console.log(`importadas: ${novas.length}`);
  });
  return 0;
}

function main(argv) {
  const [sub, ...resto] = argv;
  if (sub === "--help") {
    console.log(USO);
    return 0;
  }
  if (sub === "registrar") return registrar(resto);
  if (sub === "listar") return listar(resto);
  if (sub === "buscar") return buscar(resto);
  if (sub === "importar") return importar(resto);
  throw new Uso(sub ? `subcomando desconhecido: ${sub}` : "subcomando ausente");
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    if (e instanceof Erro) {
      console.error(e.message);
      process.exitCode = 2;
    } else if (e instanceof Uso) {
      console.error(e.message);
      console.error(USO);
      process.exitCode = 1;
    } else {
      // Erro que não é recusa de validação (trava, reversão, livro corrompido):
      // mensagem sem stack, exit 1.
      console.error(`erro: ${e.message}`);
      process.exitCode = 1;
    }
  }
}
