#!/usr/bin/env node
/**
 * Rastro local — leva o `docs/rainforest/` ignorado de um slug fechado do worktree
 * para o checkout principal, antes de o worktree ser removido (design D8).
 *
 * Uso:
 *   node scripts/rastro-local.cjs copiar --slug <slug> [--raiz <worktree>]
 *
 * Exits: 0 copiado (ou nada a copiar, ou já copiado antes); 1 uso errado (slug
 * inválido); 2 recusa por regra (fluxo aberto, destino diferente, symlink, conferência
 * de hash falhou); 3 falta algo no ambiente (estado do slug, checkout principal).
 *
 * O que vai: só arquivo ignorado e não rastreado pelo git (um arquivo versionado
 * chega ao principal pelo próprio git). Lista: `estado/<slug>.json`,
 * `planos/<slug>.md` e `.pr.md`, `varredura/<slug>.txt`, `conducao/<slug>.json` (os ok
 * do usuário por gate e ambiente), `reguas/<slug>.md` e `-rodadas.tsv`, `mapas/` inteiro
 * e, em `portoes/`, o que se chama `<slug>` seguido de `.`, `-` ou `/`. `provas/` e `recibos/` não existem em `docs/rainforest/` (o recibo
 * fica em `.rainforest/colheita/`, fora desta pasta), então não entram.
 *
 * Mapa não tem slug no nome, e o `COBERTURA.md` é reescrito a cada demanda: quando o do
 * principal é outro, o deste fluxo entra ao lado como `<nome>.<slug><ext>`, com aviso.
 *
 * Prefixo entre slugs: com `s` e `s-2`, o nome `s-2.md` casa `s-` e `copiar s`
 * leva também o arquivo de `s-2` em `portoes/`. É mais que o necessário, nunca
 * menos, e a recusa de destino diferente protege o principal. Fixado no caso
 * "prefixo s e s-2" da bateria.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync, execFileSync } = require("node:child_process");
const { caminhoExecutavel } = require(path.join(__dirname, "..", "hooks", "lib", "resolver-executavel.cjs"));
const { proximo } = require("./estado.cjs");

const RAIZ_REL = "docs/rainforest";
const MAPAS_REL = `${RAIZ_REL}/mapas`;

function git(dir, args) {
  return execFileSync(caminhoExecutavel("git"), args, {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  });
}

/** Caminho com `/`, sem `./` inicial nem `/` final. */
function normalizar(caminho) {
  return String(caminho).replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

/** lstat que devolve null quando o caminho não existe (só essa falha é tratada). */
function lstatOuNull(p) {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

function real(p) {
  return fs.realpathSync.native(p);
}

function hashDe(arquivo) {
  return crypto.createHash("sha256").update(fs.readFileSync(arquivo)).digest("hex");
}

/** Checkout principal: o primeiro item de `git worktree list --porcelain`. */
function principalDe(dir) {
  const saida = git(dir, ["worktree", "list", "--porcelain"]);
  const linha = saida.split("\n").find((l) => l.startsWith("worktree "));
  return linha ? path.resolve(linha.slice("worktree ".length).trim()) : null;
}

/** Arquivos regulares abaixo de `rel` (relativo a `base`). null se achar symlink ou o caminho não existir. */
function arquivosDe(base, rel) {
  const st = lstatOuNull(path.join(base, rel));
  if (!st || st.isSymbolicLink()) return null;
  if (st.isFile()) return [rel];
  if (!st.isDirectory()) return null;
  const achados = [];
  for (const nome of fs.readdirSync(path.join(base, rel))) {
    const sub = arquivosDe(base, `${rel}/${nome}`);
    if (sub === null) return null;
    achados.push(...sub);
  }
  return achados;
}

/** true se o arquivo do principal existe, é regular e tem o mesmo hash da origem. */
function mesmoArquivo(origem, destino) {
  const st = lstatOuNull(destino);
  if (!st || !st.isFile() || st.isSymbolicLink()) return false;
  return hashDe(origem) === hashDe(destino);
}

/** Nome do mapa deste fluxo quando o principal já tem outro com o nome original. */
function mapaDoSlug(rel, slug) {
  const { dir, name, ext } = path.posix.parse(rel);
  return `${dir}/${name}.${slug}${ext}`;
}

/**
 * O arquivo já está no principal? No mesmo caminho ou, sendo mapa, ao lado dele com o
 * nome de um slug. O `copiar` e o `rastroCopiado` respondem por aqui.
 */
function estaNoPrincipal(dir, principal, rel) {
  const origem = path.join(dir, rel);
  if (mesmoArquivo(origem, path.join(principal, rel))) return true;
  if (!rel.startsWith(`${MAPAS_REL}/`)) return false;
  const pasta = path.join(principal, path.dirname(rel));
  const { name, ext } = path.posix.parse(rel);
  if (!fs.existsSync(pasta)) return false;
  return fs.readdirSync(pasta).some((n) => n.startsWith(`${name}.`) && n.endsWith(ext) && mesmoArquivo(origem, path.join(pasta, n)));
}

/** true se o arquivo é ignorado pelo git e não rastreado (`check-ignore` não casa rastreado). */
function ignorado(dir, rel) {
  const r = spawnSync(caminhoExecutavel("git"), ["check-ignore", "-q", "--", rel], {
    cwd: dir,
    stdio: "ignore",
    windowsHide: true,
  });
  return r.status === 0;
}

/**
 * Arquivos do slug que o `copiar` leva, relativos à raiz. null se houver symlink.
 * Lista vazia = nada ignorado do slug (versionado no git, ou já fora).
 */
function arquivosDoSlug(dir, slug) {
  const pastas = [
    `${RAIZ_REL}/estado/${slug}.json`,
    `${RAIZ_REL}/planos/${slug}.md`,
    `${RAIZ_REL}/planos/${slug}.pr.md`,
    `${RAIZ_REL}/varredura/${slug}.txt`,
    `${RAIZ_REL}/conducao/${slug}.json`,
    `${RAIZ_REL}/reguas/${slug}.md`,
    `${RAIZ_REL}/reguas/${slug}-rodadas.tsv`,
    // Mapa é por fatia, sem slug no nome. No worktree só existe o que este fluxo escreveu.
    MAPAS_REL,
  ];
  const pastaPortoes = path.join(dir, RAIZ_REL, "portoes");
  if (fs.existsSync(pastaPortoes)) {
    for (const nome of fs.readdirSync(pastaPortoes)) {
      if (nome === slug || nome.startsWith(`${slug}.`) || nome.startsWith(`${slug}-`)) {
        pastas.push(`${RAIZ_REL}/portoes/${nome}`);
      }
    }
  }
  const achados = [];
  for (const rel of pastas) {
    if (!lstatOuNull(path.join(dir, rel))) continue;
    const arquivos = arquivosDe(dir, rel);
    if (arquivos === null) return null;
    for (const f of arquivos) if (ignorado(dir, f)) achados.push(f);
  }
  return [...new Set(achados)];
}

/**
 * O caminho do `git status --ignored` (em geral `docs/rainforest/` inteiro) já está
 * no checkout principal, arquivo por arquivo, com o mesmo hash? Só `true` com prova:
 * caminho em `docs/rainforest/` ou abaixo, e todo arquivo regular dali com par igual.
 * Qualquer falha (leitura, symlink, pasta vazia, principal não achado) responde `false`.
 * Quem chama o `limpar-worktrees` usa isto antes de remover: na dúvida, segura.
 */
function rastroCopiado(dir, caminho) {
  try {
    const rel = normalizar(caminho);
    if (rel.split("/").includes("..")) return false;
    if (rel !== RAIZ_REL && !rel.startsWith(`${RAIZ_REL}/`)) return false;
    const principal = principalDe(dir);
    if (!principal || real(principal) === real(dir)) return false;
    const arquivos = arquivosDe(dir, rel);
    if (!arquivos || arquivos.length === 0) return false;
    return arquivos.every((f) => estaNoPrincipal(dir, principal, f));
  } catch {
    return false;
  }
}

/** Copia o rastro do slug. Confere todos os destinos antes de gravar o primeiro. */
function copiar(dir, slug) {
  if (!slug || /[\\/:]/.test(slug) || slug.includes("..")) {
    console.error(`RECUSADO: slug invalido: ${slug}`);
    console.error("  Slug e chave de caminho: nao aceita barra, contrabarra, dois-pontos nem \"..\".");
    return 1;
  }
  const arqEstado = path.join(dir, RAIZ_REL, "estado", `${slug}.json`);
  if (!lstatOuNull(arqEstado)) {
    console.error(`RECUSADO: sem estado do slug em ${RAIZ_REL}/estado/${slug}.json`);
    return 3;
  }
  let estado;
  try {
    estado = JSON.parse(fs.readFileSync(arqEstado, "utf8"));
  } catch (e) {
    console.error(`RECUSADO: estado do slug ilegivel: ${e.message}`);
    return 3;
  }
  const aberto = proximo(estado);
  if (aberto !== null) {
    console.error(`RECUSADO: fluxo '${slug}' ainda aberto (proximo: ${aberto}). Nada copiado: o principal passaria a mostrar fluxo aberto.`);
    return 2;
  }
  let principal = null;
  try {
    principal = principalDe(dir);
  } catch {
    principal = null;
  }
  if (!principal) {
    console.error("RECUSADO: checkout principal nao encontrado em git worktree list.");
    return 3;
  }
  if (real(principal) === real(dir)) {
    console.error("RECUSADO: este diretorio e o checkout principal; nada a levar.");
    return 2;
  }
  const candidatos = arquivosDoSlug(dir, slug);
  if (candidatos === null) {
    console.error("RECUSADO: symlink no rastro do slug; nada copiado.");
    return 2;
  }
  if (candidatos.length === 0) {
    console.log(`nada a copiar: ${slug} nao tem arquivo ignorado em ${RAIZ_REL}/ (versionado no git, ou ja copiado e apagado)`);
    return 0;
  }

  const aCopiar = [];
  let jaCopiados = 0;
  for (const rel of candidatos) {
    if (estaNoPrincipal(dir, principal, rel)) {
      jaCopiados++;
      continue;
    }
    const ocupado = rel.startsWith(`${MAPAS_REL}/`) && lstatOuNull(path.join(principal, rel));
    const relDestino = ocupado ? mapaDoSlug(rel, slug) : rel;
    const st = lstatOuNull(path.join(principal, relDestino));
    if (!st) {
      aCopiar.push({ rel, relDestino });
      continue;
    }
    if (!st.isFile() || st.isSymbolicLink()) {
      console.error(`RECUSADO: destino nao e arquivo regular, nada copiado: ${relDestino}`);
      return 2;
    }
    console.error(`RECUSADO: destino diferente, sem sobrescrever, nada copiado: ${relDestino}`);
    console.error('  Compare os dois arquivos, junte o que faltar no do principal ou renomeie um deles, e rode de novo antes de remover o worktree.');
    return 2;
  }

  for (const { rel, relDestino } of aCopiar) {
    const destino = path.join(principal, relDestino);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(path.join(dir, rel), destino);
    if (relDestino !== rel) console.log(`aviso: o principal ja tem outro ${rel}; o deste fluxo ficou em ${relDestino}`);
  }
  for (const rel of candidatos) {
    if (!estaNoPrincipal(dir, principal, rel)) {
      console.error(`RECUSADO: conferencia por hash falhou depois da copia: ${rel}`);
      return 2;
    }
  }
  console.log(`copiado: ${aCopiar.length} arquivo(s) de ${slug} para ${principal}; ja copiados antes: ${jaCopiados}`);
  return 0;
}

function valor(argv, nome) {
  const i = argv.indexOf(`--${nome}`);
  return i === -1 ? null : argv[i + 1] || null;
}

function main(argv) {
  if (argv[0] !== "copiar") {
    console.error("uso: node scripts/rastro-local.cjs copiar --slug <slug> [--raiz <worktree>]");
    return 1;
  }
  const slug = valor(argv, "slug");
  if (!slug) {
    console.error("uso: falta --slug <slug>");
    return 1;
  }
  let dir;
  try {
    dir = valor(argv, "raiz") || git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
  } catch {
    console.error("RECUSADO: nao esta num repositorio git.");
    return 3;
  }
  return copiar(path.resolve(dir), slug);
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { rastroCopiado, copiar, principalDe };
