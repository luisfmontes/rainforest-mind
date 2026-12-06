#!/usr/bin/env node
// @categoria: sensor
/**
 * Quantos commits a base acumulou desde o ultimo bump de versao — e a partir de
 * quantos isso vira problema.
 *
 * O INCIDENTE, 2026-08-26. O `plugin.json` estava em 0.77.0 desde 25/08. A `main`
 * tinha 18 commits alem disso: quatro PRs de regra, tres defeitos de producao, uma
 * trava de borda nova. Nada disso estava rodando na maquina — porque o plugin que
 * EXECUTA nao e o clone, e o cache
 * `~/.claude/plugins/cache/<mkt>/<plugin>/<versao>/`, indexado pela VERSAO. Sem
 * bump, o `claude plugin update` nao tem versao nova para buscar e o snapshot de
 * ontem continua sendo o que roda.
 *
 * O `/saude` ja media essa distancia e dizia "o que EXECUTA esta atras: 18
 * commit(s) atras". O que faltava era alguem OLHAR no momento em que ainda da para
 * agir: o fecho. Era habito, e habito nao dispara — o bump nunca esteve escrito no
 * CONTRIBUTING.md, nem na skill `fechar`, nem nas 17 regras.
 *
 * Por que um teto em vez de "qualquer commit": logo depois de todo merge existe
 * pelo menos um commit sem release, e isso e' normal. Reclamar sempre seria ruido
 * que se aprende a ignorar — o defeito e o ACUMULO. O teto e' onde acumulo demais
 * comeca, e e' ajustavel por `--teto`.
 *
 * Uso:
 *   node scripts/conferir-versao.cjs                 # teto padrao
 *   node scripts/conferir-versao.cjs --teto 10
 *   node scripts/conferir-versao.cjs --json
 *   node scripts/conferir-versao.cjs --base origin/main
 *   node scripts/conferir-versao.cjs --sem-fetch     # nao busca origin/main
 *
 * Alem do teto de commits, o script compara a versao declarada no manifesto
 * local com a de `origin/main`: se a local nao for MAIOR (empatou ou ficou
 * para tras), recusa citando os dois numeros — reverter a versao a mao para
 * uma ja publicada, ou esquecer de subi-la, tambem e' "nao ha versao nova
 * para o `claude plugin update` buscar", so que sem nenhum commit acumulado.
 * Comparacao e' semver por componente numerico (major.minor.patch), nunca
 * comparacao de string. Sem `origin/main` resolvivel — clone sem remoto,
 * tarball, fixture de bateria — a comparacao e' pulada e a saida diz isso;
 * nunca vira recusa nem exit `4`.
 *
 * Saida:
 *   exit 0  medido, versao local maior que a de origin/main (ou comparacao
 *           pulada) e contagem de commits abaixo do teto
 *   exit 2  RECUSADO — versao local nao-maior que a de origin/main, OU
 *           contagem de commits no teto ou acima
 *   exit 4  NAO MEDIU — o repositorio E um plugin (tem
 *           `.claude-plugin/plugin.json`) e o manifesto nao pode ser lido
 *           (ausente do JSON valido, ou sem campo `version` string)
 *   exit 0  "nao ha o que conferir aqui" — pasta sem git, repositorio que nao
 *           e um plugin, ou historico raso sem nenhum commit de bump. Falha
 *           ABERTA de proposito: isto nao e' guarda-corpo de seguranca, e
 *           travar o fecho de quem trabalha fora do repositorio do plugin
 *           seria pior que o problema que resolve. Distinto do exit `4`
 *           acima: aqui nao ha o que conferir; la, havia e a leitura falhou.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { caminhoExecutavel } = require(path.join(__dirname, '..', 'hooks', 'lib', 'resolver-executavel.cjs'));

/**
 * Descobre a raiz do repositório git do cwd (diretório de execução),
 * não da instalação do plugin. Se o cwd não estiver em um repositório git,
 * devolve null.
 */
function raizDoCwd() {
  try {
    return execFileSync(caminhoExecutavel("git"), ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      cwd: process.cwd(),
    }).trim();
  } catch {
    return null;
  }
}

