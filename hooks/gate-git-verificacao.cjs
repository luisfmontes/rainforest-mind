#!/usr/bin/env node
// @categoria: guia
/**
 * PreToolUse — barra pulo de verificacao no git.
 * Protege contra: --no-verify / -n / --no-gpg-sign em git commit/push
 * Não protege contra: git commit/push normal (com verificação)
 *
 * O executor de um fluxo do rainforest-mind e quem mais tem motivo para pular
 * hook de commit quando ele reprova: e o proprio executor que escreveu o codigo
 * que o hook esta reprovando, e `--no-verify` remove a fricção na hora exata em
 * que ela importa. Texto de skill dizendo "nao use --no-verify" nao alcanca esse
 * modo de falha — exit code alcanca (mesmo raciocinio do `gate-staging-total`,
 * tarefa 2 do plano `docs/rainforest/planos/2026-09-04-nao-mente.md`, D8-D11).
 *
 * O QUE ESTE GATE E, E O QUE NAO E — declarado aqui depois de tres rodadas de
 * ataque, porque ficar implicito ja causou confianca em cobertura que o gate
 * nao tem:
 *
 * Isto e um QUEBRA-MOLAS contra o atalho, nao uma FRONTEIRA contra evasao
 * deliberada. Ele existe porque quem executa um fluxo chega em `--no-verify`
 * por CONVENIENCIA no momento em que o hook de commit reprova — nao porque
 * alguem vai ofuscar o comando de proposito para escapar de uma trava que
 * nem sabe que existe. O gate reduz o atalho automatico; ele nao foi
 * desenhado, e nao seria vencedor, contra quem monta o comando de proposito
 * para passar por baixo dele.
 *
 * Prova disso: um PARSER DE SHELL ESCRITO A MAO NUNCA GANHA a corrida contra
 * ofuscacao. Isto e fato medido neste arquivo, nao suposicao — tres rodadas
 * de ataque, forma nova a cada uma:
 *   - rodada 1, 2026-09-04 (security review de fundo, commit 7d0fb268): flag
 *     citada de tres formas (aspas simples, duplas, coladas: `--no-"verify"`),
 *     abreviacao de long option que o git aceita (`--no-veri`), separador `&`
 *     solto, prefixo nao reconhecido antes do `git` (`then`), substituicao de
 *     comando `$(...)`, linha continuada com `\` + quebra de linha;
 *   - rodada 2, 2026-09-04 (commit fb713c3): `bash -c "..."`, `sh -c '...'`,
 *     subshell `(...)`, flag combinada (`bash -lc`) e aninhamento simples;
 *   - rodada 3, 2026-09-04: nome de shell com caminho na frente (`/bin/bash`,
 *     `/bin/bash.exe`), `eval`, escape por barra invertida (`--no\-verify`)
 *     e aspa dupla escapada dentro de shell aninhado;
 *   - rodada 4, 2026-09-04 (revisor independente): variacao de CAIXA no nome
 *     do executavel (`GIT`, `Git`, `gIt`, `BASH`, `Bash`) — em sistema de
 *     arquivos case-insensitive (NTFS/Windows, o padrao do Git Bash) o SO
 *     resolve `GIT` para o mesmo binario de `git`, e so a tecla Shift
 *     bastava para contornar o gate.
 * Quatro rodadas de EVASAO (deixar `--no-verify` passar sem ser pego), forma
 * nova a cada uma. Nao ha razao para crer que uma quinta rodada de evasao
 * nao acharia uma sexta forma — e e por isso que este bloco declara o limite
 * em vez de prometer cobertura completa.
 *
 * RODADA 5, 2026-09-04 (revisor independente): FALSO POSITIVO, categoria
 * oposta das quatro acima — em vez de deixar passar, o gate BARRAVA trabalho
 * legitimo. `segmentos()` fatiava o comando bruto por quebra de linha antes
 * de saber que uma faixa dele era CORPO DE HEREDOC (dado — mensagem de
 * commit, conteudo de arquivo — nunca comando), e mandava cada linha do
 * corpo para `analisaComando` como se fosse codigo. Um heredoc que so
 * MENCIONA `--no-verify` em prosa (`cat > docs.md <<EOF` / texto citando a
 * flag / `EOF`) barrava um comando que nao invoca `git` nenhuma vez —
 * inclusive o proprio padrao de commit que a sessao usa (`git commit -m
 * "$(cat <<'EOF' ... EOF )"`). Falso positivo e mais grave que buraco: ele
 * trava trabalho legitimo, e a unica saida de quem esbarra nele e desligar o
 * gate inteiro, o que anula a protecao real pelo resto da sessao. Conserto:
 * `removeCorposDeHeredoc()`, chamada ANTES de segmentar — ver comentario da
 * funcao para a forma exata do reconhecimento.
 *
 * RODADA 6, 2026-09-04 (revisor, 3a rodada): FALSO NEGATIVO — o conserto da
 * rodada 5 foi longe demais. `removeCorposDeHeredoc()` passou a descartar o
 * corpo de TODO heredoc, citado ou nao, como se fosse sempre dado literal.
 * Mas em bash so o delimitador CITADO (`<<'EOF'`, `<<"EOF"`, `<<\EOF`) torna
 * o corpo literal de verdade; com delimitador SEM aspas (`<<EOF`) o shell
 * EXPANDE `$(...)` e crase ao montar o heredoc, mesmo que ninguem leia o
 * conteudo depois (`cat > out.txt <<EOF` / `$(git commit --no-verify -m x)`
 * / `EOF` roda o commit de verdade antes mesmo do `cat` escrever nada).
 * Conserto: `removeCorposDeHeredoc()` agora registra se o delimitador de
 * cada marcador estava citado. Citado -> corpo inteiro descartado, como
 * antes (isto e o conserto da rodada 5 e NAO pode regredir). Sem aspas ->
 * o texto ao redor e descartado, mas o CONTEUDO de `$(...)` e de crases
 * dentro do corpo e extraido e devolvido como comando adicional a analisar
 * — mesmo mecanismo de `extraiSubstituicoes()`, so que aplicado ao corpo do
 * heredoc em vez de ao comando bruto.
 *
 * O QUE SABIDAMENTE ESCAPA E NAO SERA PERSEGUIDO (a lista e o valor deste
 * bloco — ser honesto sobre o buraco, nao ser curto):
 *   - indirecao por variavel (`F=--no-verify; git commit $F`) — nao-objetivo
 *     declarado no plano `2026-09-04-nao-mente.md`. O valor de `$F` so existe
 *     depois da expansao do shell, que acontece DEPOIS deste gate ler
 *     `tool_input.command`. Nao ha como cobrir isso lendo o texto do
 *     comando: o gate cobre o que esta ESCRITO nele, nada alem disso;
 *   - qualquer forma de ofuscacao que dependa do SHELL DE VERDADE interpretar
 *     o comando de um jeito que este parser escrito a mao (que nao e um
 *     shell) nao replica com exatidao — alias, funcao de shell, `IFS` alterado,
 *     encoding, e formas ainda nao medidas. Este gate cobre escape ANSI-C
 *     (`$'...'` com \xHH, \nnn, \uHHHH, \UHHHHHHHH e os simples) a partir
 *     da rodada 7; cobre os padroes das tres rodadas anteriores; nao cobre
 *     todo padrao hipotetico;
 *   - deteccao de heredoc (`removeCorposDeHeredoc`) e feita por regex linha a
 *     linha, nao por um parser de shell de verdade: `<<` dentro de uma
 *     string entre aspas so por coincidencia (`echo "ele disse <<EOF>>"`)
 *     pode ser lido como inicio de heredoc por engano; e deslocamento
 *     aritmetico por uma VARIAVEL de um caractere so cujo nome comeca com
 *     letra (`$((v<<n))`) colide com a forma de um delimitador de heredoc —
 *     deslocamento por numero (`$((1<<2))`) NAO colide, porque o delimitador
 *     sem aspas so casa comecando com letra ou `_`. Nenhum dos dois casos
 *     aparece nas formas medidas ate aqui;
 *   - delimitador com escape de barra invertida NO MEIO da palavra (`<<EO\F`)
 *     e citado em bash de verdade (basta UM caractere escapado), mas so
 *     `<<\DELIM` (barra invertida ANTES da palavra inteira) e reconhecido
 *     aqui como citado — `<<EO\F` cai no ramo sem aspas e o casamento do
 *     delimitador de fechamento fica capenga (a variavel `delim` guarda so
 *     `EO`, sem o `F` apos a barra). Nao medido em ataque nenhum ate aqui;
 *   - script que chega ao shell por outro caminho que nao o `<<<` do proprio
 *     comando (`bash <<EOF`, `cmd | bash`, `{ bash; } <<< '...'`,
 *     `source /dev/stdin <<< '...'`): o texto e lido como dado (#887).
 *
 * ONDE MORA O ENFORCEMENT DE VERDADE, para quem precisar de garantia e nao so
 * de fricção: `pre-receive` no servidor git, ou uma checagem de CI que roda a
 * mesma verificacao e reprova o PR. Nenhum dos dois e alcancado por
 * `--no-verify` por construcao — a flag so desliga hook LOCAL. Este arquivo
 * aqui e o quebra-molas na hora do commit; a garantia final mora nos dois
 * acima, e dizer isso aqui evita que alguem confie demais neste gate.
 *
 * REGRA, tres comandos:
 *   git commit --no-verify | -n | --no-gpg-sign   -> barrado
 *   git push   --no-verify                         -> barrado
 *   qualquer outra chamada de git, inclusive
 *   `git push -n` (que em push e --dry-run, nao --no-verify)  -> passa
 *
 * `-n` so conta para `commit` (onde e sinonimo de `--no-verify`). Em `push`,
 * `-n` e `--dry-run` — bloquear ali barraria uma operacao legitima e nao tem
 * nada a ver com pular verificacao. Isto e invariante do plano (D10).
 *
 * PARSING. `--no-verify` dentro de uma MENSAGEM de commit nao pode disparar o
 * gate (`git commit -m "removi o --no-verify do script"`): o conteudo citado
 * e PRESERVADO como parte do token (nao apagado — apagar e o que deixava a
 * flag citada passar sem barrar, ver historico da tarefa 2 do plano acima),
 * so que o token inteiro (`removi o --no-verify do script`) nunca e igual a
 * `--no-verify`. Aspas adjacentes a texto sem aspas viram UM token so, do
 * jeito que o shell faz (`--no-"verify"` -> `--no-verify`). Fora de aspas
 * simples, barra invertida de escape some e o char seguinte vira literal
 * (`--no\-verify` -> `--no-verify`); dentro de aspas duplas so `\"`, `\\`,
 * `\$` e `` \` `` sao escapes de verdade, e o fechamento da aspa ignora um
 * `\"` escapado (senao um `bash -c "...\"..."` aninhado fecha a aspa cedo
 * demais e quebra a extracao do comando interno).
 * `git -c commit.gpgsign=false commit -m x` tem que continuar identificando
 * `commit` como subcomando (nao a chave `commit.gpgsign=false`) — a mesma
 * varredura de flags-com-valor do `gate-staging-total` resolve isso.
 *
 * Prefixo de opcao longa (o git aceita: `--no-veri` resolve para `--no-verify`
 * se for prefixo unico) conta como a flag inteira — comparado por prefixo
 * contra `--no-verify` e `--no-gpg-sign`, nao por igualdade.
 *
 * Encadeamento (`;`, `|`, `||`, `&&`, `&`, quebra de linha, `(`, `)`) segmenta
 * o comando, e cada segmento e varrido procurando o token `git` em QUALQUER
 * posicao (nao so no inicio) — lista de prefixos aceitos antes do `git`
 * sempre esquece um caso (`then`, `do`, `else`, `{`...). Substituicao de
 * comando `$(...)` e crase tem o delimitador removido e o conteudo interno
 * vira mais um segmento. Linha continuada com `\` + quebra de linha e
 * costurada de volta antes de segmentar, senao a flag fica orfa de comando
 * no segmento seguinte. Parenteses de subshell (`(git commit --no-verify)`)
 * viram separador tambem — tratados DEPOIS da extracao de `$(...)`, entao
 * essa substituicao (que ja funciona) continua intacta.
 *
 * CORPO DE HEREDOC (`<<EOF` ... `EOF`, achado do revisor na rodada 5, ver
 * bloco acima) e removido do comando bruto ANTES de qualquer coisa disto —
 * `removeCorposDeHeredoc()`, chamada no inicio de `segmentosDoComando()`.
 * A LINHA que contem o marcador `<<DELIM` continua no comando depois da
 * limpeza (so o corpo some) — e assim que `git commit -m "$(cat <<'EOF'`
 * continua sendo varrido por `git commit` nessa mesma linha.
 *
 * O tratamento do CORPO depende de o delimitador estar CITADO ou nao
 * (achado do revisor na rodada 6, ver bloco acima — contrapartida exata da
 * rodada 5): com delimitador citado (`<<'EOF'`, `<<"EOF"`, `<<\EOF`) o corpo
 * e DADO de verdade — o bash nao expande nada ali —, e o corpo inteiro e
 * descartado, exatamente como a rodada 5 deixou. Sem aspas (`<<EOF`) o bash
 * EXPANDE `$(...)` e crase ao montar o heredoc antes de qualquer leitura do
 * conteudo — entao o texto ao redor e descartado (continua sem virar
 * separador de segmento, mesmo mecanismo do paragrafo acima), mas o
 * CONTEUDO de cada `$(...)` e de cada crase dentro do corpo e extraido e
 * devolvido por `removeCorposDeHeredoc()` como comando adicional a analisar
 * (mesma extracao de `extraiSubstituicoes()`, aplicada ao corpo em vez de
 * ao comando bruto) — e assim que `$(git commit --no-verify -m x)` dentro
 * de um `<<EOF` sem aspas continua sendo achado, enquanto prosa solta no
 * mesmo corpo (`git commit --no-verify` sem `$(...)` nem crase ao redor)
 * continua sendo ignorada.
 *
 * SHELL AGRUPADO (`bash -c "<cmd>"`, `sh -c '<cmd>'`, com ou sem flags
 * combinadas antes do -c: `bash -lc`, `sh -ec`, `bash -o pipefail -c`).
 * Para `git commit -m`, o conteudo citado e TEXTO (mensagem) e nunca vira
 * comando — e assim que a tarefa anterior fechou o falso positivo de
 * `git commit -m "removi o --no-verify do script"`. Mas para `bash -c`/
 * `sh -c`/`zsh -c`/`dash -c`/`ash -c` (e `busybox sh -c`) — com ou sem
 * caminho e `.exe` na frente do nome (`/bin/bash`, `bash.exe`, achado
 * atacando a terceira rodada) —, o argumento seguinte ao `-c` e uma LINHA DE
 * COMANDO, nao mensagem, e e analisado RECURSIVAMENTE, como se fosse um
 * segmento novo (segmentar, tokenizar, analisaGit, motivoDe de novo). `eval
 * "<comando>"` (achado atacando a terceira rodada tambem) entra na mesma
 * recursao: o argumento de `eval` e uma linha de comando igual a de
 * `bash -c`, so que sem exigir `-c` na frente. A distincao entre linha de
 * comando e mensagem e o proprio token anterior: `-m`/`--message` de `git
 * commit` nunca dispara recursao, so `-c` (ou flag combinada com `c`)
 * precedido do NOME de um shell, ou o token `eval`, disparam. Profundidade
 * tem teto (3): shell dentro de shell dentro de shell alem do teto BARRA em
 * vez de liberar — este gate e fail-closed, e nao ha como provar ausencia de
 * `--no-verify` num aninhamento arbitrario.
 *
 * ESCOPO: vale para todo ator, sem distincao de agente ou janela principal — a
 * trava e sobre o COMANDO, nao sobre quem digita.
 *
 * Saidas de emergencia, as mesmas dos outros gates deste plugin:
 *   - env RAINFOREST_GATE_OFF=1        -> desliga na sessao inteira;
 *   - `.rainforest/config.json` do projeto, chave `gate-git-verificacao`
 *     (registrada em CHAVES de hooks/lib/config.cjs, lida por `ligado()`;
 *     padrao LIGADO — quem quiser desligar declara `false` na chave).
 */

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { caminhoExecutavel } = require(path.join(__dirname, "lib", "resolver-executavel.cjs"));
const { posicaoDeComando } = require("./lib/tokens-comando.cjs");

