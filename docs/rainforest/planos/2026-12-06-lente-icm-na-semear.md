# Plano: Lente ICM na semear

Design: docs/rainforest/design/2026-12-06-lente-icm-na-semear.md

Base: `origin/main` em `96fd1bf1`.

## O que não pode quebrar
- O `scripts/semear.cjs` e a saída dele não mudam: a lente é um script à parte (D3).
- O `scripts/conferir-ancoras.cjs` não muda. A lente o chama como processo e lê a saída, porque ele não exporta funções e roda no nível do módulo.
- A lente só mede e nunca grava nada no repositório medido. Ela sai com exit 0 sempre que mediu; o exit 1 é só para erro de uso.
- O `skills/semear/SKILL.md` continua abaixo do teto do `testa-teto-skills.sh` (500 linhas, 16 KB), e as baterias de abertura e do pacote Codex continuam verdes.

## Tarefas

### 1. scripts/lente-icm.cjs mede caminhos citados e tamanho do que carrega [tipo: implementar]
atende: D2, D3, D4
arquivos: `scripts/lente-icm.cjs`, `scripts/testa-lente-icm.sh`, `scripts/tempos-baterias.json`
depende de: nenhuma
busca:
- repo | rg "lente|ICM|faixa" scripts | nada que meça tamanho por camada nem caminho simples citado em markdown; o testa-teto-skills.sh mede linhas e bytes de SKILL.md contra teto fixo, sem faixa nem camada
- catalogo | listar --raiz scripts | componho com scripts/conferir-ancoras.cjs chamado como processo; a extrairCitacoes de scripts/conferir-ancoras.cjs:130 não é exportada
desfecho: compor
mutacao:
  arquivo: `scripts/lente-icm.cjs`
  de: `const existe = fs.existsSync(path.join(raiz, c)) || fs.existsSync(path.join(path.dirname(abs), c));`
  para: `const existe = true;`
  bateria: `bash scripts/testa-lente-icm.sh`
  fixture: `testa-lente-icm.sh, caso "caminho simples inexistente sai como quebrado"`
prova: `bash scripts/testa-lente-icm.sh`
pronto quando: com um repo de fixture montado num `mktemp -d`, contendo:
- `CLAUDE.md` com 4000 bytes, que cita `docs/existe.md`, `docs/nao-existe.md` e `a/b.cjs:99`;
- `docs/existe.md`;
- `a/b.cjs` com 3 linhas;
- `skills/x/SKILL.md` com 1200 bytes,

o resultado de `node scripts/lente-icm.cjs --raiz <fixture>` é:
- sai com exit 0;
- a seção `CAMINHOS` traz a linha `quebrado CLAUDE.md:<n> -> docs/nao-existe.md`, com `<n>` a linha real da citação, e a linha `linha-fora a/b.cjs:99 (em CLAUDE.md)`. Não traz nenhuma linha para `docs/existe.md`. Ela termina com `caminhos: 3 citados, 2 quebrados`;
- a seção `TAMANHO` traz, nesta ordem, `1000	L0	300-800	acima	CLAUDE.md` e `300	L2	200-500	dentro	skills/x/SKILL.md`;
- cada seção abre com o título na linha 1 e `comando: node scripts/lente-icm.cjs --raiz <fixture>` na linha 2. Pela regra do D2, a medição só vale colada junto do comando que a reproduz, e a pessoa que lê a proposta precisa desse comando para conferir.

Mais dois casos:
- **Fixture dentro de `.claude/worktrees`:** a mesma fixture copiada para `<tmp>/.claude/worktrees/caso/` e medida com `--raiz` apontando para lá mede os mesmos arquivos.
- **Flag desconhecida:** imprime o uso e sai com exit 1.

Provado pelos casos da bateria e pela execução real da tarefa 3.

Forma exigida:
- **Raiz:** é o valor de `--raiz`, resolvido para absoluto. Sem a flag, é o cwd, e o `comando:` usa `.` como valor.
- **Saída, nesta ordem:**
  - **Seção `CAMINHOS`:**
    - linha 1 `CAMINHOS`;
    - linha 2 `comando: node scripts/lente-icm.cjs --raiz <valor de --raiz como recebido, ou . sem a flag>`;
    - os achados;
    - por último, a linha de resumo.
  - Uma linha em branco.
  - **Seção `TAMANHO`:**
    - linha 1 `TAMANHO`;
    - linha 2 o mesmo `comando:`;
    - linha 3 `estimativa: bytes/4, não contagem de tokenizer`;
    - as linhas da tabela.
