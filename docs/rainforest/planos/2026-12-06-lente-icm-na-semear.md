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
- a seção `CAMINHOS` traz a linha `quebrado CLAUDE.md:<n> -> docs/nao-existe.md`, com `<n>` a linha real da citação, e uma linha `linha-fora` para `a/b.cjs:99`. Não traz nenhuma linha para `docs/existe.md`;
- a seção `TAMANHO` traz, nesta ordem, `1000	L0	300-800	acima	CLAUDE.md` e `300	L2	200-500	dentro	skills/x/SKILL.md`;
- cada seção abre com uma linha `comando: <comando que reproduz a medição>`. Pela regra do D2, a medição só vale colada junto do comando que a reproduz, e a pessoa que lê a proposta precisa desse comando para conferir.

Sem `--raiz`, mede o cwd. Com flag desconhecida, imprime o uso e sai com exit 1.

Provado pelos casos da bateria e pela execução real da tarefa 3.

Forma exigida:
- **Arquivos medidos**, procurados recursivamente sob a raiz, ignorando `.git`, `node_modules` e `.claude/worktrees`:
  - `CLAUDE.md` e `AGENTS.md` da raiz são camada `L0`, faixa `300-800`;
  - todo `SKILL.md` e `CONTEXT.md` é camada `L2`, faixa `200-500`;
  - `AGENTS.md` fora da raiz também é `L2`.
- **Tokens:** `Math.round(bytes / 4)`. A seção `TAMANHO` declara na segunda linha `estimativa: bytes/4, não contagem de tokenizer`.
- **Situação:** `acima` se tokens > teto da faixa, `abaixo` se < piso, `dentro` caso contrário. Linhas em ordem decrescente de tokens, separadas por tabulação: `<tokens>\t<camada>\t<faixa>\t<situação>\t<caminho relativo com />`. Não há veredito de passou ou falhou (D4b).
- **Citação com linha ou símbolo:** para cada arquivo medido, roda `node <dir do script>/conferir-ancoras.cjs <arquivo> --repo <raiz>` por `spawnSync`, com `windowsHide: true`. Toda linha de saída que não começa com `ok ` nem com o resumo `N âncoras:` vira `<status> <rótulo> (em <arquivo relativo>)`.
- **Caminho simples:** é o texto entre crases que casa `/^[\w.\-]+(\/[\w.\-]+)+\.[A-Za-z0-9]+$/`. Ficam de fora os que começam com `~`, `/`, `.claude/` ou letra de drive, e os que contêm `<`, `*` ou `$`.
  - **Existência:** a linha literal `const existe = fs.existsSync(path.join(raiz, c)) || fs.existsSync(path.join(path.dirname(abs), c));`, onde `abs` é o caminho absoluto do arquivo que cita.
  - **Saída:** quando o caminho não existe, sai `quebrado <arquivo relativo>:<linha> -> <c>`.
- **Resumo:** a seção `CAMINHOS` termina com `caminhos: <citados> citados, <quebrados> quebrados`. O número de citados soma os caminhos simples e as âncoras.
- **Cabeçalho do arquivo:** `#!/usr/bin/env node`, uma linha dizendo o que mede, a linha `Uso:` e a fonte das faixas (`_core/CONVENTIONS.md:7-35` do RinDig/Interpretable-Context-Methodology).
- **Bateria:**
  - casos em `mktemp -d` com `trap` de limpeza, sem `python3`;
  - comentário sem citar outra bateria com extensão;
  - `windowsHide` em todo spawn;
  - casos com estes nomes: "caminho simples inexistente sai como quebrado", "caminho que existe nao aparece", "ancora com linha fora sai linha-fora", "tamanho em ordem decrescente com camada e faixa", "cada secao abre com comando", "flag desconhecida sai 1";
  - o `tempos-baterias.json` ganha `"scripts/testa-lente-icm.sh": <segundos medidos>`.

### 2. A semear aponta para a lente, e a referência traz o método [tipo: docs]
atende: D1, D2, D3, D4, D5
arquivos: `skills/semear/SKILL.md`, `skills/semear/references/lente-icm.md`
depende de: 1
mutacao: n/a
  motivo: só texto da skill e da referência; o comportamento medido é o do script, mutado na tarefa 1