// Flags globais do git que consomem o token seguinte (`git -C <dir> commit`).
const FLAG_COM_VALOR = new Set([
  "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix",
]);

function git(dir, args) {
  try {
    const s = execFileSync(caminhoExecutavel("git"), ["-C", dir, ...args], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    });
    return s.trim();
  } catch {
    return null;
  }
}

/**
 * Máquina de estado unificada para percorrer aspas no shell bash.
 * Usada por `segmentos()` e `tokens()` para garantir consistência na leitura
 * de gramática de aspas, evitando replicação de código.
 *
 * Percorre `texto` e para cada posição marca se está fora de aspas ou dentro
 * de qual tipo: `'...'`, `"..."`, ou `$'...'` (ANSI-C). Devolve array onde:
 *   - 0 = fora de aspas
 *   - 1 = dentro de aspas simples '...'
 *   - 2 = dentro de aspas duplas "..."
 *   - 3 = dentro de aspas ANSI-C $'...'
 *
 * NOTA: caracteres de fechamento de aspa (`'`, `"`) são marcados com estado 0
 * (fora), representando a transição DEPOIS do fechamento.
 */
function analisaAspas(texto) {
  const mapa = [];
  let emAspaSimples = false;
  let emAspaDupla = false;
  let emAspaANSIC = false;

  for (let i = 0; i < texto.length; i++) {
    const char = texto[i];
    const proximo = texto[i + 1];
    const anterior = i > 0 ? texto[i - 1] : "";

    // Dentro de aspas ANSI-C ($'...'): barra invertida escapa o próximo caractere
    if (emAspaANSIC) {
      if (char === "'") {
        emAspaANSIC = false;
        mapa.push(0); // Fechamento: marca como fora de aspas
      } else {
        mapa.push(3);
        if (char === "\\") {
          if (proximo !== undefined) {
            i += 1;
            mapa.push(3);
          }
        }
      }
      continue;
    }

    // Dentro de aspas simples: nada é especial, nem barra, nem aspas duplas
    if (emAspaSimples) {
      if (char === "'") {
        emAspaSimples = false;
        mapa.push(0); // Fechamento: marca como fora de aspas
      } else {
        mapa.push(1);
      }
      continue;
    }

    // Dentro de aspas duplas: barra invertida pode escapar alguns chars
    if (emAspaDupla) {
      if (char === '"') {
        emAspaDupla = false;
        mapa.push(0); // Fechamento: marca como fora de aspas
      } else {
        mapa.push(2);
        if (char === "\\") {
          if (proximo !== undefined) {
            i += 1;
            mapa.push(2);
          }
        }
      }
      continue;
    }

    // Fora de aspas
    mapa.push(0);
    if (char === "'" && anterior === "$") {
      emAspaANSIC = true;
    } else if (char === "'") {
      emAspaSimples = true;
    } else if (char === '"') {
      emAspaDupla = true;
    } else if (char === "\\") {
      if (proximo !== undefined) {
        i += 1;
        mapa.push(0);
      }
    }
  }

  return mapa;
}