- **Arquivos medidos:** procurados recursivamente sob a raiz. A exclusão compara os segmentos do caminho **relativo à raiz**, nunca o absoluto: ignora segmento `.git` e `node_modules`, e o par de segmentos `.claude` seguido de `worktrees`.
  - `CLAUDE.md` e `AGENTS.md` da raiz são camada `L0`, faixa `300-800`;
  - todo `SKILL.md` e `CONTEXT.md` é camada `L2`, faixa `200-500`;
  - `AGENTS.md` fora da raiz também é `L2`.
- **Tabela do `TAMANHO`:**
  - **tokens:** `Math.round(bytes / 4)`;
  - **situação:** `acima` se tokens > teto da faixa, `abaixo` se tokens < piso, `dentro` caso contrário;
  - **linha:** `<tokens>\t<camada>\t<faixa>\t<situação>\t<caminho relativo com />`;
  - **ordem:** decrescente de tokens, com desempate pelo caminho em ordem alfabética.

  Não há veredito de passou ou falhou (D4b).
- **Citação com linha ou símbolo:**
  - **Como roda:** para cada arquivo medido, `spawnSync(process.execPath, [<dir do script>/conferir-ancoras.cjs, <arquivo absoluto>, "--repo", <raiz>], { encoding: "utf8", windowsHide: true })`.
  - **Achados:** das linhas do stdout, só as que começam com um destes status seguido de espaço viram achado: `arquivo-ausente`, `ambiguo`, `fora-da-raiz`, `linha-fora`, `simbolo-ausente`. Cada uma é impressa como `<linha do conferir-ancoras> (em <arquivo relativo com />)`. As linhas `ok `, `regra ...` e o resumo ficam de fora.
  - **Contagem:** a linha de resumo `N âncoras: X ok, Y falhas` dá o `N` e o `Y` do arquivo.
  - **Exit:** o exit 1 do `conferir-ancoras` é o normal quando há falha, e é ignorado. Exit 2, erro de spawn ou resumo ausente imprimem `aviso: conferir-ancoras falhou em <arquivo relativo> (exit <n>)` no stderr, e a lente segue para o próximo arquivo.
- **Caminho simples:**
  - **O que conta:** todo texto entre um par de crases na mesma linha, inclusive dentro de bloco cercado, que casa `/^[\w.\-]+(\/[\w.\-]+)+\.[A-Za-z0-9]+$/`.
  - **O que fica de fora:** o que começa com `~`, `/`, `.claude/` ou letra de drive (`/^[A-Za-z]:/`), e o que contém `<`, `*` ou `$`.
  - **Existência:** a linha literal `const existe = fs.existsSync(path.join(raiz, c)) || fs.existsSync(path.join(path.dirname(abs), c));`, onde `abs` é o caminho absoluto do arquivo que cita.
  - **Saída:** quando o caminho não existe, sai `quebrado <arquivo relativo com />:<linha> -> <c>`. Cada ocorrência conta, sem deduplicar.
- **Resumo do `CAMINHOS`:** `caminhos: <citados> citados, <quebrados> quebrados`. `citados` é o número de caminhos simples mais a soma dos `N`. `quebrados` é o número de linhas `quebrado` mais a soma dos `Y`.
- **Uso:** `--help` imprime o uso e sai com exit 0. Flag desconhecida imprime o uso no stderr e sai com exit 1.
- **Cabeçalho do arquivo:**
  - `#!/usr/bin/env node`;
  - uma linha dizendo o que mede;
  - a linha `Uso: node scripts/lente-icm.cjs [--raiz <dir>]`;
  - a fonte das faixas (`_core/CONVENTIONS.md:7-35` do RinDig/Interpretable-Context-Methodology).
- **Bateria:**
  - casos em `mktemp -d` com `trap` de limpeza, sem `python3`;
  - comentário sem citar outra bateria com extensão;
  - um caso por nome: "caminho simples inexistente sai como quebrado", "caminho que existe nao aparece", "ancora com linha fora sai linha-fora", "resumo conta simples e ancoras", "tamanho em ordem decrescente com camada e faixa", "cada secao abre com titulo e comando", "raiz dentro de .claude/worktrees ainda mede", "flag desconhecida sai 1";
  - o `tempos-baterias.json` ganha `"scripts/testa-lente-icm.sh": <segundos medidos>`.