pronto quando:
- **Regra da evidência:** em `skills/semear/SKILL.md`, a seção "A regra que sustenta a skill" passa a dizer que toda proposta cita o registro que a origina **ou** a medição colada (comando e saída) que a sustenta, e que boa prática genérica continua fora (D2). Prova: a frase antiga "Sem registro, não se propõe." não existe mais (`grep -c "Sem registro, não se propõe" skills/semear/SKILL.md` imprime `0`).
- **Seção nova:** uma seção `## Lente ICM`, entre "### A sessão real" e "## O método", com no máximo 12 linhas. Ela diz:
  - que a lente roda só quando o dev chama `/semear`, sem hook (D1);
  - o comando `node scripts/lente-icm.cjs [--raiz <dir>]` e que ele mede e não propõe (D3);
  - que o detalhe está em `references/lente-icm.md`.
- **`skills/semear/references/lente-icm.md`:**
  - as três checagens do D4 e as duas plantadas, com o porquê;
  - as faixas `300-800` e `200-500` e a estimativa `bytes/4`, idênticas às do script. Prova: os números da referência batem com a saída de `node scripts/lente-icm.cjs --raiz .`;
  - o procedimento do teste do agente sem memória (D4c): até 3 perguntas tiradas da documentação do repo, agente de leitura sem a conversa, contagem de leituras, e mais de 2 leituras vira medição;
  - o limite do D5 com as três citações da palestra e o porquê, copiados do design.
- **Tetos:** `bash scripts/testa-teto-skills.sh`, `bash hooks/testa-abertura-mod-config.sh` e `bash scripts/testa-plugin-codex.sh` saem com exit 0, porque editar skill mexe nos três (memória `edicao-de-skill-roda-os-tres-tetos`).

### 3. Primeiro caso: a lente no rainforest-mind [tipo: pesquisar]
atende: D6
arquivos: nenhum arquivo do repo (a saída vai para o scratchpad da sessão; quem roda é a janela principal)
depende de: 1
mutacao: n/a
  motivo: execução única sobre o repo real para levantar propostas; o comportamento do script é mutado na tarefa 1
pronto quando: com o worktree do fluxo como raiz, `node scripts/lente-icm.cjs --raiz .`:
- sai com exit 0 e imprime as seções `CAMINHOS` e `TAMANHO`;
- a contagem de linhas `L2` na seção `TAMANHO` é igual à de `SKILL.md`, `CONTEXT.md` e `AGENTS.md` fora da raiz que o `git ls-files` lista. Prova: `git ls-files | grep -E '(^|/)(SKILL|CONTEXT)\.md$|/AGENTS\.md$' | grep -v '^\.claude/worktrees/' | wc -l`;
- cada linha `quebrado` foi conferida por `ls` e o caminho não existe mesmo. Linha que for falso positivo vira correção na tarefa 1, nunca uma proposta.

As propostas que saírem da medição vão ao Luís numeradas, no formato da `semear` (o que impede, a medição, o mecanismo, como se saberia). O fluxo não aplica nenhuma, e as que ele não escolher são plantadas com gancho.

### 4. README, CHANGELOG e versão [tipo: docs]
atende: D3
arquivos: `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2
mutacao: n/a
  motivo: prosa e número de versão; o comportamento novo é mutado na tarefa 1
pronto quando:
- **README, tabela de scripts:** ganha, logo depois da linha do `scripts/conferir-ancoras.cjs`, a linha do `scripts/lente-icm.cjs [--raiz <dir>]`. Ela diz que o script mede caminhos citados (simples e âncoras) e o tamanho por camada contra as faixas do ICM, que sai com exit 0 quando mede e exit 1 em erro de uso, e que quem propõe é a `/semear`.
- **README, linha da `/semear` (hoje :320):** passa a dizer "a partir do que ele já tropeçou e de como o contexto dele está organizado (lente ICM)".
- **Versão:** `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` e o selo da linha 7 do README vão para `2.26.0` (MINOR: entra coisa nova). O `CHANGELOG.md` ganha a entrada `## 2.26.0 — 2026-12-06` no topo, no formato da 2.25.0.
- **Provas:** `bash scripts/testa-versao.sh` sai com `falhou: 0`, e `node scripts/conferir-versao.cjs` sai com exit 0.