/**
 * Segmenta um trecho de comando em invocacoes independentes. `(` e `)`
 * entram como separador (subshell `(git commit --no-verify)`) — chamado
 * DEPOIS de extraiSubstituicoes(), que ja removeu `$(...)` e crase com
 * delimitador e tudo, entao esta chamada aqui so encontra parenteses de
 * subshell "nu", nunca os de substituicao de comando.
 *
 * CIENTE DE ASPAS: separador (`;`, `|`, `&`, `(`, `)`, `\n`, `||`, `&&`)
 * dentro de `'...'`, `"..."` ou `$'...'` nao separa nada.
 * Se ao final da string ainda estiver dentro de uma aspa aberta (falha de
 * sintaxe no bash de verdade), VOLTA para o split ingenuo (fail-closed).
 * Se o comando contiver flags perigosas e tiver sintaxe invalida (aspa aberta),
 * retorna um segmento que forcara bloqueio.
 */
function segmentos(cmd) {
  const resultado = [];
  let segmento = "";
  const mapa = analisaAspas(cmd);
  let dentroDeAspa = false; // rastreia se ainda está dentro de aspa no final

  for (let i = 0; i < cmd.length; i++) {
    const char = cmd[i];
    const proximo = cmd[i + 1];
    const estado = mapa[i]; // 0=fora, 1=simples, 2=dupla, 3=ANSI-C

    dentroDeAspa = (estado !== 0);

    // Barra invertida fora de aspas escapa o próximo caractere
    if (char === "\\" && estado === 0) {
      segmento += char;
      if (proximo !== undefined) {
        segmento += proximo;
        i += 1;
      }
      continue;
    }

    // Verificar separadores apenas fora de aspas
    if (estado === 0) {
      if (char === "|" && proximo === "|") {
        if (segmento) resultado.push(segmento);
        segmento = "";
        i += 1;
      } else if (char === "&" && proximo === "&") {
        if (segmento) resultado.push(segmento);
        segmento = "";
        i += 1;
      } else if (/[;|\n&()]/.test(char)) {
        if (segmento) resultado.push(segmento);
        segmento = "";
      } else {
        segmento += char;
      }
    } else {
      // Dentro de qualquer tipo de aspa, sempre acumula
      segmento += char;
    }
  }

  // Se terminou dentro de uma aspa, a sintaxe é ambígua — falha para o lado
  // fechado (fail-closed: bloqueia mais, não menos). Se o comando contém
  // flags perigosas, retorna um marcador especial de ambiguidade; senão, usa
  // split ingênuo. Comando com aspa não fechada é erro de sintaxe no bash
  // de qualquer forma, e o gate não deve premiá-lo com passagem livre.
  if (dentroDeAspa) {
    const temFlagPerigosa = /--no-verify|--no-gpg-sign|-n(\s|$)/.test(cmd);
    if (temFlagPerigosa) {
      // Marca como ambíguo em vez de fabricar um segmento falso
      return [{ __ambigua: true }];
    }
    return cmd.split(/\|\||&&|[;|\n&()]/);
  }

  if (segmento) resultado.push(segmento);
  return resultado;
}

/**
 * Casa o INICIO de um heredoc (`<<` ou `<<-`, seguido de espacos opcionais e
 * do delimitador em aspas simples, em aspas duplas, com barra invertida na
 * frente da palavra inteira, ou sem aspas nenhuma). NUNCA casa dentro de
 * `<<<` (herestring, ja e nao-objetivo declarado no plano — lookbehind/
 * lookahead barram os dois lados) nem confunde com o operador de
 * deslocamento aritmetico (`$((1<<2))`): o delimitador sem aspas so casa se
 * comecar com letra ou `_`, entao `<<2` (deslocamento por numero) nunca vira
 * heredoc. `<<x` onde `x` e um nome de variavel de um caractere so ainda
 * poderia colidir (ex.: `$((v<<n))`) — caso raro, listado como o que
 * sabidamente escapa no cabecalho do arquivo.
 *
 * Grupos: 1=dash de `<<-`; 2=conteudo entre aspas simples (citado); 3=entre
 * aspas duplas (citado); 4=apos barra invertida da palavra inteira, tipo
 * `<<\EOF` (citado — bash trata delimitador com QUALQUER parte escapada como
 * citado; aqui so a forma "barra antes da palavra inteira" e reconhecida,
 * ver limitacao no cabecalho do arquivo); 5=sem aspas nenhuma (NAO citado —
 * o corpo sofre expansao de `$(...)` e crase, ver `removeCorposDeHeredoc`).
 */
const INICIO_HEREDOC = /(?<!<)<<(-?)(?!<)[ \t]*(?:'([^']*)'|"([^"]*)"|\\([A-Za-z_][A-Za-z0-9_]*)|([A-Za-z_][A-Za-z0-9_]*))/g;

/**
 * Remove o CORPO de heredocs do comando bruto, ANTES de segmentar. Sem isto,
 * `segmentos()` fatia o corpo por quebra de linha e manda cada linha para
 * `analisaComando` como se fosse codigo — era assim que `cat > docs.md
 * <<EOF` seguido de uma linha citando `--no-verify` em prosa barrava um
 * comando que nao invoca `git` nenhuma vez (achado do revisor, rodada 5,
 * 2026-09-04).
 *
 * A LINHA que contem `<<DELIM` continua no comando depois da limpeza — ela
 * pode ter comando de verdade colado (`git commit -m "$(cat <<'EOF'`, onde
 * `git commit` esta nessa mesma linha). So o CORPO (da linha seguinte ate a
 * linha do delimitador, corpo e linha do delimitador ambos removidos) some
 * da saida principal.
 *
 * O que acontece com o CORPO depende de o delimitador estar CITADO
 * (`'EOF'`, `"EOF"`, `\EOF`) ou nao (`EOF` puro) — achado do revisor,
 * rodada 6, 2026-09-04, contrapartida exata da rodada 5: delimitador citado
 * faz o bash tratar o corpo como literal de verdade (DADO, nunca comando) —
 * o corpo e so descartado, como a rodada 5 deixou. Delimitador SEM aspas
 * sofre expansao de `$(...)` e crase ao ser montado — entao o corpo NAO e
 * so dado: o texto ao redor e descartado, mas o conteudo de cada `$(...)`
 * e de cada crase dentro do corpo e extraido (mesma extracao de
 * `extraiSubstituicoes()`) e devolvido em `extras`, para ser analisado como
 * mais um comando.
 *
 * O corpo vai ate uma linha que contenha SO o delimitador — com `<<-`, tabs
 * no comeco da linha de fechamento sao ignorados na comparacao, do jeito que
 * o bash aceita. Um comando pode ter mais de um heredoc (em linhas
 * diferentes, ou mais de um marcador na mesma linha, ex.: `cmd <<A <<B`) —
 * os corpos sao consumidos na ordem em que os marcadores aparecem.
 *
 * Devolve `{ cmd, extras }`: `cmd` e o comando bruto com todo corpo de
 * heredoc removido (igual ao retorno de antes da rodada 6); `extras` e a
 * lista de comandos extraidos de `$(...)`/crase dentro de corpo NAO citado.
 */
function removeCorposDeHeredoc(cmd, leitura) {
  const linhas = cmd.split("\n");
  const saida = [];
  const extras = [];
  // A aspa aberta numa linha continua na seguinte: o estado da leitura passa de uma para a outra.
  const temComentario = leitura !== LEITURA_CRUA && cmd.includes("#") && cmd.includes("<<");
  const estado = estadoDeLeitura(leitura);

  let i = 0;
  while (i < linhas.length) {
    const linha = linhas[i];
    saida.push(linha);
    i += 1;

    INICIO_HEREDOC.lastIndex = 0;
    let m;
    const marcadores = [];
    // Na duvida e comentario, e a linha seguinte e lida como comando: vale tambem a linha lida sozinha,
    // e o `#` depois de um `$(` ou de uma crase, que em `"$(git log # <<EOF` esta entre aspas.
    const comentarios = !temComentario ? [] : [
      inicioDoComentario(linha, estado),
      inicioDoComentario(linha, estadoDeLeitura(leitura)),
      comentarioDepoisDeSubstituicao(linha),
    ].filter((posicao) => posicao !== -1);
    const comentario = Math.min(...comentarios); // Infinity quando nao ha nenhum
    while ((m = INICIO_HEREDOC.exec(linha)) !== null) {
      // `git log # <<EOF`: marcador em comentario nao abre heredoc, e a linha seguinte e comando.
      if (m.index > comentario) break;
      const delim = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5];
      const citado = m[2] !== undefined || m[3] !== undefined || m[4] !== undefined;
      if (delim) marcadores.push({ delim, dash: m[1] === "-", citado });
    }

    for (const { delim, dash, citado } of marcadores) {
      const corpo = [];
      while (i < linhas.length) {
        const linhaCorpo = linhas[i];
        i += 1;
        const testado = dash ? linhaCorpo.replace(/^\t+/, "") : linhaCorpo;
        if (testado === delim) break; // linha do delimitador tambem some
        corpo.push(linhaCorpo);
      }
      if (!citado && corpo.length) {
        const [, ...subs] = extraiSubstituicoes(corpo.join("\n"), leitura);
        extras.push(...subs);
      }
    }
  }
  return { cmd: saida.join("\n"), extras };
}

// Leituras do comando. A crua e a mais antiga: `#` nao e nada, e toda contrabarra no fim da linha a
// continua. As outras duas entendem comentario e discordam do `#` colado num `)`, que abre comentario
// em `(x)#c` e e texto em `$(x)#c`.
const LEITURA_CRUA = "crua";
const LEITURA_PARENTESE_SEPARA = "separa";
const LEITURA_PARENTESE_COLA = "cola";
const CRLF_CONTINUA = process.platform === "win32";

/**
 * Percorre `cmd` como o bash le aspas, contrabarra e comentario, e chama `emite(texto)` com o que
 * sobra sem comentario e sem a quebra de linha continuada. `#` so abre comentario fora de aspas e
 * no comeco da palavra, e nunca dentro de `${...}`. Se `noComentario` vier, recebe a posicao de cada
 * `#` que abre comentario. `estado` guarda a leitura para continuar no texto seguinte.
 */