### 2. A semear aponta para a lente, e a referência traz o método [tipo: docs]
atende: D1, D2, D3, D4, D5
arquivos: `skills/semear/SKILL.md`, `skills/semear/references/lente-icm.md`
depende de: 1, 5
mutacao: n/a
  motivo: só texto da skill e da referência; o comportamento medido é o do script, mutado na tarefa 1
pronto quando:
- **Regra da evidência (D2):** em `skills/semear/SKILL.md`, o parágrafo das linhas 100-101 vira exatamente:

  `**Toda proposta cita o registro que a origina, ou a medição que a sustenta** — id da observação, arquivo do relatório e data, ou o comando e a saída colados de uma medição deste repositório. Sem registro nem medição, não se propõe; boa prática genérica continua fora.`

  O parágrafo seguinte ("Isso não é formalidade...") fica. Na seção `## Fechar`, `**a evidência**\n(id ou arquivo)` vira `**a evidência**\n(id, arquivo ou medição)`. Prova: `grep -c "Sem registro, não se propõe" skills/semear/SKILL.md` imprime `0`, e `grep -c "id, arquivo ou medição" skills/semear/SKILL.md` imprime `1`.
- **Seção nova:** uma seção `## Lente ICM`, entre o fim de "### A sessão real" e "## O método", com até 12 linhas, sem contar o título. Ela diz:
  - que a lente roda só quando o dev chama `/semear`, sem hook (D1);
  - o comando `node scripts/lente-icm.cjs [--raiz <dir>]`, e que ele mede e não propõe (D3);
  - que cada proposta da lente cola o `comando:` e as linhas da medição (D2);
  - que o detalhe está em `references/lente-icm.md`.
- **`skills/semear/references/lente-icm.md`:**
  - **Abertura:** abre com o bloco `<!-- indice -->` ... `<!-- /indice -->` nas primeiras 100 linhas, com um item `- <título da seção>` por seção, na ordem do corpo.
  - **Seções, nesta ordem:**
    - "Para que serve";
    - "Caminhos citados";
    - "Tamanho por camada", com as faixas `300-800` e `200-500` e a estimativa `bytes/4`, idênticas às do script;
    - "Agente sem memória";
    - "O que ficou plantado", com "arquivo de roteamento não carrega conteúdo" e "fato não mora em dois arquivos", e o porquê do D4;
    - "Agente não vira pasta".
  - **"Agente sem memória" (D4c), passo a passo:**
    - só quando o dev pede;
    - até 3 perguntas "onde mora X" tiradas da documentação do repo;
    - um agente de leitura despachado sem a conversa, que responde e conta as leituras;
    - mais de 2 leituras numa pergunta vira medição para proposta.
  - **"Agente não vira pasta" (D5):** copia do design `docs/rainforest/design/2026-12-06-lente-icm-na-semear.md` as três citações das linhas 31-33 e os parágrafos das linhas 35 e 37, sem mudar as citações.
  - **Provas:**
    - os números das faixas na referência batem com a saída de `node scripts/lente-icm.cjs --raiz .`;
    - `node scripts/conferir-indice-referencias.cjs` sai com exit 0.
- **Tetos:** `bash scripts/testa-teto-skills.sh`, `bash hooks/testa-abertura-mod-config.sh`, `bash scripts/testa-plugin-codex.sh` e `bash scripts/testa-indice-referencias.sh` saem com exit 0, porque editar skill mexe nos três primeiros (memória `edicao-de-skill-roda-os-tres-tetos`) e a reference nova entra no quarto.

### 3. Primeiro caso: a lente no rainforest-mind [tipo: pesquisar]
atende: D6
arquivos: nenhum arquivo do repo (quem roda é a janela principal, não um executor; a saída vai para `<scratchpad da sessão>/lente-rainforest.txt`)
depende de: 1, 5
mutacao: n/a
  motivo: execução única sobre o repo real para levantar propostas; o comportamento do script é mutado na tarefa 1