const RAIZ = raizDoCwd() || path.resolve(__dirname, "..");
const MANIFESTO = path.join(".claude-plugin", "plugin.json");
// Caminho de refspec do git (`git show ref:caminho`) usa SEMPRE barra normal,
// independente de SO — nao e' o mesmo valor que MANIFESTO acima no Windows.
const MANIFESTO_REF = ".claude-plugin/plugin.json";
const TETO_PADRAO = 5;

function git(args) {
  try {
    return execFileSync(caminhoExecutavel("git"), ["-C", RAIZ, "-c", "core.quotepath=false", ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function valorDe(flag) {
  const i = process.argv.indexOf(`--${flag}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

/**
 * Busca a branch `main` do remoto `origin` com timeout de 15s.
 * Se falhar (rede, timeout), imprime aviso e continua.
 * Se nao houver remoto, nao imprime nada (ausencia de remoto nao e falha).
 * A comparacao com origin/main prossegue usando a ref local, que pode estar velha.
 */
function buscarOrigem(raiz) {
  // Verifica se ha remoto origin antes de tentar fetch
  const temRemoto = git(["remote", "get-url", "origin"]) !== null;
  if (!temRemoto) {
    return; // Sem remoto, nao tem o que fazer
  }
  try {
    execFileSync(caminhoExecutavel("git"), ["-C", raiz, "fetch", "origin", "main"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
    });
  } catch {
    console.log("aviso: fetch falhou");
  }
}

/** Versao declarada no manifesto, ou null se ilegivel. */
function versaoDoManifesto() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(RAIZ, MANIFESTO), "utf8"));
    return typeof m.version === "string" ? m.version : null;
  } catch {
    return null;
  }
}

/**
 * Versao declarada no manifesto de `origin/main`, ou null se nao deu para ler
 * (origin/main nao resolve, o arquivo nao existe la, saida vazia, ou o JSON e'
 * invalido/sem campo `version` string).
 *
 * A trava que importa aqui e a guarda de saida VAZIA: vazio vira "nao consegui
 * ler", nunca "as versoes sao iguais" (D6 do design). Vazio silencioso virando
 * igualdade seria o mesmo defeito que este script existe para pegar, um andar
 * acima.
 *
 * O `MSYS_NO_PATHCONV=1` e cinto de seguranca, nao a trava. Medido em
 * 2026-09-05: a conversao de `origin/main:.claude-plugin/plugin.json` num
 * caminho Windows e feita pelo SHELL do MSYS, e `execFileSync` vai direto ao
 * CreateProcess sem shell — a mesma chamada, com e sem a variavel, leu os
 * mesmos 372 bytes. Fica porque e barata e protege quem um dia trocar isto por
 * uma chamada com shell; nao fica porque seja ela que resolve.
 */
function versaoDeOrigemMain() {
  try {
    const raw = execFileSync(
      caminhoExecutavel("git"),
      ["-C", RAIZ, "show", `origin/main:${MANIFESTO_REF}`],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env: { ...process.env, MSYS_NO_PATHCONV: "1" },
      }
    );
    if (!raw || !raw.trim()) return null;
    const m = JSON.parse(raw);
    return typeof m.version === "string" ? m.version : null;
  } catch {
    return null;
  }
}

/** "1.2.3" -> [1,2,3], ou null se nao parseavel como semver. */
function parseSemver(v) {
  if (typeof v !== "string") return null;
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Compara duas versoes por componente numerico (major, minor, patch) — NUNCA
 * comparacao de string: `"0.9.0" > "1.3.0"` e' verdadeiro em ordem lexicografica,
 * e e' justamente um dos casos que precisa recusar (D4 do design).
 * Devolve 1 se a>b, 0 se a=b, -1 se a<b, ou null se alguma nao parseia.
 */
function compararSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

/**
 * Compara a versao local com a de `origin/main`. Sem `origin/main` resolvivel,
 * ou sem versao parseavel dos dois lados, a comparacao e' pulada — nunca vira
 * recusa nem falha de leitura (D5 do design).
 *
 * E pulada tambem quando NAO HA COMMIT A FRENTE de `origin/main`. Esse ramo
 * nasceu de um falso positivo medido em 2026-09-05, minutos depois de a
 * comparacao entrar na main: parado na `main`, recem-atualizada e em sincronia,
 * o script acusava
 *
 *   RECUSADO: versao declarada 1.6.0 nao e' maior que a de origin/main (1.6.0)
 *
 * e mandava subir a versao. Mas ali nao havia nada para lancar — o 1.6.0 ACABARA
 * de ser publicado, e empatar com a `origin/main` e' o estado correto de quem
 * esta em dia. A pergunta que o script faz e' "o trabalho que esta aqui vai
 * chegar na maquina de alguem?"; sem commit a frente, nao ha trabalho aqui, e a
 * pergunta nao se aplica.
 *
 * A bateria nao pegou porque todos os repositorios de fixture nascem de
 * `git init` sem remoto: eles caem no ramo "nao comparei" antes de chegar aqui.
 * Quem pegou foi rodar o artefato real no repositorio real depois do merge.
 */
const PREFIXO_ESTADO = "docs/rainforest/estado/";
// Registro que nada executa: os relatorios das avaliacoes de repo.
// Em 2026-10-10 o PR #490 (so a linha do claude-cockpit no livro) precisou de
// dois bumps e um conflito de versao com o #491; o Luis cortou: "nao faz
// sentido mudar versao so pq adicionou algo no livro".
// Em 2026-12-06 o livro saiu desta lista: os dados foram para a raiz de dados (design livro-fora-do-git, D1) e o que sobrou no repo é método, que chega ao cache.
const PREFIXOS_REGISTRO = [PREFIXO_ESTADO, "relatorios/"];
const ARQUIVOS_REGISTRO = [];

function eRegistro(f) {
  return ARQUIVOS_REGISTRO.includes(f) || PREFIXOS_REGISTRO.some((p) => f.startsWith(p));
}

/**
 * Verdadeiro quando TUDO o que a branch mudou desde `origin/main` e' arquivo de
 * estado de fluxo.
 *
 * Achado em 2026-09-16, fechando `guias-e-sensores`: o `marcar fechar ok` so
 * pode rodar depois do merge, porque `acao` registra o que DE FATO aconteceu. O
 * commit dele chega na main num PR proprio, e este script o recusava por "versao
 * nao e' maior" (PR #286). Obrigava um bump para um arquivo que nenhum hook nem
 * skill executa, ou um merge com a CI vermelha. A pergunta do script ("o
 * trabalho daqui chega na maquina de alguem?") nao se aplica a estado.
 *
 * Diff de tres pontos: o que a branch trouxe, nao o que a main andou. Lista
 * vazia ou diff que falha NAO isenta: cai na comparacao normal, que recusa.
 */
function soEstadoDeFluxo() {
  const saida = git(["diff", "--name-only", "origin/main...HEAD"]);
  if (!saida) return false;
  const arquivos = saida.split("\n").map((l) => l.trim()).filter(Boolean);
  return arquivos.length > 0 && arquivos.every(eRegistro);
}

function compararComOrigemMain(versaoLocal) {
  const aFrente = git(["rev-list", "--count", "origin/main..HEAD"]);
  if (aFrente !== null && Number(aFrente) === 0) {
    return {
      comparouVersao: false,
      motivoNaoComparou: "nenhum commit a frente de origin/main — nada a lancar daqui",
      versaoOrigemMain: versaoDeOrigemMain(),
      versaoMaior: null,
    };
  }
  if (soEstadoDeFluxo()) {
    return {
      comparouVersao: false,
      motivoNaoComparou: `so registro (${PREFIXOS_REGISTRO.concat(ARQUIVOS_REGISTRO).join(", ")}) mudou desde origin/main — nada que o cache execute`,
      versaoOrigemMain: versaoDeOrigemMain(),
      versaoMaior: null,
    };
  }
  const versaoRemota = versaoDeOrigemMain();
  if (versaoRemota === null) {
    return {
      comparouVersao: false,
      motivoNaoComparou: `origin/main nao resolve, ou ${MANIFESTO_REF} nao existe la`,
      versaoOrigemMain: null,
      versaoMaior: null,
    };
  }
  const cmp = compararSemver(versaoLocal, versaoRemota);
  if (cmp === null) {
    return {
      comparouVersao: false,
      motivoNaoComparou: `versao '${versaoLocal}' ou '${versaoRemota}' nao e' semver reconhecivel`,
      versaoOrigemMain: versaoRemota,
      versaoMaior: null,
    };
  }
  return {
    comparouVersao: true,
    motivoNaoComparou: null,
    versaoOrigemMain: versaoRemota,
    versaoMaior: cmp > 0,
  };
}

/**
 * O commit do ultimo bump.
 *
 * `-G`, nao `-S`. A pickaxe `-S` acha commit onde o NUMERO DE OCORRENCIAS da
 * string muda — e trocar "0.77.0" por "0.78.0" nao muda a contagem de
 * `"version"`, que continua uma. A primeira versao deste script usava `-S` e
 * respondeu 271 commits em vez de 18, apontando para um commit de agosto que nao
 * tinha nada a ver. `-G` casa o PADRAO nas linhas adicionadas ou removidas do
 * diff, que e o que se quer aqui. Achado rodando o script contra a verdade
 * conhecida (0bb922c, 18 commits) em vez de aceitar o primeiro numero.
 *
 * Se o manifesto nunca mudou de versao, devolve null.
 */
function commitDoUltimoBump() {
  const sha = git(["log", "-1", "--format=%H", "-G\"version\":", "--", MANIFESTO]);
  return sha || null;
}

/**
 * O ponto em que o bump ALCANCOU a linha de primeiro pai de `cabeca`.
 *
 * Por que nao e simplesmente o bump: ele quase nunca esta nessa linha. O bump
 * nasce numa branch de fluxo e chega na `main` por merge, entao ele e SEGUNDO
 * pai do merge. `--first-parent` o pula e inclui o commit de merge no lugar —
 * e o merge nao e acumulo desde o bump, e a entrega dele. Como todo bump chega
 * assim, a contagem vinha um a mais para todo fluxo, sempre: o teto declarado
 * de 5 recusava o sexto commit tendo a branch cinco seus.
 *
 * Devolve o proprio bump quando ele esta na linha (bump commitado direto na
 * base, ou medicao rodada de dentro da branch que o contem), e o merge que o
 * trouxe quando nao esta. Sem caminho de ancestralidade — historico reescrito,
 * bump orfao — devolve o bump, que e o comportamento antigo: erra para o lado
 * de contar demais, que recusa, em vez de para o lado de deixar passar.
 */
function ancoraDaContagem(bump, cabeca) {
  const linha = git(["rev-list", "--first-parent", cabeca]);
  if (linha && linha.split("\n").includes(bump)) {
    return bump;
  }

  const caminho = git(["rev-list", "--first-parent", "--ancestry-path", `${bump}..${cabeca}`]);
  if (!caminho) return bump;

  const commits = caminho.split("\n").filter(Boolean);
  // O ULTIMO da lista e o mais antigo: o primeiro descendente do bump que ja
  // esta na linha de primeiro pai — o merge que o trouxe.
  return commits.length ? commits[commits.length - 1] : bump;
}

function medir(base, teto) {
  // Primeiro, verifica se o RAIZ é um repositório git
  if (!git(["rev-parse", "--git-dir"])) {
    // Se raizDoCwd() devolveu null, o cwd está fora de um repo git
    if (!raizDoCwd()) {
      return { medivel: false, motivo: "esta pasta nao e repositorio git — nada a conferir" };
    }
    // Caso contrário, é um repo git sem .claude-plugin/plugin.json
    return { medivel: false, motivo: "este repositorio nao e um plugin — nada a conferir" };
  }

  // Verifica se o arquivo de manifesto existe
  const manifestoPath = path.join(RAIZ, MANIFESTO);
  if (!fs.existsSync(manifestoPath)) {
    // O repositório é um git mas não é um plugin
    return { medivel: false, motivo: "este repositorio nao e um plugin — nada a conferir" };
  }

  const versao = versaoDoManifesto();
  if (!versao) {
    // O repositorio E' um plugin (o manifesto existe) e a leitura falhou —
    // distinto dos ramos acima, em que nao ha o que conferir. Isto e' D1/D2
    // do design: "eu deveria conferir e nao consegui" vira exit 4 no main().
    return {
      medivel: false,
      motivo: `nao consegui ler a versao de ${MANIFESTO}`,
      falhaDeLeitura: true,
    };
  }

  const comparacao = compararComOrigemMain(versao);

  const bump = commitDoUltimoBump();
  if (!bump) {
    return { medivel: false, motivo: `nenhum commit de bump encontrado em ${MANIFESTO} — historico raso?` };
  }
  const cabeca = git(["rev-parse", base]);
  if (!cabeca) {
    return { medivel: false, motivo: `'${base}' nao resolve para um commit` };
  }
  // `--first-parent`: o acumulo que interessa e o desta branch, nao o da main.
  // Sem isso, mesclar `origin/main` numa branch aberta joga para dentro da
  // contagem commits que ja SAIRAM sob a versao deles. Em 13/09/2026 esta
  // medicao recusou um `fechar` com "6 commits desde o bump, o teto e 5" tendo
  // a branch so 4 seus: os outros dois vieram no merge, e um deles era o
  // proprio commit "Versao 1.12.1" -- o bump de outra release contado como
  // acumulo desde o meu. Quem mescla a main para ficar em dia era punido por
  // isso, que e o contrario do que o teto quer ensinar.
  //
  // E o `--first-parent` sozinho ainda contava um a mais, achado em 14/09/2026:
  // o bump quase nunca esta NA linha de primeiro pai da `main`. Ele nasce numa
  // branch de fluxo e chega por merge, entao `--first-parent` pula o commit do
  // bump (que e segundo pai) e inclui o MERGE no lugar dele. O merge nao e
  // acumulo desde o bump — ele e a entrega do bump. Como todo bump chega assim,
  // o teto efetivo era o declarado menos um, para todo fluxo, sempre.
  //
  // A ancora certa e o ponto em que o bump ALCANCOU esta linha: o proprio bump
  // quando ele esta nela, e o merge que o trouxe quando nao esta.
  const ancora = ancoraDaContagem(bump, cabeca);
  const bruto = git(["rev-list", "--count", "--first-parent", `${ancora}..${cabeca}`]);
  if (bruto === null) {
    return { medivel: false, motivo: `nao consegui contar ${ancora.slice(0, 7)}..${base}` };
  }
  const commits = Number(bruto);

  /* O teto NAO morde quando ja existe bump pendente (2026-09-14).
   *
   * A pergunta que este script faz esta escrita na propria mensagem de recusa:
   * "o trabalho que esta aqui vai chegar na maquina de alguem?" Ele chega pelo
   * cache, indexado pela VERSAO. Se a versao declarada JA SUPERA a de
   * `origin/main`, entao existe um bump que ainda nao foi publicado, e TODO o
   * trabalho desta branch — o que veio antes dele e o que veio depois — vai sair
   * sob esse bump. Nada esta represado, que e a unica coisa que o teto existe
   * para impedir.
   *
   * Sem isso, o teto mordia qualquer fluxo com rodada de revisao depois do bump:
   * o proprio commit do bump zera a contagem, e os commits de conserto que vem
   * do `revisar` voltam a enche-la, sem que exista um segundo release para
   * absorve-los. Medido em 2026-09-14, fechando este fluxo: 5 commits (merge da
   * main, conserto de README, rodada de revisar, portao novo, emenda do plano),
   * todos destinados a 1.14.0, recusados por "o teto e 5".
   *
   * O teto continua mordendo no caso para o qual foi feito, que e o oposto
   * deste: versao declarada IGUAL a de `origin/main` — nenhum bump pendente,
   * commit atras de commit indo para a main sem nunca virar release. E quando
   * nao da para comparar (sem remoto, semver ilegivel), ele volta a morder: erra
   * para o lado de recusar, nao para o lado de deixar passar.
   */
  const bumpPendente = comparacao.comparouVersao === true && comparacao.versaoMaior === true;

  return {
    medivel: true,
    versao,
    base,
    bump: bump.slice(0, 7),
    cabeca: cabeca.slice(0, 7),
    commits,
    teto,
    bumpPendente,
    estourou: commits >= teto && !bumpPendente,
    ...comparacao,
  };
}

/** Exit code correspondente ao resultado de medir() — usado nos dois modos. */
function codigoDeSaida(r) {
  if (!r.medivel) return r.falhaDeLeitura ? 4 : 0;
  if (r.comparouVersao && r.versaoMaior === false) return 2;
  if (r.estourou) return 2;
  return 0;
}

function main() {
  const teto = Number(valorDe("teto") || TETO_PADRAO);
  const base = valorDe("base") || "HEAD";
  const comoJson = process.argv.includes("--json");
  const opts = {
    semFetch: process.argv.includes("--sem-fetch"),
  };
  if (!opts.semFetch) buscarOrigem(RAIZ);
  const r = medir(base, teto);

  if (comoJson) {
    console.log(JSON.stringify(r, null, 2));
    process.exit(codigoDeSaida(r));
  }

  if (!r.medivel) {
    console.log(`versao: nao deu para medir — ${r.motivo}`);
    process.exit(r.falhaDeLeitura ? 4 : 0);
  }

  if (r.comparouVersao && r.versaoMaior === false) {
    console.log(
      `RECUSADO: versao declarada ${r.versao} nao e' maior que a de origin/main ` +
        `(${r.versaoOrigemMain}).\n` +
        `  declarada: ${r.versao}   origin/main: ${r.versaoOrigemMain}\n\n` +
        `Sem numero maior nao existe versao nova para o 'claude plugin update'\n` +
        `buscar. Suba a versao no ${MANIFESTO} (e o badge do README, que repete\n` +
        `o numero), num commit proprio — PATCH se o lote so consertou, MINOR se\n` +
        `entrou coisa nova ou mudou contrato.`
    );
    process.exit(2);
  }

  const notaComparacao = r.comparouVersao
    ? ` (origin/main: ${r.versaoOrigemMain})`
    : ` (nao comparei com origin/main: ${r.motivoNaoComparou})`;

  if (!r.estourou) {
    // Quando o teto SERIA estourado e nao e' so porque ha bump pendente, diz
    // isso em voz alta: silencio aqui faria parecer que a contagem coube.
    const nota = (r.bumpPendente && r.commits >= r.teto)
      ? ` — teto ${r.teto} nao se aplica: ${r.versao} ja supera a origin/main, entao estes commits saem sob esse bump`
      : ` (teto ${r.teto})`;
    console.log(
      `ok    versao ${r.versao}: ${r.commits} commit(s) desde o bump ${r.bump}${nota}${notaComparacao}`
    );
    process.exit(0);
  }

  console.log(
    `RECUSADO: ${r.commits} commit(s) em '${r.base}' desde o ultimo bump de versao ` +
      `(${r.bump}), e o teto e ${r.teto}.\n` +
      `  versao declarada: ${r.versao}   base: ${r.cabeca}\n\n` +
      `O que EXECUTA nao e este clone: e o cache\n` +
      `  ~/.claude/plugins/cache/<marketplace>/<plugin>/${r.versao}/\n` +
      `indexado pela VERSAO. Sem bump nao existe versao nova para o\n` +
      `'claude plugin update' buscar, entao o trabalho fica na main e nao chega\n` +
      `na maquina de ninguem — inclusive na sua.\n\n` +
      `Suba a versao no ${MANIFESTO} (e o badge do README, que repete o numero),\n` +
      `num commit proprio. PATCH se o lote so consertou, MINOR se entrou coisa\n` +
      `nova ou mudou contrato — a tabela esta no CONTRIBUTING.md. Depois:
` +
      `  claude plugin marketplace update <marketplace>\n` +
      `Abra uma janela NOVA — o efeito nao alcanca as abertas.\n\n` +
      `Se o acumulo for proposital, o teto e ajustavel: --teto N.`
  );
  process.exit(2);
}

if (require.main === module) main();
module.exports = { medir, versaoDoManifesto, commitDoUltimoBump, TETO_PADRAO };
