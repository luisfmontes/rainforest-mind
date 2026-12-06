#!/usr/bin/env node
// Livro de repos: uma linha JSON por avaliação de repositório, fora do git.
// Uso: node scripts/livro.cjs <registrar [--revisita] | listar [--contar] | buscar <termo> | --help>
//
// Entrada do `registrar`: um objeto JSON lido inteiro do stdin. Campos aceitos:
// repo, data, veredito (obrigatórios) e reprovou_em, ultimo_push, relatorio (opcionais).
// `revisita_de` é escrito pelo script; a entrada nunca o traz.
//
// A raiz sai da mesma cadeia de níveis que o ideias.cjs usa (RFM_ROOT vence tudo).
const fs = require("fs");
const path = require("path");
const { comTrava, lerVivo, parseLinhas } = require(path.join(__dirname, "..", "hooks", "lib", "trava-jsonl.cjs"));
const { gravarBackup } = require(path.join(__dirname, "lib", "backup-rotativo.cjs"));
const { classificarVeredito, CORTE_PADRAO } = require(path.join(__dirname, "conferir-livro-de-repos.cjs"));

const RAIZ = (() => {
  const local = path.resolve(__dirname, "..");
  try {
    const { resolverRaiz } = require("../hooks/lib/raiz.cjs");
    return resolverRaiz({ plugin: local }).raiz || local;
  } catch {
    return local;
  }
})();
const ALVO = path.join(RAIZ, "livro-de-repos.jsonl");
const DIR_BACKUP = path.join(RAIZ, ".livro-backups");
const TRAVA = path.join(RAIZ, ".livro.lock");

const OBRIGATORIOS = ["repo", "data", "veredito"];
const OPCIONAIS = ["reprovou_em", "ultimo_push", "relatorio"];
const ACEITOS = [...OBRIGATORIOS, ...OPCIONAIS];

const USO = `uso: node scripts/livro.cjs <subcomando>
  registrar [--revisita]   lê um objeto JSON do stdin e grava uma linha
  listar [--contar]        imprime o livro (ou só o número de linhas)
  buscar <termo>           imprime as linhas cujo repo contém o termo`;

// Recusa de entrada: exit 2. Uso errado: exit 1 com o uso impresso.
class Recusa extends Error {}
class Uso extends Error {}

function normalizarRepo(repo) {
  return String(repo).trim().toLowerCase();
}

function lerLivro() {
  return lerVivo(ALVO, { exigeExistir: false });
}

function parseEntrada(texto) {
  let obj;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Recusa("entrada não é um objeto JSON");
  }
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Recusa("entrada não é um objeto JSON");
  }
  return obj;
}

function validarEntrada(novo) {
  for (const campo of Object.keys(novo)) {
    if (!ACEITOS.includes(campo)) throw new Recusa(`campo desconhecido: ${campo}`);
  }
  for (const campo of OBRIGATORIOS) {
    if (typeof novo[campo] !== "string" || novo[campo].trim() === "") {
      throw new Recusa(`campo obrigatório ausente: ${campo}`);
    }
  }
  for (const campo of OPCIONAIS) {
    if (campo in novo && typeof novo[campo] !== "string") {
      throw new Recusa(`campo ${campo} deve ser string`);
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(novo.data)) throw new Recusa(`data inválida: ${novo.data}`);
  if (novo.data > CORTE_PADRAO) {
    const c = classificarVeredito(novo.veredito);
    if (c.tipo !== "ok") throw new Recusa(`veredito recusado: ${c.motivo}`);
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

    if (ultima && !revisita) throw new Recusa(`repo já registrado em ${ultima.data}; use --revisita`);
    if (!ultima && revisita) throw new Recusa(`--revisita sem registro anterior de ${novo.repo}`);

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

function main(argv) {
  const [sub, ...resto] = argv;
  if (sub === "--help") {
    console.log(USO);
    return 0;
  }
  if (sub === "registrar") return registrar(resto);
  if (sub === "listar") return listar(resto);
  if (sub === "buscar") return buscar(resto);
  throw new Uso(sub ? `subcomando desconhecido: ${sub}` : "subcomando ausente");
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    if (e instanceof Recusa) {
      console.error(e.message);
      process.exitCode = 2;
    } else if (e instanceof Uso) {
      console.error(e.message);
      console.error(USO);
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}