pronto quando: com o worktree do fluxo como raiz, `node scripts/lente-icm.cjs --raiz .`:
- sai com exit 0 e imprime as seções `CAMINHOS` e `TAMANHO`;
- a contagem de linhas `L2` na seção `TAMANHO` é igual à do `git ls-files | grep -E '(^|/)(SKILL|CONTEXT)\.md$|/AGENTS\.md$' | wc -l`;
- não há linha `L0`, e isso é o esperado. O repositório não tem `CLAUDE.md` nem `AGENTS.md` na raiz. O núcleo de regras que o hook injeta na abertura não é arquivo do repositório, e a lente mede arquivos (D4b);
- cada linha `quebrado` e cada achado de âncora (`arquivo-ausente`, `linha-fora` e os outros) foi conferido na fonte, com `ls` ou lendo a linha citada, e é real. Achado que for falso positivo vira correção na tarefa 1, nunca uma proposta.

As propostas são julgamento, e quem as redige é a janela principal. Elas vão ao Luís numeradas, no formato da `semear`: o que impede, a medição colada, o mecanismo e como se saberia. O fluxo não aplica nenhuma, e as que ele não escolher são plantadas com gancho.

### 4. README, CHANGELOG e versão [tipo: docs]
atende: D3
arquivos: `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2
mutacao: n/a
  motivo: prosa e número de versão; o comportamento novo é mutado na tarefa 1
pronto quando:
- **README, tabela de scripts:** logo depois da linha do `scripts/conferir-ancoras.cjs` (hoje :270), entra a linha:

  ``| `scripts/lente-icm.cjs [--raiz <dir>]` | Lente ICM da `/semear`: mede os caminhos citados (simples e âncoras `arquivo:linha`) e o tamanho de cada `CLAUDE.md`, `AGENTS.md`, `SKILL.md` e `CONTEXT.md` contra as faixas do ICM. Mede e não propõe; exit **0** quando mediu, **1** em erro de uso |``.
- **README, linha da `/semear` (hoje :320):** a descrição vira `Propõe o que criar **neste** repo a partir do que ele já tropeçou e de como o contexto dele está organizado (lente ICM)`.
- **Versão:** `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` e o selo da linha 7 do README (o `2.25.0` do `src` e o do `alt`) vão para `2.26.0` (MINOR: entra coisa nova).
- **CHANGELOG:** o `CHANGELOG.md` ganha, acima da `## 2.25.0`, a entrada:

  ```
  ## 2.26.0 — 2026-12-06

  Novo: a `/semear` ganha a lente ICM.

  - **Lente ICM.** `scripts/lente-icm.cjs` mede os caminhos citados nos arquivos que orientam o agente e o tamanho de cada um contra as faixas do ICM (Interpretable Context Methodology). A `/semear` propõe a partir dessa medição, sem aplicar nada.
  - **Evidência por medição.** Proposta da `/semear` agora pode citar uma medição colada (comando e saída), além de observação ou relatório.
  ```
- **Provas:** `bash scripts/testa-versao.sh` sai com `falhou: 0`, e `node scripts/conferir-versao.cjs` sai com exit 0.

### 5. Ausente sem alvo no repo não é quebrado [tipo: implementar]
atende: D4, D6
arquivos: `scripts/lente-icm.cjs`, `scripts/testa-lente-icm.sh`
depende de: 1
busca:
- catalogo | listar --raiz scripts | reaproveito arquivosDe de scripts/lente-icm.cjs:53 para montar o índice de nomes
desfecho: estender
mutacao:
  arquivo: `scripts/lente-icm.cjs`
  de: `const movido = porNome.get(path.posix.basename(c));`
  para: `const movido = undefined;`
  bateria: `bash scripts/testa-lente-icm.sh`
  fixture: `testa-lente-icm.sh, caso "caminho simples inexistente sai como quebrado"`
prova: `bash -c 'd=$(mktemp -d); mkdir -p "$d/outro" "$d/skills/x"; echo a > "$d/outro/movido.md"; printf "%s\n" "ver \`docs/movido.md\`" > "$d/skills/x/SKILL.md"; out=$(node scripts/lente-icm.cjs --raiz "$d"); rm -rf "$d"; echo "$out" | grep -qF "quebrado skills/x/SKILL.md:1 -> docs/movido.md (existe em outro/movido.md)"'`
pronto quando: **emenda de 2026-12-06, vinda do primeiro caso (tarefa 3).**