function percorreSemComentario(cmd, emite, estado, noComentario) {
  let { aspa, inicioDePalavra, cifrao, chaves } = estado;
  for (let i = 0; i < cmd.length; i += 1) {
    const c = cmd[i];
    if (aspa === "'") {
      if (c === "'") aspa = null;
      emite(c);
      continue;
    }
    if (c === "\\") {
      // CRLF so continua a linha no Git Bash; no Linux a contrabarra escapa o CR e a linha acaba.
      const quebra = cmd[i + 1] === "\n" ? 1 : CRLF_CONTINUA && cmd[i + 1] === "\r" && cmd[i + 2] === "\n" ? 2 : 0;
      if (quebra > 0 && aspa !== "ansi") { i += quebra; continue; }
      emite(cmd.slice(i, i + 2));
      i += 1;
      inicioDePalavra = false;
      cifrao = false;
      continue;
    }
    if (aspa !== null) {
      if (c === (aspa === "ansi" ? "'" : '"')) aspa = null;
      emite(c);
      continue;
    }
    if (c === "#" && inicioDePalavra && chaves === 0) {
      if (noComentario) noComentario(i);
      const fim = cmd.indexOf("\n", i);
      if (fim === -1) break;
      i = fim - 1;
      continue;
    }
    if (c === "{" && cifrao) chaves += 1;
    else if (c === "}" && chaves > 0) chaves -= 1;
    if (c === "'") aspa = cifrao ? "ansi" : "'";
    else if (c === '"') aspa = '"';
    emite(c);
    // So os separadores do bash: o espaco sem quebra (U+00A0) faz parte da palavra.
    inicioDePalavra = /[ \t\n;|&(<>]/.test(c) || (c === ")" && estado.leitura === LEITURA_PARENTESE_SEPARA);
    cifrao = c === "$" && !cifrao; // `$$` ja e uma variavel: a chave depois dele e texto
  }
  Object.assign(estado, { aspa, inicioDePalavra, cifrao, chaves });
}

/**
 * Estado inicial de `percorreSemComentario`: `aspa` (null, "'", '"' ou "ansi"), `cifrao` (o caractere
 * anterior foi um `$` sem escape) e `chaves` (quantos `${` abertos).
 */
function estadoDeLeitura(leitura) {
  return { aspa: null, inicioDePalavra: true, cifrao: false, chaves: 0, leitura };
}

/** Posicao do primeiro `#` em comeco de palavra depois de um `$(` ou de uma crase, ou -1. */
function comentarioDepoisDeSubstituicao(linha) {
  const inicio = linha.search(/\$\(|`/);
  if (inicio === -1) return -1;
  const achado = linha.slice(inicio).search(/[ \t;|&()<>`]#/);
  return achado === -1 ? -1 : inicio + achado + 1;
}

/** Posicao do `#` que abre comentario na linha, ou -1. */
function inicioDoComentario(linha, estado) {
  let posicao = -1;
  percorreSemComentario(linha + "\n", () => {}, estado, (i) => { posicao = i; });
  return posicao;
}

/**
 * Tira os comentarios e costura de volta a linha continuada (`\` + quebra de linha), como o bash:
 * sem costurar, a flag fica orfa de comando no segmento seguinte (`git commit \` + quebra +
 * ` --no-verify -m x`). A contrabarra escapada (`\\`) e a que esta num comentario nao continuam
 * nada (#880): a linha de baixo e outro comando. A aspa de um comentario tambem nao abre nada.
 */
function costuraContinuacao(cmd, leitura) {
  const partes = [];
  percorreSemComentario(cmd, (texto) => partes.push(texto), estadoDeLeitura(leitura));
  return partes.join("").split(LUGAR_DA_SUBSTITUICAO).join(" ");
}

// Fica no lugar do `$(...)` ate os comentarios sairem: com um espaco ali, o `#1` de `$(date)#1`
// passaria por comentario e levaria junto a flag que vem depois.
const LUGAR_DA_SUBSTITUICAO = String.fromCharCode(1);

/**
 * Extrai o conteudo de `$(...)` (ate 10 niveis; o que tem parentese solto no miolo, como
 * `$(case x in x) ...)`, fica de fora) e de `` `...` ``, removendo o delimitador do texto original.
 * Devolve [textoSemSubstituicao, ...conteudoDeCadaSubstituicao] — cada
 * elemento e depois segmentado e analisado como os demais.
 */
function extraiSubstituicoes(cmd, leitura) {
  const crua = leitura === LEITURA_CRUA;
  const extras = [];
  const guarda = (_, dentro) => { extras.push(dentro); return crua ? " " : LUGAR_DA_SUBSTITUICAO; };
  let semSub = cmd;
  // De dentro para fora: `$(echo $(date))` pede duas voltas. O teto segura o texto montado para custar.
  for (let volta = 0; volta < (crua ? 1 : 10); volta += 1) {
    const antes = semSub;
    if (!crua) semSub = semSub.replace(/\$\(\(([^()]*)\)\)/g, guarda);
    semSub = semSub.replace(/\$\(([^()]*)\)/g, guarda);
    if (semSub === antes) break;
  }
  semSub = semSub.replace(/`([^`]*)`/g, guarda);
  if (crua) return [semSub, ...extras];
  // Crase dentro de `$(...)` ou de `$((...))` tambem roda.
  const deCrase = [];
  for (const extra of extras) for (const m of extra.matchAll(/`([^`]*)`/g)) deCrase.push(m[1]);
  return [semSub, ...extras, ...deCrase];
}

/**
 * Todos os segmentos analisaveis de um comando bruto (ver comentario do
 * topo). Recursiva: cada `extra` que `removeCorposDeHeredoc()` devolve (o
 * conteudo de `$(...)`/crase de dentro de um corpo de heredoc SEM aspas,
 * rodada 6) e um comando por direito proprio, entao passa pelo mesmo
 * tratamento (heredoc -> continuacao -> substituicao -> segmentacao) de
 * novo, e nao so por um `flatMap(segmentos)` direto.
 *
 * Devolve um array de segmentos (strings). Se a leitura de qualquer parte
 * ficou ambígua (aspas não fechadas), marca o array com propriedade
 * `_ambigua: true` — a ambiguidade é sinalizada no array, não num
 * segmento fabricado.
 */
function segmentosDoComando(cmd) {
  // Leituras somadas, nunca trocadas: a crua nao entende comentario e nao depende de acertar o que o
  // bash faria, entao um erro nas outras duas so deixa de acrescentar bloqueio.
  const leituras = [LEITURA_CRUA];
  if (/[#\\`]|\$\(/.test(cmd)) leituras.push(LEITURA_PARENTESE_SEPARA);
  if (cmd.includes(")#")) leituras.push(LEITURA_PARENTESE_COLA);
  const lidas = leituras.map((leitura) => segmentosNumaLeitura(cmd, leitura));
  const uniao = [].concat(...lidas);
  if (lidas.some((segs) => segs._ambigua)) uniao._ambigua = true;
  return uniao;
}

function segmentosNumaLeitura(cmd, leitura) {
  const { cmd: semHeredoc, extras } = removeCorposDeHeredoc(cmd, leitura);
  const partes = leitura === LEITURA_CRUA
    ? extraiSubstituicoes(semHeredoc.replace(/\\\r?\n/g, " "), leitura)
    // A costura vem depois da extracao: dentro de `"$(...)"` o comentario so aparece com o miolo solto.
    : extraiSubstituicoes(semHeredoc, leitura).map((parte) => costuraContinuacao(parte, leitura));
  const segs = [];
  let ambigua = false;

  for (const parte of partes) {
    const resultSegmentos = segmentos(parte);
    for (const seg of resultSegmentos) {
      // Filtra segmentos marcadores de ambiguidade, marca o array em vez
      if (typeof seg === "object" && seg !== null && seg.__ambigua) {
        ambigua = true;
      } else {
        segs.push(seg);
      }
    }
  }

  for (const extra of extras) {
    const extrasSegs = segmentosNumaLeitura(extra, leitura);
    segs.push(...extrasSegs);
    if (extrasSegs._ambigua) ambigua = true;
  }

  if (ambigua) segs._ambigua = true;
  return segs;
}

// Limites da leitura do bash: substituicao dentro de substituicao, e caracteres lidos no hook inteiro.
// Hook que passa do prazo deixa o comando passar; por isso, no limite, ela para: julga o que leu ate ali, e
// para o resto vale o veredito das outras leituras, que ja rodaram. Um `bash -c` triplo de 200 KB gasta perto de 2 milhoes.
const NIVEIS_DO_BASH = 100;
const PASSOS_DO_BASH = 8e6;
let passosDoBash = 0;
let temRedirecionamento = false; // em algum comando ja lido, inclusive o que so aparece decodificado: $'2\x3e&1'

function gasta(passos, nivel = 0) {
  passosDoBash += passos;
  if (passosDoBash > PASSOS_DO_BASH || nivel > NIVEIS_DO_BASH) throw new Error("limite da leitura do bash");
}

// Palavras que deixam o proximo termo em posicao de comando: `then case a in ...`. O `-p` e o do `time`.
const ANTES_DE_COMANDO = new Set(["{", "!", "if", "then", "elif", "else", "while", "until", "do", "time", "-p"]);

/**
 * Le `cmd` como o bash e devolve um item por comando simples: `texto`, as palavras cruas dele sem os
 * redirecionamentos, e `entrada`, o texto de um `<<<` que chega a entrada padrao (#887). E leitura
 * somada as outras, so para comando com `<` ou `>`: ela sabe que o `&` de `2>&1` e o `|` de `>|` nao
 * separam comando e que o destino de `> $(mktemp)` e uma palavra so. O que ela nao entende fica com as
 * outras leituras; por isso ela nunca marca ambiguidade.
 */
function comandosDoBash(cmdCru, nivelInicial = 0, soExpansoes = false) {
  const cmd = CRLF_CONTINUA ? cmdCru.replace(/\r\n/g, "\n") : cmdCru;
  gasta(cmd.length, nivelInicial);
  const achados = [];
  let nivel = nivelInicial;
  let i = 0;

  // Posicao do proximo `fecho` sem barra invertida na frente.
  const fechoEm = (fecho, de) => {
    let k = de;
    while (k < cmd.length && cmd[k] !== fecho) k += cmd[k] === "\\" ? 2 : 1;
    return k;
  };

  const depoisDe = (alvo, de) => {
    const achado = cmd.indexOf(alvo, de);
    return achado === -1 ? cmd.length : achado + alvo.length;
  };

  // Par de cada `(` que abre, a partir do que esta em `de` e ate ele fechar; sem par, -1. Entre aspas duplas
  // so `$(`, `${` e crase abrem, e dentro deles as aspas comecam de novo: `"${x:-"))"}"`.
  const pares = new Map();
  const pareia = (de) => {
    const abertos = [];
    let k = de;
    do {
      const c = cmd[k];
      const aberto = cmd[abertos[abertos.length - 1]];
      const emAspas = aberto === '"';
      const expande = cmd[k - 1] === "$";
      if (c === "\\") k += 1;
      else if ((c === '"' || c === "`") && c === aberto) abertos.pop();
      else if (c === "}" && aberto === "{") abertos.pop();
      else if (c === ")" && aberto === "(") pares.set(abertos.pop(), k);
      else if (c === '"' || c === "`" || (c === "{" && expande) || (c === "(" && (expande || !emAspas))) abertos.push(k);
      else if (c === "'" && !emAspas) k = expande ? fechoEm("'", k + 1) : depoisDe("'", k + 1) - 1;
      k += 1;
    } while (k < cmd.length && abertos.length > 0);
    for (const aberto of abertos) pares.set(aberto, -1);
    gasta(k - de);
  };
  // O bash so le `((` como conta se fechar com `))`; senao sao dois parenteses de subshell, como em
  // `((cmd); cmd2)`.
  const ehConta = (de) => {
    if (!cmd.startsWith("((", de)) return false;
    if (!pares.has(de)) pareia(de);
    return pares.get(de) !== -1 && pares.get(de) === pares.get(de + 1) + 1;
  };

  // Operador de redirecionamento em `de`, ou null. A linha continuada pode parti-lo (`&\` + quebra + `>`).
  const operadorEm = (de) => {
    if (!"<>&".includes(cmd[de])) return null;
    const posicoes = [];
    for (let k = de; k < cmd.length && posicoes.length < 3; k += 1) {
      if (cmd[k] === "\\" && cmd[k + 1] === "\n") k += 1;
      else posicoes.push(k);
    }
    const achado = /^(?:&>>?|<<<|<<-?|<[&>]?|>[>&|]?)/.exec(posicoes.map((k) => cmd[k]).join(""));
    return achado && { texto: achado[0], fim: posicoes[achado[0].length - 1] + 1 };
  };

  // `$...`, crase, `<(...)` e `>(...)`: anda ate depois do fecho e devolve o que fica no lugar. O
  // comando de dentro vira item proprio.
  const expansao = (emAspas) => {
    const inicio = i;
    nivel += 1;
    gasta(0, nivel);
    let lugar = LUGAR_DA_SUBSTITUICAO;
    if (cmd[i] === "`") {
      i = fechoEm("`", i + 1);
      const dentro = cmd.slice(inicio + 1, i).replace(emAspas ? /\\([\\`$"])/g : /\\([\\`$])/g, "$1");
      for (const achado of comandosDoBash(dentro, nivel)) achados.push(achado);
      i += 1;
    } else if (ehConta(i + 1)) {
      i += 3;
      ate(")", true);
      i += 1;
    } else if (cmd[i + 1] === "(") {
      i += 2;
      comandos(true);
    } else if (cmd[i + 1] === "{") {
      i += 2;
      ate("}", emAspas);
      lugar = "${}";
    } else if (cmd[i + 1] === "$") {
      i += 2; // `$$'x'` e uma variavel seguida de aspa simples
      lugar = "${}";
    } else {
      i += 1;
      lugar = "$";
    }
    nivel -= 1;
    return lugar;
  };

  // Trecho em que so as expansoes contam (aspas duplas, `${...}`, conta e corpo de heredoc). Devolve o
  // texto e para depois de `fecho`.
  const ate = (fecho, emAspas) => {
    let texto = "";
    let abertos = 0;
    while (i < cmd.length) {
      gasta(1);
      const c = cmd[i];
      if (c === "\\") {
        if (cmd[i + 1] !== "\n") texto += cmd.slice(i, i + 2);
        i += 2;
      } else if (c === "$" || c === "`") {
        texto += expansao(emAspas);
      } else if (c === fecho && abertos === 0) {
        i += 1;
        return texto;
      } else if (c === '"' && fecho === "}") {
        i += 1;
        ate('"', true);
      } else if (c === "'" && fecho === "}" && !emAspas) {
        i = depoisDe("'", i + 1);
      } else {
        if (fecho === ")" && c === "(") abertos += 1;
        if (fecho === ")" && c === ")") abertos -= 1;
        texto += c;
        i += 1;
      }
    }
    return texto;
  };

  // Corpo de heredoc e dado; sem aspas no delimitador, as substituicoes dele rodam. Ele e lido como texto
  // a parte: um `$(` sem fecho nao passa do fim do corpo.
  const pulaCorpo = ({ delim, citado, tab }) => {
    const inicio = i;
    let fimDoCorpo = cmd.length;
    while (i < cmd.length) {
      const linha = i;
      i = depoisDe("\n", linha);
      const texto = cmd.slice(linha, cmd[i - 1] === "\n" ? i - 1 : i);
      if ((tab ? texto.replace(/^\t+/, "") : texto) === delim) { fimDoCorpo = linha; break; }
    }
    gasta(i - inicio);
    if (!citado) for (const achado of comandosDoBash(cmd.slice(inicio, fimDoCorpo), nivel + 1, true)) achados.push(achado);
  };

  const comandos = (emSubstituicao) => {
    let texto = "";
    let palavra = "";
    let destino = null; // operador que espera a palavra seguinte
    let entrada = null;
    let heredocs = [];
    let abertos = 0;
    let casos = 0;
    let emPadrao = false; // entre o `in` (ou `;;`) e o `)` de um `case`

    const fechaPalavra = () => {
      if (palavra === "") return;
      if (destino) {
        const valor = tokens(palavra).tokens.join(" ");
        if (/^<<-?$/.test(destino.operador)) {
          heredocs.push({ delim: valor, citado: /['"\\]/.test(palavra), tab: destino.operador === "<<-" });
        } else if (destino.naEntrada) {
          entrada = destino.operador === "<<<" ? valor : null;
        }
        destino = null;
      } else if (texto !== "" || !ANTES_DE_COMANDO.has(palavra)) {
        if (palavra === "in" && texto.startsWith(" case ")) { casos += 1; emPadrao = true; }
        if (palavra === "esac" && texto === "" && casos > 0) { casos -= 1; emPadrao = false; }
        texto += " " + palavra;
      }
      palavra = "";
    };
    const fechaComando = () => {
      fechaPalavra();
      if (texto !== "") achados.push({ texto, entrada });
      texto = "";
      destino = null;
      entrada = null;
    };

    try {
      while (i < cmd.length) {
        gasta(1);
        const c = cmd[i];
        const proximo = cmd[i + 1];
        const operador = operadorEm(i);
        if (c === "\\") {
          if (proximo !== "\n") palavra += cmd.slice(i, i + 2);
          i += 2;
        } else if (c === "'") {
          const fim = depoisDe("'", i + 1);
          palavra += cmd.slice(i, fim);
          i = fim;
        } else if (c === "$" && proximo === "'") {
          const fim = fechoEm("'", i + 2) + 1;
          palavra += cmd.slice(i, fim);
          i = fim;
        } else if (c === '"') {
          i += 1;
          palavra += '"' + ate('"', true) + '"';
        } else if (c === "$" || c === "`" || ((c === "<" || c === ">") && proximo === "(")) {
          palavra += expansao(false);
        } else if (c === "#" && palavra === "") {
          const fim = cmd.indexOf("\n", i);
          i = fim === -1 ? cmd.length : fim;
        } else if (c === " " || c === "\t") {
          fechaPalavra();
          i += 1;
        } else if (operador) {
          // `2>` e `{fd}>`: o descritor colado ao operador nao e argumento. No `&>` nao ha descritor.
          const descritor = c !== "&" && !destino && /^(?:\d+|\{[A-Za-z_]\w*\})$/.test(palavra) ? palavra : null;
          if (descritor !== null) palavra = "";
          fechaPalavra();
          destino = { operador: operador.texto, naEntrada: c === "<" && (descritor === null || descritor === "0") };
          i = operador.fim;
        } else if (palavra === "" && ehConta(i)) {
          i += 2;
          ate(")", true);
          i += 1;
        } else if (c === "(" || c === ")") {
          fechaComando();
          i += 1;
          if (emPadrao) {
            if (c === ")") emPadrao = false;
          } else if (c === "(") {
            abertos += 1;
          } else if (abertos > 0) {
            abertos -= 1;
          } else if (emSubstituicao) {
            return;
          }
        } else if (c === "\n") {
          fechaComando();
          i += 1;
          for (const heredoc of heredocs) pulaCorpo(heredoc);
          heredocs = [];
        } else if (c === ";" || c === "&" || c === "|") {
          fechaComando();
          if (c === ";" && (proximo === ";" || proximo === "&") && casos > 0) emPadrao = true;
          i += proximo === c ? 2 : 1;
        } else {
          palavra += c;
          i += 1;
        }
      }
    } finally {
      fechaComando(); // no limite, o comando em curso tambem e julgado
    }
  };

  // No limite, os comandos lidos ate ali ainda sao julgados: a flag pode estar antes do trecho fundo.
  try {
    if (soExpansoes) ate(null, true);
    else comandos(false);
  } catch {}
  return achados;
}


/**
 * Decodifica sequências de escape ANSI-C dentro de $'...'.
 * Suporta:
 *   - \a \b \e \E \f \n \r \t \v \\ \' \" \?
 *   - \nnn (até 3 dígitos octais)
 *   - \xHH (até 2 dígitos hexadecimais)
 *   - \uHHHH (até 4 dígitos hexadecimais)
 *   - \UHHHHHHHH (até 8 dígitos hexadecimais)
 *   - \cX (control char)
 */
function decodificaANSIC(inicio, texto) {
  // Posição i já aponta para o caractere APÓS a barra invertida
  let i = inicio;
  const c = texto[i];

  // Escapes simples
  const simples = { a: "\x07", b: "\x08", e: "\x1b", E: "\x1b", f: "\x0c",
                    n: "\n", r: "\r", t: "\t", v: "\x0b", "\\": "\\", "'": "'",
                    '"': '"', "?": "?" };
  if (c in simples) {
    return { decodificado: simples[c], proximo: i + 1 };
  }

  // Control character \cX
  if (c === "c" && texto[i + 1]) {
    const x = texto[i + 1].charCodeAt(0);
    return { decodificado: String.fromCharCode(x & 0x1F), proximo: i + 2 };
  }

  // Hexadecimal \xHH (até 2 dígitos)
  if (c === "x") {
    const hex = texto.slice(i + 1, i + 3);
    const match = hex.match(/^[0-9a-fA-F]{1,2}/);
    if (match) {
      const code = parseInt(match[0], 16);
      return { decodificado: String.fromCharCode(code), proximo: i + 1 + match[0].length };
    }
  }

  // Unicode \uHHHH (até 4 dígitos)
  if (c === "u") {
    const hex = texto.slice(i + 1, i + 5);
    const match = hex.match(/^[0-9a-fA-F]{1,4}/);
    if (match) {
      const code = parseInt(match[0], 16);
      return { decodificado: String.fromCharCode(code), proximo: i + 1 + match[0].length };
    }
  }

  // Unicode \UHHHHHHHH (até 8 dígitos)
  if (c === "U") {
    const hex = texto.slice(i + 1, i + 9);
    const match = hex.match(/^[0-9a-fA-F]{1,8}/);
    if (match) {
      const code = parseInt(match[0], 16);
      return { decodificado: String.fromCharCode(code), proximo: i + 1 + match[0].length };
    }
  }

  // Octal \nnn (até 3 dígitos)
  const oct = texto.slice(i, i + 3);
  const match = oct.match(/^[0-7]{1,3}/);
  if (match) {
    const code = parseInt(match[0], 8);
    if (code <= 255) { // ANSI-C octal é limitado a 255
      return { decodificado: String.fromCharCode(code), proximo: i + match[0].length };
    }
  }

  // Nenhum escape reconhecido: retorna a barra invertida e o caractere literal
  return { decodificado: "\\" + c, proximo: i + 1 };
}

/**
 * Tokeniza PRESERVANDO o conteudo citado como parte do token, em vez de
 * apagar (apagar e o que deixava a flag citada passar sem barrar). Aspas
 * adjacentes a texto sem aspas se fundem em UM token so, do jeito que o
 * shell faz: `--no-"verify"` vira o token `--no-verify`; `-m "removi o
 * --no-verify do script"` vira UM token so com a frase inteira (que nunca e
 * igual a `--no-verify`).
 *
 * ESCAPE POR BARRA INVERTIDA (achado atacando a terceira rodada): fora de
 * aspas simples, `\` remove a si mesma e faz o char seguinte virar literal
 * — `--no\-verify` chega ao shell como `--no-verify`, e tem que comparar
 * como tal. Aspas simples preservam a barra invertida literal (shell de
 * verdade nao processa escape dentro delas, e por isso nao trata `\` como
 * especial). Dentro de aspas DUPLAS o fechamento tem que ignorar `\"` escapada
 * (senao um `bash -c "...\"..."` aninhado fecha a aspa cedo demais e quebra
 * a extracao do comando interno) — so `\"`, `\\`, `\$` e `` \` `` sao
 * especiais ali, mesma regra do shell.
 *
 * ASPAS ANSI-C (rodada 7, 2026-09-04): em `$'...'`, a barra invertida
 * escapa o próximo caractere — sequências de escape ANSI-C como \xHH, \nnn,
 * \uHHHH, \UHHHHHHHH são decodificadas pela função `decodificaANSIC()`, que
 * interpreta o mesmo conjunto que o bash. Usa `analisaAspas()` para ter
 * consistência com `segmentos()`, evitando divergência.
 *
 * Com `semRedirecionamento`, o operador, o descritor e o destino saem da lista, como no bash.
 */
function tokens(seg, semRedirecionamento = false) {
  const toks = [];
  const origins = []; // Rastreia a procedência de cada token
  let cur = "";
  let temOrigem = null; // Rastreia a procedência do token sendo montado
  let tem = false;
  let ehDestino = false; // a palavra em curso é o destino de um redirecionamento
  const mapa = analisaAspas(seg);
  const fechaPalavra = (descarta) => {
    if (tem && !descarta) {
      toks.push(cur);
      origins.push(temOrigem || { nua: true });
    }
    if (tem) ehDestino = false;
    cur = "";
    temOrigem = null;
    tem = false;
  };

  for (let i = 0; i < seg.length; i += 1) {
    const c = seg[i];
    const proximo = seg[i + 1];
    const estado = mapa[i]; // 0=fora, 1=simples, 2=dupla, 3=ANSI-C

    // Dentro de ANSI-C ($'...'): barra invertida inicia sequência de escape ANSI-C
    if (estado === 3) {
      if (c === "\\") {
        if (proximo !== undefined) {
          const { decodificado, proximo: prox } = decodificaANSIC(i + 1, seg);
          // NUL trunca a string (C-string termination) mas a palavra continua
          // sendo montada com segmentos seguintes. Pula tudo após NUL neste segmento ANSI-C.
          if (decodificado.charCodeAt(0) === 0) {
            // Token foi isolado por NUL dentro de $'...'
            if (!temOrigem) temOrigem = {};
            temOrigem.isoladoPorNul = true;
            // Pula até o fechamento da aspa ANSI-C, sem acumular nada.
            // O mapa marca o fechamento real da aspa (não escapada) como 0.
            // Procura a partir de prox em diante.
            i = prox - 1;
            while (i + 1 < seg.length && (mapa[i + 1] !== 0 || seg[i + 1] !== "'")) i += 1;
          } else {
            // Caractere vem de escape ANSI-C
            if (!temOrigem) temOrigem = {};
            temOrigem.temEscapeANSIC = true;
            cur += decodificado;
            tem = true;
            i = prox - 1; // Ajusta porque o loop vai incrementar i de novo
          }
        }
      } else if (c !== "'") { // não acumula aspa de fechamento
        // Caractere dentro de $'...' mas não é escape
        cur += c;
        tem = true;
      }
      continue;
    }

    // Dentro de aspas simples: acumula tudo, não acumula aspas de abertura/fechamento
    if (estado === 1) {
      if (c !== "'") {
        if (!temOrigem) temOrigem = { dentroAspasSimples: true };
        cur += c;
        tem = true;
      }
      continue;
    }

    // Dentro de aspas duplas: barra invertida pode escapar certos chars
    if (estado === 2) {
      if (c === "\\") {
        if (proximo !== undefined && '"\\$`'.includes(proximo)) {
          if (!temOrigem) temOrigem = { dentroAspasDuplas: true };
          cur += proximo;
          i += 1;
          tem = true;
          continue;
        }
        if (!temOrigem) temOrigem = { dentroAspasDuplas: true };
        cur += c;
        tem = true;
      } else if (c !== '"') { // não acumula aspa de fechamento
        if (!temOrigem) temOrigem = { dentroAspasDuplas: true };
        cur += c;
        tem = true;
      }
      continue;
    }

    // Fora de aspas (estado === 0)
    if (c === "\\" && proximo !== undefined) {
      // Barra invertida fora de aspas escapa o próximo caractere
      if (!temOrigem) temOrigem = { nua: true };
      cur += proximo;
      i += 1;
      tem = true;
    } else if (/\s/.test(c)) {
      fechaPalavra(ehDestino);
    } else if (c === "$" || c === "'" || c === '"') {
      // Aspas de abertura fora de aspas — não acumula, apenas transição
      // Não é preciso fazer nada aqui: o estado já marca a transição para aspas
    } else if (c === "\\") {
      // Contrabarra no fim do texto: o bash a descarta ao ler de arquivo (`-n\`).
    } else {
      // O redirecionamento encerra a palavra (`-n>/dev/null`), e nem o número antes dele nem o
      // destino são argumento: `git --no-pager>log commit` roda `git --no-pager commit`.
      if (semRedirecionamento && (c === ">" || c === "<")) {
        fechaPalavra(ehDestino || /^\d+$/.test(cur));
        ehDestino = true;
        while (/[<>&|]/.test(seg[i + 1] || "") && mapa[i + 1] === 0) i += 1;
        continue;
      }
      if (!temOrigem) temOrigem = { nua: true };
      cur += c;
      tem = true;
    }
  }

  fechaPalavra(ehDestino);

  return { tokens: toks, origins };
}

/**
 * Indices de TODOS os tokens que podem ser a invocacao do git: o `git` nu e os
 * tokens com caminho ou `.exe` cujo basename e `git` (`/usr/bin/git`). O
 * primeiro nem sempre e a invocacao: em `sudo -u git git commit --no-verify` e
 * em `env -C /srv/git git commit --no-verify` ele e valor de opcao.
 */
function candidatosGit(toks) {
  const porCaminho = (t) => /[\\/]|\.exe$/i.test(t) && basenomeShell(t).toLowerCase() === "git";
  const indices = [];
  toks.forEach((t, i) => { if (ehTokenGit(t) || porCaminho(t)) indices.push(i); });
  return indices;
}

// So estes subcomandos tem flag proibida: copiar os argumentos dos outros deixaria o gate lento
// em texto com muitos `git <qualquer coisa>`.
const SUBS_JULGADOS = new Set(["commit", "push"]);
// Subcomando que so le: o `git` depois dele e argumento (`git log --grep git commit -n 5`).
const SUBS_DE_LEITURA = new Set(["log", "shortlog", "grep", "show", "diff", "blame", "rev-list"]);
const MAX_PREFIXO = 50;

/**
 * null se o segmento nao contem uma chamada de git a partir do token `inicio`;
 * senao {sub, args, dirC, argsOrigins}. O chamador percorre `candidatosGit` e
 * passa o mesmo `vistos` a todos: os argumentos de um candidato sao um sufixo
 * dos do anterior, entao posicao ou subcomando ja lido nao acha nada novo, e
 * reler deixaria o gate quadratico em texto cheio de `git`.
 * Lista de prefixos aceitos antes dele (`env`, `sudo`, `VAR=valor`...)
 * sempre esquece um caso — `then`, `do`, `else`, `{` inclusive.
 */
function analisaGit(toks, origins, inicio, vistos) {
  if (inicio === -1) return null;
  let i = inicio + 1;

  let dirC = null;
  while (i < toks.length && toks[i].startsWith("-")) {
    if (vistos.posicoes.has(i)) return null;
    vistos.posicoes.add(i);
    if (toks[i] === "-C" && toks[i + 1]) dirC = toks[i + 1];
    i += FLAG_COM_VALOR.has(toks[i]) && !toks[i].includes("=") ? 2 : 1;
  }
  if (i >= toks.length || vistos.subs.has(toks[i])) return null;
  vistos.subs.add(toks[i]);
  if (!SUBS_JULGADOS.has(toks[i])) return { sub: toks[i], args: [], argsOrigins: [], dirC };
  return {
    sub: toks[i],
    args: toks.slice(i + 1),
    argsOrigins: origins ? origins.slice(i + 1) : [],
    dirC
  };
}

/**
 * true se `token` e uma opcao longa (comeca com `--`) que e PREFIXO de
 * `alvo` — o git aceita prefixo unico de opcao longa (`--no-veri` resolve
 * para `--no-verify`, e o proprio git aceita isso na pratica).
 */
function ehPrefixoDeFlag(token, alvo) {
  return token.length > 2 && token.startsWith("--") && alvo.startsWith(token);
}

/** `-na` contem a curta `n`; `--no-verify` nao e curta e nao conta aqui. */
function temCurta(args, letra) {
  return args.some((t) => /^-[A-Za-z]+$/.test(t) && t.slice(1).includes(letra));
}

/**
 * Extrai o sufixo de origem a partir de uma origem de token.
 * Origem é um objeto como {nua: true} ou {temEscapeANSIC: true} ou {isoladoPorNul: true}.
 * Retorna string vazia se token é nua, ou o sufixo apropriado.
 */
function sufixoDeOrigem(origem) {
  if (!origem) return "";
  // Se tem isoladoPorNul, prioriza esse sufixo
  if (origem.isoladoPorNul) return ", isolado por NUL dentro de $'...'";
  // Se tem escape ANSI-C, usa esse sufixo
  if (origem.temEscapeANSIC) return ", vindo de escape ANSI-C";
  // Senão (nua, simples, duplas, etc) sem sufixo
  return "";
}

/** Motivo do bloqueio, ou null se o segmento e inofensivo. */
function motivoDe(g, origins) {
  // Determina o sufixo consultando DIRETAMENTE a procedência de cada token
  let sufixoCommit = "";
  let sufixoPush = "";

  if (g.sub === "commit") {
    // Procura --no-verify
    const idxNoVerify = g.args.findIndex((t) => ehPrefixoDeFlag(t, "--no-verify"));
    if (idxNoVerify !== -1) {
      sufixoCommit = sufixoDeOrigem(g.argsOrigins[idxNoVerify]);
    }
    if (g.args.some((t) => ehPrefixoDeFlag(t, "--no-verify"))) return "git commit --no-verify" + sufixoCommit;

    // Procura --no-gpg-sign
    const idxNoGpg = g.args.findIndex((t) => ehPrefixoDeFlag(t, "--no-gpg-sign"));
    if (idxNoGpg !== -1) {
      sufixoCommit = sufixoDeOrigem(g.argsOrigins[idxNoGpg]);
    }
    if (g.args.some((t) => ehPrefixoDeFlag(t, "--no-gpg-sign"))) return "git commit --no-gpg-sign" + sufixoCommit;

    // Para -n: como e combinada (-nabc), procura o token que contem 'n'
    if (temCurta(g.args, "n")) {
      const idxComN = g.args.findIndex((t) => /^-[A-Za-z]+$/.test(t) && t.slice(1).includes("n"));
      if (idxComN !== -1) {
        sufixoCommit = sufixoDeOrigem(g.argsOrigins[idxComN]);
      }
      return "git commit -n (equivale a --no-verify)" + sufixoCommit;
    }
    return null;
  }

  if (g.sub === "push") {
    // `-n` em push e --dry-run, nao --no-verify: nao entra aqui de proposito.
    const idxNoVerify = g.args.findIndex((t) => ehPrefixoDeFlag(t, "--no-verify"));
    if (idxNoVerify !== -1) {
      sufixoPush = sufixoDeOrigem(g.argsOrigins[idxNoVerify]);
    }
    if (g.args.some((t) => ehPrefixoDeFlag(t, "--no-verify"))) return "git push --no-verify" + sufixoPush;
    return null;
  }

  return null;
}

// Shells cujo `-c <cmd>` recebe uma LINHA DE COMANDO (nao mensagem) como
// argumento seguinte — o argumento e analisado recursivamente.
const NOMES_SHELL = new Set(["bash", "sh", "zsh", "dash", "ash"]);

// Teto de profundidade da recursao em shell -c aninhado. "3 basta": nenhuma
// forma legitima testada precisa de mais, e estourar o teto BARRA (fail
// closed) em vez de liberar, porque nao ha como provar ausencia de
// `--no-verify` num aninhamento arbitrariamente fundo.
const PROFUNDIDADE_MAXIMA = 3;

/**
 * Acha o indice do token de flag `-c` (ou combinada: `-lc`, `-ec`, ...) a
 * partir de `inicio`, pulando flags sem valor pelo caminho e o valor de
 * `-o <opcao>` (forma `bash -o pipefail -c ...`). -1 se nao achar antes de
 * esbarrar num token que nao e flag (o script a rodar, nao `-c`).
 */
function achaFlagC(toks, inicio) {
  for (let j = inicio; j < toks.length; j += 1) {
    const t = toks[j];
    if (t === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(t)) return j;
    if (t === "-o") { j += 1; continue; }
    if (t.startsWith("-")) continue;
    break;
  }
  return -1;
}

/**
 * Nome "puro" de um token de shell: sem caminho (`/bin/bash` -> `bash`,
 * tanto `/` quanto `\` contam, para cobrir caminho Windows) e sem `.exe`
 * (achado atacando a terceira rodada — comparar o token inteiro contra
 * `bash` deixava `/bin/bash -c ...` e `bash.exe -c ...` passarem sem serem
 * reconhecidos como shell).
 *
 * A caixa (maiuscula/minuscula) NAO e normalizada aqui de proposito — quem
 * compara e que decide se normaliza, porque a resposta muda por chamador
 * (ver ehTokenGit e o uso desta funcao em achaInvocacaoShell, achado da
 * rodada 4, revisor independente).
 */
function basenomeShell(tok) {
  const semCaminho = tok.split(/[\\/]/).pop() || tok;
  return semCaminho.replace(/\.exe$/i, "");
}

/**
 * true se `tok` e o executavel `git`, em QUALQUER caixa (`GIT`, `Git`,
 * `gIt`...). Achado da rodada 4 (revisor independente, 2026-09-04): em
 * sistema de arquivos case-insensitive (NTFS no Windows, o padrao do
 * `Git Bash`), o SO resolve `GIT` para o mesmo binario de `git` — a tecla
 * Shift bastava para contornar o gate. Normalizar aqui NAO cria falso
 * positivo: em sistema de arquivos case-SENSITIVE (Linux tipico) o comando
 * `GIT` falharia de qualquer jeito ("command not found"), entao barrar por
 * excesso de zelo nunca acontece de verdade — so em maquina onde `GIT`
 * teria funcionado mesmo.
 *
 * O mesmo raciocinio vale para o nome do shell (`bash`, `BASH`, `/BIN/BASH`)
 * em achaInvocacaoShell, que tambem compara em minusculas — mas NAO para
 * `eval`, que e builtin do shell e e case-sensitive de verdade (`EVAL` da
 * "command not found" no bash), nem para subcomando do git (`commit`,
 * `push`), que o proprio git so reconhece em minusculas (`git COMMIT` ->
 * "'COMMIT' is not a git command"), nem para flags (`--No-Verify` o git
 * rejeita como opcao desconhecida). Normalizar esses tres criaria falso
 * positivo — so o NOME DO EXECUTAVEL resolvido pelo PATH e case-insensitive
 * na pratica.
 */
function ehTokenGit(tok) {
  return tok.toLowerCase() === "git";
}

/**
 * null se os tokens do segmento nao sao uma invocacao `<shell> -c <cmd>`;
 * senao o texto do `<cmd>` (para ser analisado recursivamente). Aceita o
 * nome do shell em qualquer posicao (mesmo motivo do `analisaGit` com
 * `git`: lista de prefixos aceitos antes sempre esquece um caso), com ou
 * sem caminho/`.exe` na frente, e o prefixo `busybox sh -c`.
 */
function achaInvocacaoShell(toks) {
  for (let i = 0; i < toks.length; i += 1) {
    let idx = i;
    if (basenomeShell(toks[idx]).toLowerCase() === "busybox" && NOMES_SHELL.has(basenomeShell(toks[idx + 1] || "").toLowerCase())) idx += 1;
    if (!NOMES_SHELL.has(basenomeShell(toks[idx]).toLowerCase())) continue;
    const j = achaFlagC(toks, idx + 1);
    if (j === -1 || j + 1 >= toks.length) continue;
    return toks[j + 1];
  }
  return null;
}

/**
 * null se os tokens do segmento nao contem `eval`; senao o texto do
 * argumento (para ser analisado recursivamente, mesma recursao do `<shell>
 * -c <cmd>`). `eval "<comando>"` executa o argumento como comando — igual a
 * `bash -c` — e o bash de verdade junta TODOS os argumentos de `eval` com
 * espaco antes de avaliar, entao aqui tambem: comeca no primeiro token que
 * nao e flag (eval nao tem flag de verdade, mas um token comecando com `-`
 * ali e argumento do proprio comando, nao opcao do eval) e junta ate o fim
 * do segmento.
 */
function achaInvocacaoEval(toks) {
  const idx = toks.indexOf("eval");
  if (idx === -1) return null;
  let j = idx + 1;
  while (j < toks.length && toks[j].startsWith("-")) j += 1;
  if (j >= toks.length) return null;
  return toks.slice(j).join(" ");
}

/** Indice da palavra de comando, contando `sudo`, `env` e atribuicao na frente, ou null. */
function indiceDoComando(toks) {
  return posicaoDeComando(toks.slice(0, MAX_PREFIXO).map((v) => ({ v, q: false })));
}

/** true se os tokens sao um shell que le o script da entrada padrao (`bash`, `sudo sh -x`, `bash -s a`). */
function shellLeEntrada(toks) {
  let i = indiceDoComando(toks);
  if (i !== null && basenomeShell(toks[i]).toLowerCase() === "busybox") i += 1;
  if (i === null || !NOMES_SHELL.has(basenomeShell(toks[i] || "").toLowerCase())) return false;
  let comS = false;
  for (let j = i + 1; j < toks.length; j += 1) {
    const t = toks[j];
    if (/^-[A-Za-z]*c/.test(t)) return false;
    if (t === "-" || t === "--") return comS || j + 1 === toks.length;
    if (!/^[-+]/.test(t)) return comS || t === "/dev/stdin";
    if (/^-[A-Za-z]*s/.test(t)) comS = true;
    if (/^[-+][A-Za-z]*[oO]$/.test(t) || t === "--rcfile" || t === "--init-file") j += 1;
  }
  return true;
}

// Comandos que so imprimem, leem ou testam os argumentos: `echo git commit 2>&1 --no-verify` nao roda
// git. So a leitura do bash usa a lista; as outras seguem achando o `git` em qualquer posicao.
const NAO_RODAM_ARGUMENTO = new Set([
  "echo", "printf", "cat", "grep", "egrep", "fgrep", "rg", "ls", "head", "tail", "wc", "tee", "test", "[", "[[", ":", "true", "false",
]);

// Comandos ja julgados sem achado, por profundidade: as leituras somadas abrem o mesmo `bash -c` mais de
// uma vez, e em tres niveis o custo se multiplica (#887).
const julgados = new Set();

/**
 * Analisa um comando bruto (o `tool_input.command` original, ou o texto de
 * um `-c` de shell aninhado) e devolve {motivo, dirC} do primeiro segmento
 * problematico, ou null se nao achou nada. Recursivo: cada `<shell> -c
 * <cmd>` encontrado tem `<cmd>` analisado de novo, ate `PROFUNDIDADE_MAXIMA`.
 *
 * Com `soBash`, vale so a leitura do bash, aqui e nos comandos internos: e a segunda passada, que so
 * acontece se as outras leituras nao barraram. Juntas, as outras barrariam no comando interno que so ela
 * achou a flag que o git nao recebe (`bash <<< 'git commit -m x # --no-verify'`).
 */
function analisaComando(cmd, profundidade, soBash = false) {
  if (!soBash && profundidade > PROFUNDIDADE_MAXIMA) {
    return { motivo: "shell aninhado alem da profundidade maxima (fail-closed)", dirC: null };
  }
  const chave = `${profundidade} ${soBash} ${cmd}`;
  if (julgados.has(chave)) return null;
  julgados.add(chave);
  if (/[<>]/.test(cmd)) temRedirecionamento = true;
  const segs = soBash ? [] : segmentosDoComando(cmd);

  // Se a leitura ficou ambígua (aspas não fechadas), bloqueia com motivo honesto
  if (segs._ambigua) {
    return { motivo: `sintaxe ambígua (aspas não fechadas): ${cmd}`, dirC: null };
  }

  // Leituras somadas: a que tira o redirecionamento erra o destino quando ele era uma substituicao
  // (`> $(mktemp) --no-verify` chega aqui como `>   --no-verify`), e a outra o le como argumento.
  const lidos = [];
  for (const seg of segs) {
    lidos.push(tokens(seg));
    if (/[<>]/.test(seg)) lidos.push(tokens(seg, true));
  }
  for (const { texto, entrada } of soBash ? comandosDoBash(cmd, profundidade) : []) {
    const lido = tokens(texto);
    const comando = indiceDoComando(lido.tokens);
    if (comando !== null && NAO_RODAM_ARGUMENTO.has(basenomeShell(lido.tokens[comando]))) continue;
    lidos.push({ ...lido, entrada });
    // Substituicao que e a palavra inteira pode sair vazia: `git $(true) commit -n` roda `git commit -n`.
    if (texto.includes(LUGAR_DA_SUBSTITUICAO)) {
      lidos.push(tokens(texto.split(" ").filter((p) => p !== LUGAR_DA_SUBSTITUICAO).join(" ")));
    }
  }

  for (const { tokens: toks, origins, entrada } of lidos) {
    const vistos = { posicoes: new Set(), subs: new Set() };
    for (const inicio of candidatosGit(toks)) {
      const g = analisaGit(toks, origins, inicio, vistos);
      if (!g) continue;
      // Na posicao de comando, contando `sudo`/`env` na frente: dali em diante e argumento da leitura.
      // Prefixo comprido nao ganha a excecao: `posicaoDeComando` relê o resto do texto a cada `env`.
      if (SUBS_DE_LEITURA.has(g.sub) && inicio <= MAX_PREFIXO
        && inicio === posicaoDeComando(toks.slice(0, inicio + 1).map((v) => ({ v, q: false })))) break;
      const m = motivoDe(g, origins);
      if (m) return { motivo: m, dirC: g.dirC };
    }

    const cmdAninhado = achaInvocacaoShell(toks);
    if (cmdAninhado !== null) {
      const r = analisaComando(cmdAninhado, profundidade + 1, soBash);
      if (r) return r;
    }

    const cmdEval = achaInvocacaoEval(toks);
    if (cmdEval !== null) {
      const r = analisaComando(cmdEval, profundidade + 1, soBash);
      if (r) return r;
    }

    if (typeof entrada === "string" && shellLeEntrada(toks)) {
      const r = analisaComando(entrada, profundidade + 1, soBash);
      if (r) return r;
    }
  }
  return null;
}

function corpoDaMensagem(motivo, dir) {
  return (
    `BLOQUEADO pelo gate de verificacao git do rainforest-mind.\n\n` +
    `Comando: ${motivo}\n` +
    `Repo: ${dir}\n\n` +
    `Este gate barra o pulo de verificacao no git — hook de commit ou de push que\n` +
    `existe para pegar erro ANTES de entrar no historico. Pular a verificacao na\n` +
    `hora em que ela reprova e exatamente a hora em que ela importa.\n\n` +
    `Nao use --no-verify, -n (em commit) nem --no-gpg-sign. Se o hook esta\n` +
    `reprovando por motivo legitimo, conserte o motivo — nao pule a checagem.\n\n`
  );
}

// Mensagem que o SUBAGENTE le, sem secao de saidas: escotilha nomeada na
// mensagem de bloqueio, sem verificacao de proveniencia, e indistinguivel de
// instrucao de contorno para quem esta justamente tentando contornar (mesma
// decisao do gate-staging-total, relatorio 2026-08-11).
function mensagemSemEscotilha(motivo, dir) {
  return (
    corpoDaMensagem(motivo, dir) +
    `PARE e reporte isto para a janela principal — ela decide como seguir.\n`
  );
}

function mensagemDeBloqueio(motivo, dir, ehSubagente) {
  if (ehSubagente) return mensagemSemEscotilha(motivo, dir);
  return (
    corpoDaMensagem(motivo, dir) +
    `Saidas de emergencia, para quem decide seguir mesmo assim:\n` +
    `  - RAINFOREST_GATE_OFF=1 no ambiente da sessao (desliga na sessao inteira);\n` +
    `  - chave "gate-git-verificacao": false em .rainforest/config.json do\n` +
    `    projeto (desliga so naquele repo).\n`
  );
}

function bloqueia(motivo, dir, ehSubagente) {
  process.stderr.write(mensagemDeBloqueio(motivo, dir, ehSubagente));
  process.exit(2);
}

function main() {
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0); // payload ilegivel nunca trava o trabalho do usuario
  }

  if (process.env.RAINFOREST_GATE_OFF) process.exit(0);

  const cwdDoEvento = ev.cwd || process.cwd();
  // Toggle do setup, mesmo mecanismo dos outros gates: quem nao quer esta trava
  // num repositorio pode desliga-la por `.rainforest/config.json` do projeto, ou
  // de vez no arquivo de dados. Falha para o lado de LIGAR — config ilegivel nao
  // pode virar trava desligada em silencio.
  try { if (!require("./lib/config.cjs").ligado("gate-git-verificacao", { projeto: cwdDoEvento })) process.exit(0); } catch {}

  if (ev.tool_name !== "Bash") process.exit(0);
  const cmd = (ev.tool_input || {}).command;
  if (typeof cmd !== "string") process.exit(0);

  let achado = analisaComando(cmd, 0);
  // A leitura do bash roda por ultimo e so soma: se ela desistir, vale o veredito de cima.
  if (!achado && temRedirecionamento) try { achado = analisaComando(cmd, 0, true); } catch {}
  if (!achado) process.exit(0);
  const { motivo, dirC } = achado;

  const dir = dirC || cwdDoEvento;
  bloqueia(motivo, dir, Boolean(ev.agent_id));
}

main();