**Por que existe.** A lente rodou no rainforest-mind (`node scripts/lente-icm.cjs --raiz .`, no commit `fae63085`) e deu 10 achados. Conferidos na fonte, só 1 é real: `skills/modo-dev/SKILL.md:74` cita `references/regra-10-runtime.md`, mas o arquivo mora em `skills/rainforest-mind/references/regra-10-runtime.md`. Os outros 9 são de dois tipos:
- **exemplo em prosa:** `util/helpers.js` e `src/math.js` no enxugar, `../lib/x.js` no plano, `ZXX01M99.prw` e `zfiscal01.prw` na arqueologia;
- **arquivo de outro repo:** `docs/rainforest/projeto.md` do alvo, na ponte, e `.rainforest/agentes.json` do repo do usuário, no setup.

O sinal que separa os dois é mecânico. O nome de arquivo do real existe em outro lugar do repo (`git ls-files | grep -c "/regra-10-runtime.md$"` dá 1). Os 9 não existem em lugar nenhum (0 para cada nome).

Com o repo de fixture da tarefa 1 acrescido de:
- `outro/movido.md`;
- o `CLAUDE.md` citando também `docs/movido.md` e `ZZ.prw#Fn`,

o resultado de `node scripts/lente-icm.cjs --raiz <fixture>` é:
- a seção `CAMINHOS` traz, nesta ordem, primeiro as linhas de quebrado (na ordem em que foram achadas) e depois as de sem-alvo:
  - `quebrado CLAUDE.md:<n> -> docs/movido.md (existe em outro/movido.md)`;
  - `linha-fora a/b.cjs:99 (em CLAUDE.md)`;
  - `sem-alvo CLAUDE.md:<n> -> docs/nao-existe.md`;
  - `sem-alvo ZZ.prw#Fn (em CLAUDE.md)`;
- termina com `caminhos: 5 citados, 2 quebrados, 2 sem alvo no repo`;
- `node scripts/lente-icm.cjs --raiz <pasta que não existe>` sai com exit 1, porque é erro de uso; hoje sai com 2.

No rainforest-mind, `node scripts/lente-icm.cjs --raiz .` passa a dar 1 quebrado (o do `modo-dev`) e 9 sem-alvo.

Forma exigida:
- **Índice de nomes:** `const porNome = new Map()`, montado uma vez com todos os arquivos que `arquivosDe()` devolve, chave `path.posix.basename(rel)`, valor o primeiro `rel` em ordem alfabética.
- **Caminho simples ausente:**
  - a linha literal `const movido = porNome.get(path.posix.basename(c));`;
  - com `movido`, sai `quebrado <rel>:<linha> -> <c> (existe em <movido>)` e conta em `quebrados`;
  - sem `movido`, sai `sem-alvo <rel>:<linha> -> <c>` e conta em `semAlvo`.
- **Âncora:** a linha com status `arquivo-ausente` vira `sem-alvo <resto da linha> (em <rel>)`. Ela conta em `semAlvo` e sai do `Y` (não conta em `quebrados`); o `N` continua contando em `citados`. O `conferir-ancoras` já procura pelo nome em todo o repo antes de dizer `arquivo-ausente`, então aqui não há busca nova. Os outros status (`linha-fora`, `ambiguo`, `fora-da-raiz`, `simbolo-ausente`) continuam como quebrado.
- **Saída da seção:** guarda duas listas, `linhasQuebradas` e `linhasSemAlvo`, e imprime a primeira e depois a segunda.
- **Resumo:** `caminhos: <citados> citados, <quebrados> quebrados, <semAlvo> sem alvo no repo`.
- **Raiz inválida:** `--raiz` que não é pasta sai com exit 1, não 2.
- **Bateria:**
  - o caso "caminho simples inexistente sai como quebrado" passa a afirmar a linha `quebrado ... (existe em outro/movido.md)`;
  - "resumo conta simples e ancoras" passa a afirmar o resumo novo;
  - entram os casos "nome sem alvo no repo sai como sem-alvo", "ancora de arquivo ausente sai como sem-alvo" e "raiz que nao existe sai 1";
  - a mutação da tarefa 1 (`const existe = true;`) continua deixando a bateria vermelha.

### 6. Achados da revisão, rodada 1 [tipo: implementar]
atende: D4
arquivos: `scripts/lente-icm.cjs`, `scripts/testa-lente-icm.sh`, `skills/semear/references/lente-icm.md`
depende de: 2, 5
busca:
- catalogo | pulado: casos de bateria, uma regex e texto da referência, sem função nova
desfecho: estender
mutacao:
  arquivo: `scripts/lente-icm.cjs`
  de: `const existe = fs.existsSync(path.join(raiz, c)) || fs.existsSync(path.join(path.dirname(abs), c));`
  para: `const existe = fs.existsSync(path.join(raiz, c));`
  bateria: `bash scripts/testa-lente-icm.sh`
  fixture: `testa-lente-icm.sh, caso "citacao relativa ao arquivo que cita existe"`
prova-na-base: verde — a base do fluxo não tem lente-icm.cjs; os casos novos só fazem sentido sobre o código das tarefas 1 e 5
pronto quando: emenda de 2026-12-06, com os achados da revisão rodada 1 (`VEREDITO: ok`, dois médios e cinco baixos). Cada item abaixo vem com a prova ao lado.

1. **[media 1] Citação relativa ao arquivo que cita.** A bateria ganha o caso "citacao relativa ao arquivo que cita existe".
   - Fixture: `skills/x/SKILL.md` cita `references/ok.md`, e `skills/x/references/ok.md` existe; nada com esse caminho na raiz.
   - A saída não traz linha para `references/ok.md`.
   - A mutação acima, que tira a alternativa do `dirname`, deixa esse caso vermelho.
2. **[media 2] Worktree aninhado não é medido.** A bateria ganha o caso "worktree aninhado sob a raiz nao e medido".
   - Fixture: sob a raiz, `.claude/worktrees/w/skills/y/SKILL.md`, `node_modules/p/SKILL.md` e `.git/SKILL.md`.
   - Nenhum dos três aparece na seção `TAMANHO`.
   - Com `ignorado` devolvendo `false` sempre (`function ignorado(rel) {` seguido de `return false;`), esse caso fica vermelho. A integração confere essa segunda mutação à mão, com `conferir-mutacao.cjs`.
3. **[baixa 3] Cobertura que faltava.** Mais três casos na bateria:
   - "citacao excluida nao e medida": `~/x/y.md`, `/abs/y.md`, `.claude/z/y.md` e `<p>/y.md` citados e ausentes não aparecem e não contam em `citados`;
   - "situacao abaixo": um `SKILL.md` de 400 bytes sai `100	L2	200-500	abaixo	...`;
   - "agents e context entram com a camada certa": `AGENTS.md` na raiz sai `L0`, e `CONTEXT.md` e `sub/AGENTS.md` saem `L2`.
4. **[baixa 4] Span de crase dupla.**
   - **Forma:** `RE_CRASES` passa a casar uma sequência de uma ou mais crases e fecha na sequência de mesmo tamanho: `` /(`+)([^`]+?)\1(?!`)/g ``, com o caminho em `m[2]`.
   - **Prova:** com a linha ``ver ``dup`` `docs/falta3.md` `` num arquivo medido, a saída traz `docs/falta3.md` (como `sem-alvo`). Na bateria, isso é o caso "span de crase dupla nao esconde a citacao seguinte".
   - **Limite:** a crase solta continua pareando com a próxima, como no markdown. Isso fica escrito na referência como limite.
5. **[baixa 5, 6 e 7] Texto da referência.** Em `skills/semear/references/lente-icm.md`:
   - **Âncora errada:** o item de `linha-fora`, `ambiguo`, `fora-da-raiz` e `simbolo-ausente` passa a dizer que saem com o próprio status e contam em `quebrados`.
   - **Âncora ausente:** entra que a âncora `arquivo-ausente` do `conferir-ancoras` sai como `sem-alvo`.
   - **Seção "Limites" (nova), com três itens:**
     - nome de arquivo comum (como `index.md`) pode fazer um exemplo sair `quebrado`, e o `existe em` mostra só o primeiro achado em ordem alfabética;
     - caminho com `..` é conferido como escrito e pode apontar para fora do repo;
     - crase solta pareia com a próxima, como no markdown.
   - **Índice:** o bloco `<!-- indice -->` ganha o item "Limites", e `node scripts/conferir-indice-referencias.cjs` sai com exit 0.

Provas finais:
- `bash scripts/testa-lente-icm.sh` com exit 0 e os 17 casos (11 de antes e os 6 desta tarefa);
- no rainforest-mind, `node scripts/lente-icm.cjs --raiz .` continua dando `1 quebrados, 9 sem alvo no repo`;
- `bash scripts/testa-teto-skills.sh`, `bash scripts/testa-indice-referencias.sh` e `bash scripts/testa-plugin-codex.sh` com exit 0.
