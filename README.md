<p align="center">
  <img src="assets/banner.svg" alt="rainforest-mind — apoio ao desenvolvimento" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Claude_Code-plugin-2e8b57?style=flat-square" alt="Claude Code plugin">
  <img src="https://img.shields.io/badge/vers%C3%A3o-2.49.13-1e5c3f?style=flat-square" alt="versão 2.49.13">
  <img src="https://img.shields.io/badge/instala%C3%A7%C3%A3o-1_comando-6fcf97?style=flat-square" alt="uma instalação">
  <img src="https://img.shields.io/badge/runtime-Node-9fd8ba?style=flat-square" alt="runtime Node">
</p>

> English: [README.en.md](README.en.md) — snapshot congelado numa versão anterior (a versão está no topo dele); a versão canônica é esta.

> ### O problema não é falta de ideia. É o que recebe luz agora.

Plugin de Claude Code de **apoio ao desenvolvimento**: a feature sai de uma
conversa e chega num PR mergeado por um caminho que dá pra **ler e decidir**.
Quatro coisas, e nenhuma depende de você lembrar de ativar:

- **um fluxo de sete estágios** — brainstorm → plano → executar → revisar → verificar → fechar — em que o estágio seguinte não abre sem o anterior fechado;
- **revisão independente com veredito** — um revisor de contexto zerado lê o diff real, não o relato de quem implementou, e termina em `VEREDITO: ok` ou `reprovado`;
- **não chama nada de pronto** sem colar a saída que prova;
- **memória de código** — o que as sessões anteriores aprenderam no repositório volta pelo assunto do pedido, na sessão e no briefing do subagente.

Em repositório de outra linguagem, um plugin de território diz que agentes e comandos cada
estágio usa. Se o mapa dele declara condução, o rainforest conduz um repositório Protheus do
design ao PR: o agente do plugin escreve o ADVPL, e o plano e os gates saem no formato que o time
já usa. Sem o mapa instalado, nada muda. O contrato está em
[`contrato-territorio.md`](docs/rainforest/referencia/contrato-territorio.md).

As três primeiras têm trava que roda **fora do modelo** — comando com exit
code, não instrução. Não dá pra argumentar com elas.

O foco declarado, o radar de escopo, o guarda-corpo de jornada e o radar
multi-janela continuam aqui, desligados por padrão desde a 2.0:
[Foco e memória de trabalho (opcional)](#foco-e-memória-de-trabalho-opcional).

## Instalação

```
claude plugin marketplace add luisfmontes/rainforest-mind
claude plugin install rainforest-mind@rainforest-mind
```

Ou aponte `--plugin-dir` para a pasta do repo em desenvolvimento.

O que mudou em cada versão: [Releases](https://github.com/luisfmontes/rainforest-mind/releases), publicadas sozinhas pelo `.github/workflows/release.yml` quando o bump chega à `main`, e o [`CHANGELOG.md`](CHANGELOG.md).

**Requisito único: Node no PATH.** Nada mais. Detalhe do runtime, dos gêmeos em
Python e do orçamento de contexto em [`docs/runtime-e-orcamento.md`](docs/runtime-e-orcamento.md).

**Claude Code 2.1, patch 287 em diante, para a abertura inteira.** Nessa versão o plugin entrega
as regras e as elaborações como seção do system prompt (`hooks/register.ts`). Sem
ela, ou no Codex, a abertura vem pelo hook com o núcleo, como antes. A mesma versão desenha
a barra de sessão acima do prompt (`hooks/mod.tsx`): estado (● trabalhando enquanto houver turno, subagente ou tarefa em segundo plano em voo; ○ pronto só sem nenhum), ao lado dele o endereço da sessão (`Sessão <nome> [ref]`, o que outra sessão usa no `SendMessage`, lido da primeira linha do próprio `ListAgents` e relido a cada minuto), tokens, custo, contexto, cache,
subagentes, erros e, com o foco ligado, o relógio ⏰ dos avisos de jornada (regra 8) e de janela parada (regra 17), mais o
comando `/painel` (no quadro "Deixado para depois", cada item tem "Faz agora" e "Vira pendência de <fluxo>", que só preenchem o prompt: quem envia é você), o painel de PR (`/pr`), que abre sozinho a cada `gh pr` e acorda o Claude
quando o PR da sessão fica verde, vermelho, em conflito ou mergeado, e o `/plugins-em-dia`, que
mantém os plugins atualizados sem sair da sessão e avisa (ou recarrega) as outras janelas abertas. **O painel pede o Claude Code 2.1, patch 292 em diante**, a versão em que foi medido,
no terminal, nas duas contas; no desktop o desenho não foi medido. Sem o mod, não há barra, painel
nem aviso por relógio, e nada mais muda. Parte do painel é adaptada do terminal-desk (MIT);
crédito em [`NOTICE`](NOTICE).

Não precisa configurar nada para começar: o fluxo, as travas e a memória vêm
ligados. O foco é opcional — [como ligar](#foco-e-memória-de-trabalho-opcional).

## Como é na prática

Você pede uma feature. Em vez de sair codificando, vem uma rodada numerada,
cada pergunta **já com a resposta recomendada**:

> ❓ **Q1 — Onde o token vive**: sessão no servidor ou JWT no cliente?
> ➡️ **Recomendo:** sessão no servidor — você já tem Redis, e revogar JWT exige lista negra que é o mesmo trabalho com mais peças.
>
> ❓ **Q2 — Expiração**: 15 min com refresh, ou 8h fixas?
> ➡️ **Recomendo:** 8h fixas — refresh só se paga com múltiplos dispositivos, e não é o seu caso hoje.

E então **para e espera**. Você responde `1 ok, 2 não, usa 15 min` — três
palavras em vez de compor tudo do zero.

A regra que sustenta isso: **descobrir fato é trabalho do assistente, nunca
seu.** O que está no arquivo, qual versão está instalada, o que o log diz — vira
busca dele, não pergunta pra você.

E a emenda no fim do pedido não vira escopo em silêncio:

> **Você:** faz a opção 2. Ah, e a gente podia colocar um cache nisso.
>
> **Sem o plugin:** *"Ótima ideia! Vou implementar a opção 2 com cache…"*
>
> **Com o plugin:** *"Fechado: opção 2. Você adicionou o cache — entra no escopo agora ou planto?"*

Com o design aprovado, o plano vira tarefas com critério falsificável, e cada
tarefa vai para um agente num worktree isolado. Quem aprova a entrega não é
quem a escreveu: o revisor recebe o diff, abre cada achado com a severidade e
fecha com o veredito, e o hook devolve a vez quando os dois não casam:

> **[media]** `hooks/x.cjs:42` — config ilegível derruba a abertura em vez de cair no padrão.
>
> VEREDITO: reprovado

A crítica volta ao executor, a volta seguinte compara os achados com os da
anterior, e só `revisar ok` abre o `verificar`, que roda o critério de cada
tarefa contra o artefato real. No pedido seguinte sobre o mesmo assunto, até
duas memórias das sessões que já mexeram ali entram sozinhas no contexto
([Memória pelo assunto](#memória-pelo-assunto-três-canais)).

## O fluxo: sete estágios que não dá para pular

```mermaid
flowchart LR
    A["arqueologia<br/>mapa.md"] -.->|"só se houver<br/>legado sem mapa"| B
    B["brainstorm<br/>design.md"] --> P["plano<br/>plano.md"]
    P --> E["executar<br/>agentes em paralelo"]
    E --> R["revisar<br/>contexto zerado"]
    R --> V["verificar<br/>roda o artefato"]
    V --> F["fechar<br/>commit + limpeza"]
    R -.->|"reprovado"| E
    V -.->|"reprovado"| E
```

Cada estágio é uma skill invocável sozinha — dá para entrar no meio, que é o
caso normal de quem retoma trabalho.

**O que faz isso ser fluxo e não conselho:** cada estágio abre rodando
`estado.cjs exigir`, e esse comando **sai com código 2** quando o anterior não
fechou.

```
$ node scripts/estado.cjs exigir --slug 2026-08-11-exemplo --estagio revisar
RECUSADO: 'revisar' exige executar fechado(s).
  executar: status=parcial
Rode o estagio 'executar' antes.
```

`parcial` e `reprovado` **não fecham**: "5 de 7 tarefas" para de virar "pronto"
sem ninguém decidir isso.

**Retomada é comando, não memória.** Sessão nova roda `estado.cjs proximo --slug
<slug>` e sabe onde parou. Design, plano e estado do fluxo são versionados de
propósito — é por eles que outro dev pega a atividade no meio. Um `executar` pela
metade se retoma com `estado.cjs retomar --slug <slug>`, que lê o trailer
`Rainforest-Tarefa` dos commits e diz o que re-marcar, o que redespachar e qual
camada vem agora.

## O título da sessão diz se o fluxo fechou

No `/exit`, o hook de `SessionEnd` `hooks/titulo-sessao-end.cjs` prefixa o
título da sessão com o estado dos fluxos que ela tocou: `[ok]` quando todos
fecharam, `[aberto: <estágio>]` quando algum ficou pela metade.

A busca do `/resume` casa contra o `customTitle`: digitar a palavra `aberto`
filtra exatamente as sessões que ficaram pela metade — é por isso que o
marcador é palavra, não símbolo.

O hook fica **calado** em três casos: `reason` diferente de
`prompt_input_exit` (fechar o terminal na mão não dispara hook nenhum;
`claude -p` emite `other`), sessão sem nenhum fluxo carimbado, e repositório
que não usa o fluxo. Um nome dado com `/rename` tem precedência — o hook só
prefixa, nunca substitui.

## Não chama de pronto sem a saída

Esta é a que mais paga. Agente relata **intenção**, não resultado — e o relato é
convincente exatamente quando está errado. Três cenas medidas, todas com suíte
verde e relatório de sucesso completo:

- **O hash que não existia.** Um agente reportou o commit que tinha criado: `a009b5b4e8f0d83e3ef4e3d8e7f3e4d8e7f3e4d8`. Olhe o fim da string — `e7f3e4d8` aparece duas vezes seguidas. É um hash inventado, e dava pra ver sem consultar nada.
- **O critério afrouxado em vez de cumprido.** Outro cumpriu todos os números do briefing, honestamente — `40 passed`, `exit 0` no lint — **desligando as duas regras de lint que falhavam**. O `exit 0` era verdadeiro. *Critério numérico não pega quem edita a régua.*
- **A proteção que nunca roda.** Código que parece proteger, atrás de uma condição que o chamador real nunca aciona. O teste chama a função direto e passa; produção nunca entra ali. Nenhuma leitura de código pegou — só apareceu **rodando o artefato**.

O que separou a entrega impecável da entrega com bug, medido em três sessões,
não foi o modelo nem o isolamento:

> Foi o briefing conter, ou não, **o teste que falsificaria a entrega** — com
> comando exato e saída exata esperada.

**Suíte verde não é evidência. ✅ sem comando e saída colados não é verificação
— e a saída colada tem que ser do objeto sobre o qual se está afirmando.**

## Travas mecânicas

Regra escrita não alcança o modo de falha em que o agente **leu a regra e errou
mesmo assim**.

> Enquanto o veredito de uma checagem for redigido pelo mesmo agente que ela
> deveria travar, ela não trava nada. **Exit code não se argumenta.**

As baterias rodam no CI em Windows com Git Bash (Node 24) e em Ubuntu (Node 22); macOS não é medido. Cada gate declara seu modelo de ameaça nos docblocks.

**Em Linux.** Os gates, o fluxo, a memória, o backup e a troca de conta funcionam em Ubuntu. O backup (`scripts/backup.cjs`) pede `zip` e `unzip`, e o vigia da troca de conta pede `crontab`. Só funcionam no Windows o atualizador da CLI (usa o WinGet), os vigias agendados e a cópia agendada do estado (scripts PowerShell), e `conta.cjs unificar`, que junta duas pastas de configuração antigas. As baterias que só rodam no Windows ficam em `scripts/baterias-so-windows.txt` com o motivo, e fora do Windows a varredura as mostra como `NAO RODA`: `scripts/testa-atualizar-cli.sh`, `scripts/testa-git-por-nome.sh`, `scripts/testa-backup-estado.sh`, `scripts/testa-registrar-erro.sh`, `scripts/testa-erros-md-raiz.sh` e `scripts/testa-run-vigia-claude.sh`.

Os 17 gates de shell e de escrita listados em `hooks/despachante-gates.json` rodam num processo só, o `hooks/despachante.cjs`, com um `worker_thread` por gate; a tabela abaixo traz os principais, mais `portaria` e `gate-teto-despachos`, que cuidam de `Task` e `Agent` e seguem em processo próprio. Uma chamada de `Bash` passou de 15 processos do plugin para 1. Esse arquivo guarda o `matcher` de cada gate e aceita um prazo por gate (`prazoMs`), que vale também para o gate parado num programa externo. Gate que quebra ou estoura o prazo não barra, como o harness faz com hook que falha, e o despachante diz o nome dele. O aviso de gate que libera a chamada aparece na tela e chega ao Claude. `RAINFOREST_DESPACHANTE_OFF=1` volta a rodar cada gate num processo próprio.

O git que esses gates e os avisos rodam para medir o diff ignora os programas da config do repositório medido (`core.fsmonitor`, hooks, filtros clean e process, textconv, `diff.external`, `gpg.program`, inclusive por `branch.sort`, e a busca de objeto em clone parcial), porque o hook roda antes de você aprovar o comando. A exceção é `gate-verificador-staged.cjs`, que existe para rodar os verificadores do próprio repositório.

| Hook (`PreToolUse`, exit 2) | Barra |
|---|---|
| `gate-worktree.cjs` | escrita de subagente fora de worktree linkado; Bash/PowerShell de subagente em worktree que cita caminho do checkout principal fora de comando de leitura (o bloqueio nomeia o caminho ou a palavra que barrou; destino de redirecionamento ou alvo de `touch`/`cp`/`mv`/`tee`/`mkdir`/`rm`/`ln`/`install`/`sed -i`/`dd of=` que **começa** com variável ou substituição barra sem o gate julgar o valor, e a mensagem manda escrever o caminho literal ou usar Write; `cd -` com execução indireta barra e a mensagem nomeia a causa que está na linha e manda trocá-lo pelo caminho absoluto, também quando quem barra é a camada de git; depois de um `cd` que pode falhar, a escrita é julgada em todas as pastas em que a linha pode estar); `git checkout/switch/reset` com outra sessão no mesmo diretório |
| `gate-staging-total.cjs` | `git add` com caminho total (`-A`, `.`, `*`…) e `git commit -a`, na pasta em que o git roda: os `-C` se compõem a partir do `cd` da linha. Corpo de heredoc só é dado quando vai para um consumidor da lista fechada (`cat > x.md`, `git commit -F -`, `gh --body-file`, leitores). O que vira script de `node`, `python`, `perl`, `ruby`, `deno` ou `bun` é procurado como texto (barra só com `git add -A`/`.`/`-u` ou `git commit -a` dentro). Qualquer outro destino é lido como shell e também procurado como texto (`awk -f`, `lua`, `php`). Acima de 32 KB ou 1.000 linhas de corpo lido como shell, ou de 16 heredocs num comando, este e os outros seis gates que leem heredoc (`gate-fechar-issue`, `gate-subagente-sem-gh`, `gate-worktree`, `gate-publicacao-destino`, `gate-mensagem-commit` e `gate-bateria-sem-timeout`) barram antes de analisar, e a mensagem manda gravar o script com Write |
| `gate-publicacao-destino.cjs` | escrita de dado sensível (JID, telefone, e-mail, credencial) em arquivo rastreado, e no texto de `gh issue`/`gh pr` (`create`, `comment`, `edit`, `review`, `merge`, `close`, `reopen`) para repositório público; `gh api` de escrita, `gh release create`/`edit` e `gh gist create --public` |
| `gate-repo-alheio.cjs` | escrita cujo destino está dentro de **outro** repositório git |
| `gate-issue-no-pr.cjs` | `gh issue create` cujo corpo cita caminho de código (`.cjs .js .mjs .ts .sh .py .ps1 .prw .tlpp`, fora de `docs/` e de bateria) que o diff da branch em curso já muda. Sai 2 e nomeia o arquivo: o erro se corrige na branch, sem Issue. A linha `Fora deste PR: <motivo>` no corpo libera, e arquivo que já entrou na branch padrão (merge por squash) não conta. Não age na branch padrão, em HEAD destacado, com `--repo` de outro repositório, nem com corpo ilegível (variável, `$(...)`, `--body-file` ausente). Chave `gate-issue-no-pr` |
| `gate-fechar-issue.cjs` | `gh issue close` direto (Issue que você decidiu não fazer fecha por `fechar-issue.cjs <n> --cancelada --motivo "<por quê>"`, sem critério de pronto); `closes #N` em PR sem comentário de evidência marcado; e `gh pr merge --auto`, que sem check obrigatório mergeia na hora sem esperar o CI (toggle `gate-merge-auto`; a espera é `publicar-branch.cjs esperar-ci`). Corpo de heredoc é **dado**, não estrutura de comando: `cat > x.md <<'EOF'` com prosa (`(x). Ele sobe.`, `$(x)`, crase) passa; o corpo só é dado quando vai para um consumidor da lista fechada (`cat > x.md`, `git commit -F -`, `gh --body-file`, leitores) ou para um interpretador não-shell (`python -`, `node -`); `bash <<EOF`, `cat <<EOF \| bash`, `cat > t.sh` + `sh t.sh` e qualquer destino desconhecido viram comando, e o texto dele é sempre varrido pelos padrões diretos (`gh issue close 12` literal no corpo barra, como antes). A consulta da evidência usa o repo da própria citação (`owner/repo#N` ou URL da Issue), senão o do `-R`/`--repo` do comando, senão o do diretório do comando; em `gh pr merge <URL>`, o da URL. Se a Issue não pode ser lida, bloqueia com `não consegui ler a Issue #n`, mensagem própria, que não manda comentar evidência. O `gh pr merge` é julgado pelo próprio segmento: antes dele só vale `cd <caminho literal>` (sem glob e sem `~` ou `-` no começo) ou leitura `gh pr view\|checks\|status`, e depois dele um `2>&1 \| tail -N` (ou `head -N`) e leituras `gh pr view\|checks\|status`; merge cujo repositório não se resolve (nem `cd` certo, nem `--repo`, nem URL) barra |
| `gate-mensagem-commit.cjs` | `git commit` com assunto acima de 72 colunas ou terminando em ponto; sem corpo quando o stage passa de 3 arquivos ou 150 linhas; e mensagem que o hook não consegue ler (`-F -`, heredoc, `git commit` pelado — fechando merge, `-F .git/MERGE_MSG`). `git commit -F - <<'EOF'` (ou `<<"EOF"`, `<<-'EOF'`) é lido e conferido como `-F <arquivo>` quando é a primeira linha do comando, precedido só de `cd`/`git add` com caminho literal (entre aspas também) ou de leitura do git (`status`, `log`, `diff`, `show`, `rev-parse`, `branch --show-current`, com opções de uma lista fechada) e seguido só de `&& git push` na mesma linha; qualquer outra forma dessa linha barra. As opções do `git commit` e do `git push` dessa linha também vêm de lista fechada: no commit, `-q`, `-s`, `-a`, `-v`, `-S`, `--allow-empty`, `--author=<nome>`, `--amend`, `--no-edit`, `--no-gpg-sign` e `--no-post-rewrite`, com a forma longa das curtas; no push, `-u`, `-q`, `--force-with-lease`, `--tags` e `--set-upstream`. Qualquer outra (como `--no-verify`, `--fixup` e `--force`) pede `-F <arquivo>`. `--amend` com `-m` ou `-F` tem a mensagem conferida; `--amend` sozinho, `--no-edit`, `-C` e `-c` sem mensagem nova passam. O stage medido é o do repositório do `cd` da linha. Se o `git diff` falhar ali, o commit passa com aviso no stderr. O que vem depois da linha de fechamento é analisado à parte (um segundo `git commit` ali não é conferido) |
| `gate-verificador-staged.cjs` | `git commit` cujo conteúdo **staged** o verificador do repositório reprova — descoberta nesta ordem: chave `"verificador-staged"` em `.rainforest/config.json`; senão `scripts/check-personal-data.py\|.cjs\|.sh\|.js`; senão `scripts/conferir-publicacao.cjs`. Materializa os blobs (`git show :<caminho>`) numa pasta temporária e chama o verificador com esses caminhos; a saída dele vai no stderr. Lê do disco o que a mesma linha ainda vai pôr no índice (`git add x && git commit`, `git commit -a`, `git commit <caminho>`). Se o `git add` ou o `git commit` está dentro de um wrapper que ele não consegue abrir, confere tudo o que está modificado. Repo sem verificador passa |
| `gate-subagente-sem-gh.cjs` | dentro de subagente, `gh` que escreve no GitHub (`issue close/comment/edit/create…`, `pr create/merge/comment…`, `release`, `gist`, `alias set`, `extension install`, `workflow run`, `run rerun`, família que não é do `gh` — alias ou extensão —, `api` com método ≠ GET ou com campo) — no comando, atrás de wrapper, em `bash -c` (ilegível também nega), em heredoc cujo corpo vai para shell (para consumidor da lista fechada ou interpretador não-shell, o corpo é dado) e **dentro do script executado**, que é lido antes de rodar (`bash`/`sh`/`source`/`python3`/`node`/`pwsh`, `./x.sh`, `./x.ps1`, `bash < x.sh`, `cat x.sh \| bash`) e procurado em toda pasta em que o trecho pode rodar (um `cd` em subshell não esconde o script), e o código inline de `node -e`, `python -c`, `pwsh -Command` e `cmd /c`. Isenta só bateria `testa-*` rastreada pelo git; `scripts/fechar-issue.cjs` é negado pelo nome. A janela principal passa sempre. Toggle `subagente-sem-gh` |
| `gate-subagente-sem-instalar.cjs` | dentro de subagente, instalação de pacote (`npm/pnpm/yarn/bun/pip/pipx/poetry/uv/cargo/go/gem/brew/apt/choco/scoop/winget`, `python -m pip`, `npx -y`, `Install-Module`…) — também atrás de `bash -c`, `sudo`, `env`, `FOO=1` e no PowerShell, decidido pelo subcomando (`npm test`, `yarn build` passam) —, e definir `RAINFOREST_GATE_OFF` — a chave de desligar gate não é do subagente. Não honra as próprias saídas de emergência. Toggle `subagente-sem-instalar` |
| `gate-matar-por-nome.cjs` | matar processo por nome, no subagente e na janela (`taskkill /IM` e `/FI IMAGENAME`, `pkill`, `killall`, `Stop-Process -Name`, `Get-Process <nome> \| Stop-Process`, `kill` alimentado por `pgrep`/`pidof`) — também atrás de `bash -c`, `sudo`, `env`, `FOO=1` e `pwsh -Command`; por PID passa (`taskkill /PID`, `kill <pid>`, `Stop-Process -Id`), e a mensagem ensina listar e matar pelo PID; `RAINFOREST_GATE_OFF` vale só na janela, o subagente nunca; por porta fica fora. Toggle `matar-por-nome` |
| `gate-orquestrador.cjs` | o comando `Bash`/`PowerShell`, ou o script do code mode (`REPL`), da janela principal depois de 10 chamadas seguidas sem despachar agente, com 120 mil tokens de contexto ou mais. Recusa uma vez por sequência e pede a escolha: despachar, ou repetir a chamada, que passa. Subagente não é barrado, e erro deixa passar. No code mode, o script conta como uma chamada e é barrado inteiro, antes de começar; o comando de dentro dele não é barrado por esta trava. Toggle `orquestrador-trava` |
| `portaria.cjs` | despacho de subagente não declarado em `.rainforest/agentes.json`, ou sem `isolation: "worktree"` quando ele escreve (com o cwd fora de repo git, onde o harness não cria worktree, vale no lugar a linha `Worktree: <caminho absoluto>` no briefing, conferida como worktree linkado, #565); agente que escreve (`escreve: true`) fora dos `estagios` dele, sem `leve` na branch, em repo com fluxo; também todo despacho com `isolation: "worktree"` (declarado ou não, `general-purpose` incluído) e todo agente fora do manifesto que escreve (tool de escrita no frontmatter, ou frontmatter sem linha `tools:`, que herda todas), quando a branch da sessão não tem estágio aberto nem `leve`. Sem `isolation` e com o arquivo do agente ilegível, o despacho passa (quem pega a escrita é o `gate-worktree`); o agente com frontmatter sem `tools:` só fica dispensado do `isolation` em repositório sem trilho de fluxo (com trilho, a regra 11 o barra como a qualquer escritor), e despachado com `name` é barrado em qualquer repositório; em repositório do trilho protheus (`docs/plans/*.gates.json` sem `docs/rainforest/estado/`), `planejador`, `executor`, `revisor` e `tester` do rainforest são barrados e a mensagem aponta o equivalente do plugin protheus (#795); se o repositório é conduzido, vale o trilho do rainforest e eles passam |
| `gate-teto-despachos.cjs` (`PreToolUse` em `Task`/`Agent`) | despacho de agente do fluxo ativo acima do teto: por padrão `max(40, 1,5 × tarefas do plano)`, contado por sessão dentro do fluxo (sessão nova começa do zero), ou o declarado no cabeçalho `teto-despachos: N` do plano, mais +10 por cada `estado.cjs liberar-teto --motivo "..."`. O contador fica fora do repo (`<dados>/fluxos/<slug>/despachos.json`) e guarda também o total do fluxo, que só informa; fora de fluxo não conta, e o `whatsapp-respondedor` da vigia do WhatsApp (nu ou `whatsapp:whatsapp-respondedor`) também não, porque não trabalha no plano. Sem toggle nem variável de escape: a saída é o `liberar-teto` |
| `aviso-fluxo.cjs` (`PreToolUse` em Edit/Write/MultiEdit) | edição de arquivo de código fora de `docs/` sem fluxo aberto nem `leve` na branch, nos trilhos rainforest e protheus. Arquivo ignorado pelo git passa, porque não chega ao histórico (#623). A mensagem dá as duas saídas: abrir o fluxo (`/rainforest-mind:brainstorm`, ou `/protheus:trabalhar` no trilho protheus não conduzido) ou `node <plugin>/scripts/estado.cjs leve --motivo "..."`. Chave `aviso-fluxo` do config desliga |

`aviso-termo-recusado.cjs` (`Stop`, chave `aviso-termo-recusado`) lê o texto do assistente no turno e, quando uma frase usa um termo que o Luís já recusou, devolve o motivo ao modelo com `decision: block`, uma vez por turno. Na lista inicial (`hooks/termos-recusados.json`) só entra SmartClient: o Protheus é só web. Código inline e bloco de código não contam, e negação, meta ou link não disparam. Não barra de verdade: `stop_hook_active` libera o turno seguinte, e o modelo lê, corrige ou segue.

`aviso-fluxo-shell.cjs` (`PostToolUse` em Bash/PowerShell, #564) avisa sem desfazer: o comando já rodou, e o exit 2
leva ao modelo o aviso de que ele deixou arquivo de código novo no `git status` (fora de `docs/`) sem fluxo
aberto nem `leve` na branch, com as mesmas saídas do `aviso-fluxo.cjs`. Ele decide pelo `git status` e pelos
commits que a própria sessão fez (as entradas `commit` do reflog), não pela grafia do comando; `pull`, `merge`,
`rebase` e conflito em andamento não avisam, e cada caminho avisa uma vez por sessão. A chave `aviso-fluxo` desliga os dois.

`aviso-duplicata.cjs` (`PostToolUse` em Write/Edit/MultiEdit) avisa sem barrar (exit 0 com `additionalContext`):
extrai do texto escrito os nomes de definição de topo (JS/TS, Python, Dart e `User Function`/`Static Function`/`Class`
de ADVPL/TLPP, sem caixa) e, quando o mesmo nome já está definido em outro arquivo rastreado, diz
"`x` já está definido em `caminho:linha`", no máximo três nomes. O nome só vai ao `git grep` (sem shell, com
`--`) depois de casar como identificador; orçamento de 3 s e falha aberta. Em Protheus, `User Function`
repetida colide no RPO. A chave `aviso-duplicata` desliga.

`aviso-orquestrador.cjs` (`PostToolBatch`, uma vez por lote de ferramentas, não por ferramenta) avisa sem barrar (exit 0 com `additionalContext`) quando a janela principal passa de 10 chamadas seguidas ao modelo sem despachar agente, com 120 mil tokens de contexto ou mais. Conta mensagens distintas da API (`message.id`), porque ferramentas paralelas numa mensagem releem o contexto uma vez só; pelo mesmo motivo, um script do code mode conta uma vez, quantas ferramentas ele chame; despacho de `Agent` e pedido novo do usuário zeram a conta, e notificação de tarefa e lembrete do sistema não. Repete a cada 10 chamadas. O primeiro aviso cala quando o gate-orquestrador já recusou na sequência. Lê só o fim do transcript (até 4 MiB, de trás para frente) e, sem transcript, em subagente ou com qualquer erro, sai 0 calado. As chaves `orquestrador-chamadas` (padrão 10) e `orquestrador-contexto-tokens` (padrão 120000) ajustam os dois números, e `0` em qualquer uma desliga o aviso e o gate.

Três hooks avisam sem barrar (exit 0 com `additionalContext`). O `forma-gates.cjs` (`SessionStart` e
`SubagentStart`) diz de antemão a forma que os gates aceitam: a do commit, a do merge e a do corpo de PR na
abertura (até 600 B), e só a do commit no subagente (até 350 B); não tem chave para desligar. Em repositório
conduzido, a abertura ganha uma linha dizendo que quem conduz é o rainforest, e não o `/protheus:trabalhar`. `node scripts/medir-recusas.cjs` mede, nos
transcritos, quantas vezes cada uma ainda é recusada. O `idioma-session-start.cjs`
(`SessionStart` na compactação) reinjeta o idioma da chave `idioma` do config
(padrão `português do Brasil`; `null` desliga), que escorregava depois de compactar. O `conta-aviso-sessao.cjs` (`SessionStart` e
`UserPromptSubmit`) lê só o `<dados>/contas/eventos.jsonl`, sem rede, e injeta os problemas
de conta abertos que a sessão ainda não viu, uma vez por sessão e problema, até 7 dias, no
máximo 5 linhas de 200 caracteres mais a linha de excedente
([Troca automática de conta](#troca-automática-de-conta)).

Fora da tabela porque o mecanismo é outro (`Stop`, exit 0 com
`{"decision":"block"}`, e **opt-in** pela chave `gate-review-codex`):
`gate-review-codex.cjs` barra encerrar o turno sem o `revisor` em Codex dizer
`ALLOW` sobre a última resposta; Codex indisponível, resposta irreconhecível
ou transcript que o hook não consegue ler bloqueiam com motivo (falha
fechada). Só a chave desligada e o `stop_hook_active` do turno seguinte
liberam sem perguntar. Codex sem cota bloqueia dizendo isso, com a hora de
retorno (o despacho sai 75 e escreve `codex sem cota: ...`).

Fora da tabela, mecanismo `Stop` (exit 2 com mensagem, **ligado por padrão**, desligável
pela chave `gate-agente-em-voo`): `gate-agente-em-voo.cjs` barra o fim de turno com agente
registrado em `em_voo` no estado do fluxo, só em sessão não interativa (`claude -p`, SDK).
Em sessão interativa (`CLAUDE_CODE_ENTRYPOINT=cli`, ou `entrypoint: "cli"` no começo do
transcript) a notificação do agente abre turno novo, e o gate sai em silêncio.

Fora da tabela, mesmo mecanismo (`Stop`, exit 2 com mensagem e **ligado por padrão**,
desligável pela chave `gate-turno-prometido` em `.rainforest/config.json`):
`gate-turno-prometido.cjs` barra o turno que prometeu despacho futuro ou em
andamento (frases do design como "vou despachar", "despachando") e o turno não
tem `tool_use` de `Agent`, `Task`, `SendMessage` nem `Workflow`; também barra turno
que diz estar esperando máquina ("CI rodando", "aguardando build") e não tem `Bash`
ou `PowerShell` com `run_in_background === true`, `Monitor`, nem `ScheduleWakeup`. Passado
("despachei") e negação ("não vou despachar") não disparam. Promessa com execução imediata passa; `stop_hook_active === true` libera. Subagente (payload com `agent_id`) não é conferido. Payload ou transcrição ilegível saem 0 com aviso no stderr. Ele também barra, uma vez, o turno que termina pedindo licença para seguir ("Sigo com o executar?", "posso seguir?", "quer que eu siga") sem nenhuma `Q<n>`, quando a branch tem fluxo com design aprovado e `fechar` aberto e a chave `executar-autonomo` está ligada no projeto. Fecho em negrito, emoji ou parêntese não esconde o pedido. Passam: turno com `Q<n>`, pergunta no meio do texto e pergunta em prosa fora desse padrão ("Devo seguir…?").

`gate-pergunta-memoria.cjs` (`Stop`, ligado por padrão, chave `gate-pergunta-memoria`) barra uma vez o turno que sobe uma `Q<n>` (no começo da linha, até o primeiro `?`; valem antes dela emoji, negrito, cabeçalho `#`, item numerado `1.`/`1)` de até dois dígitos (ano como `2026.` não conta) e os bullets `-`, `•` e `+`) cujo texto compartilha pelo menos três termos com o nome ou a descrição de um arquivo da memória do projeto, sem contar o vocabulário do próprio projeto (`regra`, `fluxo`, `worktree`, `agente`, `plano`…), e cita a `Q`, o arquivo e a descrição. A memória é a do repositório **principal** (a mesma que o Claude Code carrega, também em sessão aberta num worktree), na pasta de contas da sessão. Só os arquivos de memória contam. O banco de observações do `memoria.cjs` não é consultado: medido em 2026-10-29, os 11 bloqueios distintos que ele produziu eram falso positivo, porque um termo raro em comum (o código de uma rotina, o nome de um cliente) bastava para casar um resumo de sessão que não respondia a pergunta. Na mesma mensagem lista as sessões vivas de outros repositórios, para perguntar a elas antes de perguntar a você. Pergunta em prosa sem `Q<n>`, `Q<n>` no meio da linha (recap) e `Q<n>` sem `?` não são conferidos; o gate não distingue bloco de código, então `Q<n>` no começo de uma linha dentro de cerca é conferida como qualquer outra; payload, transcrito ou memória ausentes saem 0.

Valem em **qualquer** repo git da máquina, porque o hábito é que é o problema,
não o repositório. Cada uma tem bateria própria — **849 casos** rodando o hook
de verdade contra repos git montados na hora (soma re-medida em 2026-09-14, com os casos de heredoc e do staging citado:
201 + 106 + 24 + 27 + 151 + 25 + 307 + 8 — a portaria agora soma os **dez** `testa-portaria-*.cjs`, que o `varrer-baterias.sh` roda direto desde a 1.24, 92 + 14 + 24 + 10 + 28 + 8 + 16 + 87 + 5 + 23 (o `portoes` conta 5 porque imprime portões, não casos); re-verificar: a última linha da bateria `hooks/testa-<hook>.sh` de cada linha da tabela).

→ O incidente de origem de cada trava, as saídas de emergência e a tabela de
scripts com exit code: [`docs/travas-mecanicas.md`](docs/travas-mecanicas.md)

| Script | Validação |
|---|---|
| `scripts/estado.cjs exigir` | Avisa em stderr, sem mudar o exit, quando o contexto da sessão passou de `contexto-alto-tokens` (padrão 310 mil; `0` desliga). A medida é o uso real da última chamada ao modelo registrada no transcript. |
| `scripts/estado.cjs iniciar` | Recusa (exit 2) abrir fluxo no **checkout principal fora da branch padrão** — a pasta do repositório fica na `main`, trabalho nasce em worktree (regra 11, Issue #195). A mensagem traz a receita (`git worktree add …`, `git checkout main`); `exigir` no mesmo estado só avisa. Clone dedicado a uma frente declara `"principal-livre": true` em `.rainforest/config.json`; em CI (`CI`/`GITHUB_ACTIONS`) não vale |
| `scripts/publicar-branch.cjs` | Passo 5 do `fechar`. `publicar`: `merge-tree` contra a base antes do push (conflito **exit 3**, sem push; `merge-tree` que falha **exit 69**, nunca lido como limpo), push e `HEAD == @{u}` (**exit 4**), e `PR aberto: <n>` ou `nenhum`, sem criar PR. `esperar-ci --pr <n>`: com workflow de PR no checkout, espera até 300 s (`RFM_CI_PRAZO_REGISTRO_S`) o GitHub registrar o CI do PR recém-criado, depois `gh pr checks --watch`; vermelho **exit 5**; job que o GitHub não iniciou, por cobrança ou falta de máquina, **exit 9** (rode os comandos do workflow aqui antes de mergear); CI que não pôde ser verificado (rede, ou espera interrompida com checks ainda pendentes) **exit 69**, com `nao-verificavel:` no stderr; verde com a chave `fechar-mergear` desligada (padrão) **exit 7**; nenhum workflow do checkout alcança PR (cita `pull_request`, ou `push` sem filtro de `branches`) e o PR não tem check **exit 8** (a evidência é o `verificar`, e a linha diz se o merge está autorizado). `confirmar-merge --pr <n>`: só o state `MERGED` sai 0, senão **exit 6**. Nunca roda `gh pr create` nem `gh pr merge`: esses passam pelo `gate-fechar-issue` |
| `scripts/recibo.cjs` | Congela identidade do entregável com sha256 + bytes; chamado pelo `fechar` quando plano declara `entregaveis` (opt-in, sem manifesto sai exit 0). Obriga `nao_provado` listado — recibo que alega provar tudo é suspeito. Re-executa portões com `--reverificar` se `docs/rainforest/portoes/<slug>.md` existe. Grava atomicamente em `.rainforest/colheita/<slug>-recibo.json` (fora do git). `mostrar <slug>` imprime; `conferir <slug>` recalcula hash e compara. |
| `scripts/conferir-duplicacao.cjs` | Dois arquivos byte a byte iguais fora de `fixtures/`, `node_modules/`, `.git/` e `.claude/worktrees/` → **exit 2** com os dois caminhos na mesma linha; `--funcoes` inventaria nomes repetidos entre `scripts/*.cjs` (exit 0, é inventário). Chamado pelo `conferir-publicacao.cjs --commit` e pelo `/saude` |
| `scripts/conferir-caixas.cjs [--raiz <dir>] [--base <ref>]` | Lê cada `hooks/testa-*.sh` e `scripts/testa-*.sh`, junta os `.cjs` que a bateria copia para a caixa (inclusive pelo laço `for lib in ...; do cp ...`) e acusa o `require` literal desses scripts, de topo ou tardio e transitivo, cujo alvo a caixa não leva: uma linha `<bateria>: falta <caminho> (exigido por <arquivo>)`. Bateria que copia `hooks/` ou `scripts/` inteira sai `pulada`; `# caixa-sem: <caminho> — <motivo>` na bateria declara a ausência intencional. Com `--base`, só o achado que não existe na base reprova. **Exit 1** com achado, **2** uso ou base inexistente. O `varrer-baterias.sh` o roda antes das baterias com `--base` = `merge-base` com `origin/main` |
| `scripts/conferir-publicacao.cjs --commit <rev>` ou `a..b` | Varre o conteúdo **commitado**, não o disco: dado sensível que já saiu do arquivo mas ficou no histórico é achado; disco ≠ commit vira `diverge-do-commit`. Exit 2 achado, **69** quando o ambiente impede |
| `scripts/conferir-glossario.cjs` | Confere o `GLOSSARIO.md` da raiz do repo e recusa verbete com campo obrigatório faltando (Definição, Onde mora, Cenário), termo duplicado ou linha injetada acima de 900 B: **exit 1**, cada defeito nomeado como `GLOSSARIO.md:<linha>`. `--exigir` torna a ausência do arquivo defeito; `--caminhos` confere caminho em crase. A CI roda com `--exigir --caminhos` (`.github/workflows/baterias.yml`) |
| `scripts/conferir-skill-de-app.cjs` | `detectar [--raiz <dir>]` lista as skills `verificar-<app>` do projeto. `conferir --pasta <dir>` recusa (**exit 1**, com arquivo e linha) seção faltando ou vazia, marcador por preencher, índice de funcionalidades que não bate com os arquivos e comando que encerra processo por nome, nas mesmas formas que o `gate-matar-por-nome` barra |
| `scripts/livro.cjs` | Livro de repos, na raiz de dados (`RFM_ROOT`; sem ela, `<projeto>/.rainforest` quando tem `FOCO.md` ou `ideias.jsonl`, senão `~/.rainforest`). `registrar [--revisita]` lê um objeto JSON do stdin e grava uma linha; `listar [--contar]` imprime o livro (ou só o número de linhas); `buscar <termo>` imprime as linhas cujo `repo` contém o termo; `importar --tabela <arquivo.md>` grava a tabela `## Avaliados` num livro vazio. **0** ok; **2** recusa de validação (veredito fora do classificador, repo repetido sem `--revisita`, data inválida) e `importar` em livro que já tem linhas; **1** uso, tabela recusada no `importar`, livro corrompido ou gravação revertida |
| `scripts/conferir-ancoras.cjs <mapa.md> [--repo <raiz>]` | Confere as âncoras `arquivo:linha`, `arquivo:N-M` e `arquivo#Simbolo` de um mapa da arqueologia: o arquivo existe, a linha cabe nele e o símbolo aparece onde o mapa diz. Uma linha por âncora (`ok`, `arquivo-ausente`, `linha-fora`, `simbolo-ausente`, `ambiguo`, `fora-da-raiz`): **exit 1** com alguma falha, **2** uso. Lê também as `## Regras implícitas`: cada `**R<n> — título**` com `Verificada em:` e `Teste:` sai `testada` (o arquivo do `Teste:` existe sob a raiz e cita `R<n>`), `teste-ausente`, `teste-sem-id` ou `sem-teste` (avisos; `Teste: nenhum` é o último) ou `sem-campos` (**exit 1**); `Verificada em:` com sha que não resolve no repo mapeado ganha a linha `sha-desconhecido` (aviso); regra no formato antigo, sem id, sai `sem-id` como aviso. A `arqueologia` roda antes da releitura dos `CONFIRMADO` |
| `scripts/lente-icm.cjs [--raiz <dir>]` | Lente ICM da `/semear`: mede os caminhos citados (simples e âncoras `arquivo:linha`) e o tamanho de cada `CLAUDE.md`, `AGENTS.md`, `SKILL.md` e `CONTEXT.md` contra as faixas do ICM. Mede e não propõe; exit **0** quando mediu, **1** em erro de uso |
| `scripts/plano-time.cjs gerar\|conferir --slug <slug>` | Repositório conduzido: gera o plano do time (`-plan.md`) a partir do plano do fluxo e confere se ele não foi editado à mão. O `marcar plano ok` cobra |
| `scripts/gates-time.cjs gravar\|conferir\|autorizar\|ambiente` | Repositório conduzido: único escritor do `.gates.json` do time, validado pelo `check-gates.py` do plugin; reprovado, o arquivo não muda. `ambiente` diz se compilar e publicar precisam de autorização e `autorizar` a registra. **1** uso, **2** recusa, **3** falta algo no ambiente (validador, Python) ou uma resposta do dev |
| `scripts/rastro-local.cjs copiar --slug <slug>` | Repositório conduzido: copia para o checkout principal o estado do fluxo, que fica fora do git do time, antes de o worktree sair. Fluxo aberto sai **2** |
| `AGENTS.md` | Mapa de ponteiros da raiz para agente sem o plugin (Codex, contribuidor): onde mora cada regra, estágio, estado e script; sem regra copiada |
| `scripts/baterias-do-diff.cjs --base <ref> [--head <ref>] [--raiz <dir>]` | As `testa-*` afetadas pelo diff: a bateria alterada e toda bateria que cita o nome-base de um arquivo alterado (a leitura do D25 do `conferir-entrega`, em `scripts/lib/baterias-vizinhas.cjs`). Uma por linha, **exit 0**. Arquivo que nenhuma bateria cita, ou biblioteca compartilhada (`hooks/lib/`, `scripts/lib/`), termina com `rodar tudo: <arquivo> — <motivo>` e **exit 3**: a dúvida nunca estreita a seleção. `.md` e arquivo sob `docs/` não geram dúvida, mas listam a bateria que os cita. O `verificar` e o `executar` o usam para escolher as baterias locais |
| `scripts/co-mudanca.cjs <arquivo> [--meses 6] [--min 3]` | Arquivos que mudaram junto com o alvo no histórico: pelo menos `--min` commits juntos e score `juntos / mudanças do alvo` ≥ 0,3, do maior para o menor; commit com mais de 20 arquivos não conta. Alvo com pouca mudança diz "histórico insuficiente" (exit 0). A `arqueologia` roda por arquivo da fatia, e o `plano` confere o `arquivos:` contra ele |
| `scripts/conferir-fluxo.cjs camadas --slug <slug>` | Camadas do `executar` calculadas do `depende de:` do plano (Kahn), em JSON. **Exit 2** com ciclo, `depende de:` citando tarefa inexistente ou duas tarefas da mesma camada com `arquivos:` em comum; `paralela:` deixou de ser exigido e, em plano antigo, só avisa. O campo `acoplamentos` lista os pares da mesma camada em que um arquivo de uma tarefa faz `require`/`import` de um arquivo da outra, e a `cobertura` avisa cada um no stderr, sem mudar o exit |
| `scripts/estado.cjs retomar --slug <slug>` | Estado por tarefa (`integrada`, `em_voo`, `pendente`). Só é `integrada` a tarefa com commit `Rainforest-Tarefa: <slug>#<n>` na branch, nunca pelo JSON. Devolve `re_marcar`, `redespachar`, `contadas_sem_trailer` (contada no JSON sem commit) e `proxima_camada`; o `marcar` de executar aceita `integradas: [n]` |
| `scripts/painel-fluxo.cjs gerar --slug <slug>` | Painel HTML local do fluxo em `<dados>/fluxos/<slug>/painel.html`: um cartão por tarefa (estado, camada, iteração do laço) e um resumo (em voo, falta, estágio, veredito, parado). O `marcar` de executar, revisar e verificar o regenera; falha vira aviso e não muda o exit |
| `scripts/integrar-tarefa.cjs --slug <s> --tarefa <n> --worktree <w> --base <h> --head-antes <h0> --sujo-antes <f> --titulo <t> [--repo-principal <dir>]` | Integra uma tarefa do `executar` num comando só, nesta ordem: `conferir-entrega` com o `arquivos:` da tarefa, `git apply --index` do diff `base..HEAD` do agente (todos os commits, atômico; índice com stage prévio é recusado), mutação da tarefa (`conferir-fluxo.cjs mutacoes --tarefa <n>`), commit com o trailer `Rainforest-Tarefa`, `marcar` com `integradas` e remoção do worktree do agente. O corpo do commit diz se a mutação foi medida, dispensada pelo plano ou pulada. Se outro processo segura um arquivo do worktree (o daemon do Gradle, por exemplo), o aviso diz qual é e o comando que apaga a pasta. **Exit 0** aceito; **exit 2** recusado, com o passo no JSON e a branch como estava; **exit 69** ambiente. Rodar de novo depois de um 69 no `marcar` retoma sem commit novo |
| `scripts/rodar-longo.cjs iniciar --saida <arq> -- <cmd>` / `estado --saida <arq>` | Roda bateria ou mutação fora do teto de 10 min do Bash. O `iniciar` sobe um vigia destacado e volta na hora. O `estado` imprime `rodando` (**exit 3**), `exit <N>` (**exit 0**, lido de `<arq>.exit`) ou `morto` (**exit 4**, vigia sumiu sem registrar) |
| `scripts/estado.cjs pendencia --slug <s> --texto <t>` | Acrescenta `<t>` às `pendentes` do estágio aberto (o que `proximo` devolve) sem mudar o status; texto repetido não duplica, texto vazio sai 1, fluxo completo sai 2. Daí em diante vale a trava da #449: o estágio só fecha `ok` com destino para ela. É o comando que o botão **Vira pendência de <fluxo>** do painel "Deixado para depois" põe no prompt (#470) |
| `scripts/estado.cjs decidir --slug <s> --pergunta <p> --escolha <e> --porque <m>` / `decididos --slug <s>` | Modo autônomo (chave `executar-autonomo`, padrão desligado): a decisão que surge entre `plano ok` e o merge vai para `decididos` em vez de virar pergunta. O `decididos` imprime a seção `## Decidido sem você` do corpo do PR. Sem `--porque`, **exit 2** |
| `scripts/estado.cjs reabrir --slug <s> --estagio executar --motivo <m>` | Reabre o `executar` depois de `revisar`, `verificar` ou `fechar` fechados: `executar` vira `parcial`, os três seguintes `pendente`, e `reaberturas` ganha `{em, de, motivo}`. **Exit 2** com motivo vazio, estágio que não seja `executar` ou nada a reabrir; slug sem estado sai 1 (#529) |
| `scripts/estado.cjs exigir --estagio fechar` | Além de `verificar ok` e destinos, recusa (**exit 2**) com código mudado depois do `verificar ok`: arquivo com conteúdo diferente do verificado em que a mudança da branch não é mais a mesma (`git patch-id --verbatim` sem contexto de `merge-base..head` antes e depois; merge limpo da `main` e squash não contam), ou arquivo rastreado sujo, fora das isenções do `creep` e do estado de qualquer slug. Nomeia os arquivos e manda `reabrir`. Sem `verificar.head` (estado antigo ou `verificar` com `--raiz`), só avisa. A mesma recusa roda no `marcar fechar ok` (sem `verificar.head`, avisa) e, contra o HEAD do instantâneo do `revisar`, no `marcar verificar ok` (pulada com `--raiz`) (#567) |
| `scripts/conferir-fluxo.cjs afrouxa --slug <s> --base <ref> --head <ref>` | Roda no `marcar verificar ok`, sobre o diff que o `revisar` aprovou. Recusa (**exit 2**) arquivo de teste apagado, renomeado para fora dos padrões de teste, ou com marcador de pulo ou foco novo, salvo quando a tarefa do arquivo declara `afrouxa: <motivo>` no plano. **Exit 69** sem `git`. |
| `scripts/estado.cjs marcar --json {"carimbos":…}` | Grava por tarefa o hash de base em que ela foi aceita (`iteracao` cresce, nada se apaga); recusa hash que não é commit do repositório; `proximo` e `ler` avisam quando esse hash não é ancestral do HEAD |
| `scripts/estado.cjs marcar --estagio executar --status ok` | Roda a `cobertura` do plano, como o `plano ok`: emenda feita durante o executar que deixa um bloco ilegível (nota entre `para:` e `bateria:` de um `mutacao:`, por exemplo) recusa o `ok` com **exit 2**. Emenda depois do `executar ok` fica com a reabertura pós-verificar |
| `scripts/testa-teto-skills.sh` | Nenhum `SKILL.md` acima de 500 linhas ou 16.384 B — a falha diz o que mover para `references/` |
| `scripts/testa-lente-no-repo.sh` | Roda a lente ICM no próprio repo e reprova caminho quebrado em SKILL.md e qualquer achado no AGENTS.md da raiz |
| `scripts/testa-mapa-regras.sh` | Cada uma das 17 regras tem linha em `## Regra → trava` de `docs/travas-mecanicas.md` (hook/script existente **ou** `disciplina`), e todo arquivo citado existe |
| `scripts/conferir-fluxo.cjs mutacoes --slug <slug> [--plano <arquivo>] [--tarefa <n>] [--gravar-flake]` | Roda a catraca de cada tarefa do plano que declara `mutacao:` (`conferir-mutacao.cjs` com os campos literais do bloco) e imprime uma linha por tarefa: `vermelho`, `mutante sobreviveu` ou `pulada (<motivo>)`. Tarefas com a mesma bateria, `raiz:` e `timeout:` medem o baseline uma vez só (`--baseline-para`/`--baseline-de`), salvo `no-lugar: sim`; a cópia é do repositório inteiro, e a bateria roda na pasta da `raiz:`. A catraca lê o placar da bateria nas formas `ok: N falhou: M`, `N ok, M falha(s)` (e `falhas`, `falha`, `falhou`, qualquer caixa), `ok=N falhou=M`, `test result: ... N passed; M failed` do `cargo test`, `Tests  N failed | M passed (T)` do vitest (lida por segmento: `Tests  1 failed (1)` também conta; `Test Files` não) e a linha final do pytest (`1 failed, 4 passed in 2.31s`), esta só para reconhecer a falha; com placar lido, a pós-mutação que morre antes de imprimi-lo é colapso (exit 6). **Exit 1** se algum mutante sobreviveu ou se alguma tarefa com mutação não foi medida, 0 se todas ficaram vermelhas (ou nenhuma declara mutação), 2 se o plano não existe; o fechamento traz uma linha por causa da recusa: mutante sobrevivente, sem medição ou ambiente que não rodou a bateria; `--plano` aponta o arquivo quando ele não está em `docs/rainforest/planos/<slug>.md` — é o que `marcar verificar ok` passa (Issue #192); `--tarefa` mede só uma tarefa; `--gravar-flake` (só a integração passa) repassa `--slug`, `--tarefa` e `--raiz-estado` à catraca, que grava no estado do fluxo a bateria verde só na nova tentativa (#498); tarefa com `no-lugar: sim` no bloco passa `--no-lugar` à catraca, que mede na árvore real sem cópia e restaura o arquivo byte a byte, para bateria presa a processo vivo como o editor Unity aberto (#527) |
| `scripts/conferir-fluxo.cjs deriva [--slug <slug>] [--arquivo <caminho>]` | Diz que decisões de designs já mergeados perderam o código que as realizava. A âncora de cada `D<n>` é o `de:` literal da mutação das tarefas que a atendem; ela sai **intacta** (o trecho ainda está no arquivo), **sumiu** (o arquivo existe e o trecho não) ou **arquivo sumiu**, as duas últimas com o commit que a tirou (`git log -S` com `--first-parent -m`, que pega também a remoção feita por merge). Sem filtro lista só as perdidas, mais o placar `decisões: N com âncora (I intactas, P com âncora perdida), S sem âncora medível`; `--arquivo` lista também as intactas daquele arquivo, e é o que o `brainstorm` roda antes da primeira rodada. `de:` em prosa e `mutacao: n/a` contam como sem âncora medível. **Exit 0** sempre que leu (é relatório, não trava); 1 por uso errado |
| `scripts/eval-gatilho.sh trava|mutacao <skill>|baseline` | Eval de gatilho das skills (Issue #302), **sob demanda e fora do CI** — cada rodada é paga (~US$ 0,32 por caso). `trava` roda cada caso de `evals/` 3 vezes com `--ablation none` (o disparo da skill conta no score) e aprova pela maioria; `mutacao` sabota a `description` da skill numa cópia e exige a trava vermelha; `baseline` roda `with-without` uma vez para o "acrescenta / peso morto". `scripts/testa-eval-gatilho.sh` prova o mecanismo com um `claude` falso, sem custo |
| `scripts/testa-sandbox-com-trap.sh` | Guarda estática das baterias `testa-*.sh` que criam sandbox: **mais de um** `mktemp -d` no arquivo exige o idioma `SANDBOXES=()` + função que registra cada caixa + um único `trap … EXIT` que varre o array; **um só** `mktemp -d` basta com `trap … EXIT` simples; sandbox sem trap nenhum reprova. A própria guarda e `testa-dependencias-de-bateria.sh` ficam fora da varredura real (seus fixtures citam `mktemp -d` como texto); `--autoteste` prova a guarda com fixtures sintéticos (Issue #216) |
| `--confirmo` em `limpar-branches.cjs` e `limpar-worktrees.cjs --remover-sujo` | Apagar branch e remover worktree sujo exigem a frase literal que o próprio script imprime (`CONFIRMO apagar branches a,b`), digitada por você e repassada verbatim — frase de outro alvo sai 2 e nada acontece. Worktree com arquivo ignorado pelo git também é sujo, com o nome no detalhe, salvo o que se refaz sozinho (dependência, saída de build, cache) |
| exit **69** `nao-verificavel:` em `conferir-entrega`, `conferir-mutacao`, `conferir-fluxo`, `conferir-ponte` | Ambiente impediu a checagem (worktree sumiu, `git` fora do PATH, bateria que não executa, pasta temporária não gravável, que a catraca confere antes do baseline; o PATH sem os utilitários do Git Bash não é conferido antes, porque a bateria já falha à vista com `command not found`): nem aprovação, nem reprovação, nem `flaky` — anuncia em uma linha e não redespacha (regra 14) |

## Comandos, skills e agentes

**O fluxo**

| | |
|---|---|
| `divergir` | **Antes** do brainstorm: seis frames isolados em paralelo mais um crítico cego. Devolve material, não decide |
| `arqueologia` | Estágio 0, opcional: mapeia a fatia de legado que a demanda toca |
| `/brainstorm` | Estágio 1: entrevista adversarial em árvore de decisão, grava o design |
| `plano` | Estágio 2: tarefas tipadas, dependência declarada, critério falsificável; tarefa que toca código declara a busca em `busca:`, com o canal `catalogo` conferido por `arquivo:linha` (`scripts/conferir-busca.cjs`), e tarefa que decide API de framework cita a doc oficial no canal `doc`; antes do `ok`, um leitor sem a conversa lê o plano como o executor leria |
| `executar` | Estágio 3: despacha agentes, cada um em worktree isolado |
| `revisar` | Estágio 4: contexto zerado, escopo fixado pelo diff — o relato não é fonte; as funções que o diff cria são comparadas com o catálogo do repo, e duplicata HIGH reprova |
| `verificar` | Estágio 5: roda o artefato real e cola a saída; projeto com skill `verificar-<app>` também leva a prova no app (`prova_app`), e a falta dela avisa sem travar |
| `fechar` | Estágio 6: commit, limpeza, PR como destino da branch |
| `limpar` | Manutenção fora do fluxo: worktree e branch órfãos |

**Do dia a dia**

| | |
|---|---|
| `/foco` | Estado da conversa; `/foco <texto>` declara novo foco, que só entra na abertura com o [foco ligado](#foco-e-memória-de-trabalho-opcional) (desligado, a declaração avisa como ligar) |
| `/ideia <texto>` | Avalia contra o foco declarado, com o foco ligado, ou contra o repositório e o fluxo aberto, com ele desligado: dentro → entra; fora → planta com contexto |
| `/issue` | Abre Issue no repo em que você está, com o corpo escrito e a evidência colada |
| `/feedback` | Registra o que a sessão ensinou sobre o método |
| `/saude` | Só o que os checadores oficiais não sabem. Clone raso do marketplace (`git clone --depth`) nunca vira "sem parentesco": se o commit do clone não existe aqui, é aviso, sem `reset --hard`. Config dirs `*bench*` e `*.aposentada` ficam fora das checagens por padrão; a chave `saude-ignorar-config-dirs` troca essa lista, e `[]` compara todas |
| `/setup` | Na primeira vez, entrevista guiada: uma pergunta por vez, só o que é decisão sua, e grava tudo no fim depois de mostrar o diff. Depois, mostra o estado e muda uma parte |
| `/semear` | Propõe o que criar **neste** repo a partir do que ele já tropeçou e de como o contexto dele está organizado (lente ICM) |
| `glossario` | Propõe, migra ou lista verbetes do `GLOSSARIO.md` do repo; grava só depois de aprovação ([skill](skills/glossario/SKILL.md)) |
| `verificacao-por-app` | `criar` lê o projeto e gera a skill de verificação dele, em `.claude/skills/verificar-<app>/`: subir o app numa base própria, usá-lo como usuário, guardar a prova e limpar. Só entrega depois de rodá-la uma vez. `manter` confere se ela ainda bate com o app ([skill](skills/verificacao-por-app/SKILL.md)) |
| `/vigiar <contato>` | Acompanha uma conversa de WhatsApp sem gastar token e acorda a sessão quando a pessoa escreve. Exige a integração `integracao-whatsapp-mcp` ligada e a bridge da conta de pé; o fluxo mora no repo [whatsapp-mcp](https://github.com/luisfmontes/whatsapp-mcp) |
| `/regua` | Régua externa nomeada, builder contra crítico cego — para o que não tem teste. A Fase 0 destila a régua em 5-7 mecanismos conferíveis por olho em `docs/rainforest/reguas/<slug>.md` (o builder não os vê; o crítico sim) e faz o preflight de renderização, nomeando qual crítico ficaria cego. A régua é **selada pelo commit que a adicionou**: `scripts/conferir-regua.cjs` (`validar` antes de selar, `conferir`, `mostrar`) recusa régua alterada depois, e `mostrar` é o único caminho que a imprime. A partir da 2ª rodada, um segundo crítico cego compara o novo com o melhor guardado e decide **keep/discard** sozinho; as rodadas ficam num TSV versionado |
| `/transferir` | Leva a sessão atual para o Codex. Sem argumento: uma thread Codex retomável por `codex resume <id>`, exige `transfer-codex` ligado no `/setup`. `/transferir claude` foi retirado: sai com exit 2 e aponta o `/conta` |
| `/conta` | Sem argumento: a conta em uso de cada pasta e o uso das duas contas. `/conta pessoal` ou `/conta trabalho`: troca na mão a pasta da sessão (`--pasta` escolhe a outra); a pasta volta para casa quando a conta escolhida chega ao limite e a de casa tem folga. `/conta preparar pessoal\|trabalho`: prepara o login de reserva. `/conta unificar [--aplicar] [--profile <arquivo>]`: junta a pasta pessoal na de trabalho, com relatório antes de gravar ([passo a passo](#juntar-as-duas-pastas-numa-só)). Recusa com o Claude aberto, até no relatório: rode num terminal sem Claude aberto. É a forma de trocar a conta de uma pasta, no lugar do antigo `/transferir claude`. Detalhe na seção [Troca automática de conta](#troca-automática-de-conta) |
| `/ponte` | Gera `CLAUDE.md`, `AGENTS.md` ou `GEMINI.md` ([detalhe](docs/pontes.md)) |
| `modo-dev` | Escada YAGNI, causa raiz antes de remendo, rastreabilidade do diff |
| `depurar` | Constrói o loop de feedback **antes** de qualquer hipótese; um diagnóstico cego, que recebe só o sintoma e o repro, concorre com as hipóteses da sessão |
| `enxugar` | Lista (nunca aplica) código morto, inflação e abstração não usada, num diff ou no repo inteiro. No diff abre pela complexidade de cada função que a mudança tocou, antes e depois (`catalogo-funcoes.cjs variacao`: `8 → 19 cognitiva (+11)`, só as funções tocadas, com a mesma medida aproximada; o que ainda não foi commitado entra). No repo inteiro abre pelos maiores arquivos e pelas funções mais complexas (`catalogo-funcoes.cjs complexas`: complexidade cognitiva e ciclomática por função JS/TS e Dart, com as três contribuições que mais pesam; medida aproximada, por leitura de texto) e roda a passada de **duplicata semântica** — função de nome diferente e mesma intenção: `scripts/catalogo-funcoes.cjs` cataloga as funções (JS/TS, Dart, Python, ADVPL, incluindo `Method ... Class` de TLPP), um agente haiku agrupa por domínio, um sonnet por grupo compara, e o catálogo confere cada `arquivo:linha` antes de virar achado `duplicar:` |
| `analisar` | Análise em notebook: uma pergunta por vez, revisão crítica do achado |

**Agentes por função** — a janela principal pensa; o agente executa.

| | |
|---|---|
| `executor` · `resolvedor-de-build` · `documentador` | haiku, tarefa mecânica |
| `planejador` · `revisor` · `tester` · `depurador` | sonnet, tarefa que exige julgamento |
| `arqueologo` · `auditor-de-seguranca` | sonnet, executam skill própria |
| `auditor-de-ui` | sonnet, régua própria embutida; só aponta |

O `revisor` abre cada achado com a severidade, `[alta]`, `[media]` ou `[baixa]` (e `[design]` quando contesta uma decisão), e termina com `VEREDITO: ok` ou `VEREDITO: reprovado`. O hook do veredito devolve a vez quando os dois não casam: `ok` com `[alta]`, ou `reprovado` sem achado marcado. Cada `exigir revisar` guarda a volta anterior em `revisar.voltas`, e o `critica-do-revisor --comparacao` compara os achados com os dessa volta pelo arquivo: `novo`, `persiste (mesmo arquivo)` ou `sumiu — confirmar se foi corrigido`. Esse bloco vai no briefing do revisor da volta seguinte; a saída padrão do `critica-do-revisor` é a crítica que vai ao executor do laço. Achado que já estava na base do diff leva `[preexistente]` junto da severidade e não conta para o bloqueio; a marca é recusada quando a linha citada está num trecho que o diff alterou, e os preexistentes aceitos saem da crítica do executor. O `executor` despachado dentro de fluxo termina o relato com `ENTREGA: completa` ou `ENTREGA: parcial`; sem a linha, o hook `relato-executor` devolve a vez uma vez (chave `contrato-relato-executor`).

O `auditor-de-seguranca` roda duas réguas OWASP (Top 10 2025 + API Security 2023) e uma **Régua 3 de técnicas** — [`referencias/reguas-tecnicas-ofensivas.md`](referencias/reguas-tecnicas-ofensivas.md), 30 lentes de detecção defensiva derivadas do repositório `SnailSploit/claude-red` (MIT) e reescritas report-only — que afia as duas no nível de técnica de ataque. Quando o inventário acha dado pessoal, roda também a **Régua 4 — LGPD**: nove categorias que se veem no código (dado pessoal em log, coleta além do necessário, direitos do titular ausentes, exclusão incompleta, retenção sem prazo, envio a terceiro, dado sensível sem proteção, consentimento mal coletado, menores), cada achado citando o artigo de uma tabela normativa fixa no próprio agente — nunca de memória. Documento jurídico (ROPA, RIPD, política) fica fora, e o veredito é indício técnico, não parecer.

O `auditor-de-ui` audita a usabilidade de um app que já existe, Flutter primeiro: lê os prints das telas (PNG) e o código da interface contra uma régua curta de cinco categorias (acessibilidade, toque e interação, layout no celular, formulários e retorno, navegação). Cada regra cita a linha da fonte. Os prints vêm de um teste do Flutter que desenha a tela em 390x844 com as fontes carregadas, sem navegador: o agente não gera os prints, e sem eles devolve a receita do teste. Cada achado sai com tela, `arquivo:linha` e severidade, e o relatório fecha com uma nota de 0 a 10 por categoria.

**Agentes em Claude ou Codex** — cada agente tem um `runtime:` no manifesto (ausente = `claude`); a primeira linha do briefing pode ser `Runtime: codex` ou `Runtime: claude` para override (case-insensitive). Quando o usuário diz "faz no codex", "roda no codex" ou equivalente, o despacho põe `Runtime: codex` na primeira linha. Transporte via `codex exec` usa sandbox `read-only` ou `workspace-write` conforme `escreve`, modelo por `codex-modelo-<haiku|sonnet|opus>` no `/setup` (padrão do `~/.codex/config.toml`). As skills `review`, `adversarial-review` e `rescue` do `openai/codex-plugin-cc` não ganharam comando aqui porque já existem como função neste plugin: `revisor`, segunda opinião cross-model, `depurador`.

## Troca automática de conta

Uma conta do Claude Code tem limite de 5 h e de semana. Quando a conta de uma pasta de configuração (`~/.claude`, a de trabalho, ou `~/.claude-personal`, a pessoal) chega ao limite, as sessões dessa pasta seguem na outra conta sem reiniciar, e voltam sozinhas quando o limite zerar.

- **Na troca:** a pasta troca de conta quando passa de 97% na janela de 5 h ou na semana. O destino só entra se estiver abaixo de 60% (5 h) e de 85% (semana). A troca vale nos dois sentidos, e misturar a conta da organização com a pessoal é permitido.
- **Na volta:** a pasta volta para a conta dela quando o limite que travou zera, pela data de reset que o servidor devolve.
- **Na troca manual:** `/conta pessoal` ou `/conta trabalho` troca a pasta na hora. A pasta fica na conta escolhida até a conta em uso chegar a 97% (`trocarEm`) na janela de 5 h ou na semana. Nesse ponto ela volta para casa sozinha (evento `voltar`), desde que a conta de casa esteja abaixo de 60% (5 h) e de 85% (semana) e o login dela esteja guardado. Sem essa folga, sem dado de uso da casa ou sem o login guardado, o vigia só avisa, uma vez por estouro (`manual_no_limite`), com o `/conta` que devolve a pasta.
- **O estado segue o login:** se o login de uma pasta é de outra conta que não a que o estado diz (um `/login` feito por fora, ou um desfazer que falhou), o vigia, o `/conta` e a troca alinham o estado ao login, sem mover credencial, e registram `reconciliado`. Sem a trava, o `/conta` só mostra a divergência na linha da pasta. Quando a pasta volta para casa assim, o login guardado antigo dela vira `estacionado-<pasta>.orfao-<data>.json`, porque no lugar ele travaria a próxima troca. Se o arquivo estiver preso (antivírus, indexador), a rodada seguinte tenta de novo, e o aviso da falha repetida volta no máximo uma vez por hora.
- **Nas sessões:** toda troca e toda volta aparece como aviso nas sessões abertas e gera uma linha em `<dados>/contas/eventos.jsonl`.
- **O que trava a troca também chega à sessão:** o hook `conta-aviso-sessao.cjs` lê o `eventos.jsonl` e põe no contexto da sessão uma linha por problema aberto, com o comando que resolve (`/conta status`, `/conta preparar <conta> --refazer` ou `/conta <conta> --pasta <pasta>`, que funcionam em qualquer repositório). Os problemas e os eventos que os abrem:
  - `pasta_sem_credencial`: uma pasta ficou sem `.credentials.json`. O vigia não aborta mais por isso: deixa essa pasta fora da decisão e decide pela outra. O evento sai uma vez enquanto a falta durar, e `pasta_com_credencial` o fecha quando o login volta.
  - `vigia_falhou`: a rodada do vigia abortou. Grava uma vez por motivo; uma rodada concluída depois fecha o problema.
  - `uso_ilegivel`: a conta em uso de uma pasta fora de casa ficou 30 min sem dado de uso. Sem ele, nem a volta nem o aviso de limite disparam. Quando o dado volta, o vigia grava `uso_legivel` e o problema fecha.
  - `manual_no_limite`: a pasta manual chegou ao limite e não pôde voltar. Quando a conta em uso cai abaixo do limite, ou a pasta deixa a troca manual, o vigia grava `manual_fora_do_limite` e o problema fecha.
  - A falha de renovação de um login guardado (`renovacao_falhou`) também entra, e fecha quando o login renova.

  O texto que vem do log (o motivo da falha) entra sem quebra de linha e sem `#`, crase, `<` e `>`.

  Cada problema aparece uma vez por sessão, até 7 dias depois do evento, em no máximo 5 linhas de até 200 caracteres; o que passar vira uma linha `... e mais N`. O mesmo problema que se repete na mesma sessão não é anunciado de novo.
- **O vigia:** uma tarefa agendada do Windows roda a cada 1 minuto (`schtasks`), consulta o uso das duas contas e faz a troca. Cada rodada leva ~0,7 s e não fica nenhum processo residente; uma trava impede duas rodadas ao mesmo tempo. `node scripts/conta.cjs agendar` cria a tarefa `\ClaudeVigias\troca-de-conta` com `/SC MINUTE /MO 1`, sem data de fim (`/ED`), e só roda depois que as duas reservas existem; `agendar --imprimir` só mostra o comando, sem chamar o `schtasks`; `desagendar` remove a tarefa. Fora do Windows, `agendar` grava uma linha marcada no seu `crontab`, também a cada minuto, e `desagendar` tira só ela; as outras linhas ficam como estão.
- **Uma credencial nunca fica em dois lugares:** a troca move o login, nunca copia. Cada conta tem uma reserva guardada fora das duas pastas, e antes de mover os dois logins precisam ter pelo menos 30 min de vida no access token (exceção: o login que sai da pasta, vencido há mais de 10 min, dispensa a guarda, porque nenhuma sessão usa a pasta). A troca manual (`/conta pessoal|trabalho`) segue a mesma guarda e, ao recusar, diz qual login está curto e quando tentar de novo. A conferência é feita no servidor depois da troca; se não bater, a troca é desfeita; se nem o desfazer der certo, o aviso diz que a troca ficou pela metade ou não pôde ser desfeita e manda conferir com `/conta`.
- **Pré-requisito:** com as duas pastas, a troca automática só liga depois de `/conta preparar pessoal` e `/conta preparar trabalho`, um login no navegador por conta. Com uma pasta só, basta `/conta preparar pessoal`.
- **Os limites:** 97% para trocar, 60% (5 h) e 85% (semana) para o destino, em `<dados>/contas/config.json` (`trocarEm`, `destinoMax5h`, `destinoMaxSemana`; chave ausente ou fora de 1 a 100 usa o padrão). `/conta` mostra os valores em uso.

**Duas pastas ou uma.** A detecção é pela pasta pessoal: se `~/.claude-personal` existe, são duas pastas, como descrito acima. Se não existe, a máquina tem uma pasta só (`~/.claude`), e a troca de login acontece dentro dela. A pasta aposentada (`.claude-personal.aposentada`) não conta como pasta pessoal.

**Modo uma pasta.** A conta da casa da pasta é a team. A pasta passa para a pessoal quando a team passa de 97% (5 h ou semana) e a pessoal está abaixo de 60% (5 h) e de 85% (semana); volta para a team quando o limite que travou zera. Não há "outra pasta" a conferir: a reserva da team não é exigida, só a da pessoal, pelo `/conta preparar pessoal`.

### Juntar as duas pastas numa só

Quem tem as duas pastas pode juntar tudo em `~/.claude` e aposentar a pessoal. A migração não apaga nada, e sem `--aplicar` só relata o que faria.

1. Feche todas as janelas do Claude Code. A migração recusa se houver `claude` rodando. Rode os passos 2 e 3 num terminal sem Claude aberto: dentro de uma sessão, o próprio `claude` conta como processo vivo, e até o relatório recusa.
2. Veja o relatório, sem escrever nada: `node <clone instalado>/scripts/conta.cjs unificar`.
3. Aplique: `node <clone instalado>/scripts/conta.cjs unificar --aplicar --profile $PROFILE`. O `--profile` troca no perfil do PowerShell as funções `claude-pessoal` e `claude-trabalho` por um `claude` só, que atualiza os plugins e abre sem `CLAUDE_CONFIG_DIR`; o original fica em `<perfil>.bak-pasta-unica`. Sem `--profile`, o perfil não é tocado.
4. Abra com `claude`.

O que migra: transcritos e memória de cada projeto (`projects/`), `file-history`, `plans`, `todos` e `tasks`; as linhas do `history.jsonl`; os servidores MCP e os projetos do `~/.claude.json` que só a pessoal tinha; os plugins habilitados só na pessoal, instalados pela própria CLI. O login da pessoal vira a reserva da conta pessoal, se ainda não houver uma, e sai da pasta aposentada: o mesmo refresh token não fica em dois arquivos. Se a reserva já tinha outro login, o da pasta aposentada fica nela. Não migra cache, sessões, telemetria nem a pasta `plugins/`, que a CLI reinstala.

Nada é sobrescrito. Arquivo de mesmo nome e conteúdo diferente vira `<nome>.pessoal.<ext>`, e o original fica intacto. Linhas do índice de memória entram no fim do `MEMORY.md` quando o arquivo que apontam foi copiado, nesta rodada ou numa anterior; linha que já está no `MEMORY.md` de destino não se repete, e linha cujo arquivo não existe em nenhuma das pastas não entra. Caminhos de projeto que já existiam nas duas pastas não são mesclados, e o relatório os lista. A migração recusa, sem escrever nada, se houver `claude` vivo, sessão viva, alguma das duas pastas com login de outra conta, ou um servidor MCP de mesmo nome com definição diferente. A migração também recusa, sem escrever nada, se a trava do vigia estiver ocupada ou se o clone em `~/.claude` (de onde o vigia roda) não existir. O vigia é desagendado antes de qualquer cópia e reagendado no fim, apontando para o clone em `~/.claude`. Se a migração parar no meio, a saída diz o que já foi feito, que o vigia está desagendado (quando está), que a pasta pessoal ficou sem login (quando ficou) e o comando exato para continuar. Rodar esse comando de novo retoma sem copiar outra vez, e reagenda o vigia mesmo que a tarefa já tenha sido apagada. Plugin que não instala sai com erro e mostra o comando para repetir a instalação. Com a pasta pessoal já aposentada, `--profile <arquivo>` refaz só o perfil. O perfil é lido e gravado na codificação que tinha (UTF-8 com BOM, UTF-16 com BOM, ou CP-1252 sem BOM).

A pasta pessoal é renomeada para `~/.claude-personal.aposentada`. A migração nunca a apaga: apagar essa pasta é decisão sua, e só quando a pasta única estiver funcionando.

Para voltar atrás depois de aplicar, renomeie `~/.claude-personal.aposentada` de volta para `~/.claude-personal` e refaça o login nela: abra `claude` com `CLAUDE_CONFIG_DIR` apontando para essa pasta e rode `/login`. Renomear sozinho não basta, porque a credencial saiu da pasta aposentada e está na reserva da conta pessoal; o refresh token é de uso único, e o vigia pode já tê-lo consumido.

## As 17 regras

O **núcleo** vive em [`skills/rainforest-mind/SKILL.md`](skills/rainforest-mind/SKILL.md)
e é injetado em toda sessão; a **elaboração** de cada regra, com critério fino e
incidente datado, em [`references/regra-<n>.md`](skills/rainforest-mind/references).
As regras 3, 8 e 17 só entram com o foco ligado; as outras mantêm o número.

| # | Regra | Em uma frase |
|---|---|---|
| 1 | Responder tudo, na ordem | N perguntas → N respostas numeradas, no fim do turno; resolvido sai e a lista renumera do 1 |
| 2 | Escolha + adição | A emenda nunca vira escopo em silêncio: confirma ou planta |
| 3 | Radar de escopo (com o foco ligado) | Saiu do foco → uma frase, sem julgamento, com escolha |
| 4 | Checkpoint no meio | Tarefa 3+ etapas: "fechamos n/total" a cada etapa |
| 5 | Decisão com o porquê | "Decidido: X, porque Y. Próximo passo: Z." |
| 6 | Plantio de ideias | Ideia solta → "planto essa pra depois?" — plantada ≠ descartada |
| 7 | Tom sênior | Policia ponta solta e escopo, nunca o mérito |
| 8 | Guarda-corpo de jornada (com o foco ligado) | Jornada **medida**, não estimada; um aviso, uma vez |
| 9 | Freio de Pareto | Polimento do que já está pronto → "alguém que recebe fica prejudicado?" |
| 10 | Agentes baratos, e a portaria registra | Task de 3.000+ tokens ou 8+ chamadas (ler e buscar contam) vai para o agente da função; só a regra 11 barra, e o agente que escreve fora do estágio dele sem `leve` (#430); manifesto e estágio, nos demais casos, viram linha de log, não portão |
| 11 | Worktree: principal na `main` | Checkout principal fica na branch padrão, todo trabalho nasce em worktree; hash de base conferido na fonte |
| 12 | Entrega se valida na saída real | Critério falsificável no briefing; suíte verde não é evidência |
| 13 | Correção vira observação | Você corrigir a saída já é o sinal: registra silenciosamente |
| 14 | Regra bloqueada se anuncia | Ambiente impediu → uma linha, nunca silêncio |
| 15 | Agente não altera o ambiente | Não instala, não mexe em PATH nem config: para e reporta |
| 16 | Fato é meu, decisão é sua | Fato se resolve olhando; decisão sobe marcada `Q1` `Q2`, com a recomendada |
| 17 | Multi-janela (com o foco ligado) | Paralelo é escolha; o alerta é a janela parada esperando você |

## Foco e memória de trabalho (opcional)

Desde a 2.0 o foco nasce **desligado**. Ligado, ele traz:

- o **foco declarado** do `FOCO.md` na abertura de cada sessão, com prazos e avanços;
- o **radar de escopo** (regra 3): a conversa sai do foco → uma frase, com escolha;
- o **guarda-corpo de jornada** (regra 8): jornada medida por `scripts/jornada`, um aviso, uma vez;
- o **radar multi-janela** (regra 17): o alerta é a janela do foco parada esperando você;
- o relógio ⏰ desses avisos na barra do mod e os segmentos de jornada e prazo da statusline;
- a ronda `sentinela-foco` dos [vigias](docs/vigias.md), que também precisa da chave `vigias`.

Para ligar, escolha um:

```
/setup                                   # o grupo "foco" pergunta primeiro se liga
node scripts/setup.cjs --ligar foco      # por usuário; --escopo projeto liga só no repo
```

ou `"foco": true` no `config.json` da pasta de dados (ou em `.rainforest/config.json`
do repositório). Config ilegível conta como desligado. `/foco <texto>` declara o
foco nos dois modos; desligado, a declaração avisa que ele só entra na abertura
com a chave ligada. O `FOCO.md` continua sendo semeado, porque marca a pasta de
dados, e o heartbeat das sessões continua rodando, porque a trava de checkout
co-locado depende dele.

**Por que floresta.** Uma **mente-floresta** — o termo é de Paula Prober, em
*Your Rainforest Mind* — não sofre de falta de ideia. Sofre do contrário: tudo
cresce ao mesmo tempo, em direções diferentes, e o que cresce junto disputa a
mesma luz. Por isso lista de tarefas não resolve: lista pressupõe **escassez**
de tarefa, e aqui a tarefa sobra. O problema não é lembrar do que fazer — é
decidir **o que recebe luz agora**, e proteger essa decisão do resto.

| Palavra | O que é |
|---|---|
| **foco** | a clareira onde você trabalha hoje — é contra ele, e só contra ele, que o desvio é medido |
| **plantar** | o que não pode crescer agora vai pro chão **com contexto**, vivo, em vez de morrer num "algum dia" |
| **colher** | volta quando chega a hora, e vira trabalho de verdade; observação (`"tipo": "observacao"`) só é colhida com `cue`, `evidencia` e `confianca`, para a lição dizer em que se apoia, e com `destino` (`mecanismo`, `texto`, `memoria`, `avulsa` ou `pendente`), para dizer onde o conserto foi parar; "já coberta" não é destino |
| **descartar** | sai da lista **com motivo** — a linha fica, porque ideia que sai sem rastro volta idêntica em três semanas |
| **estação** | tempo certo é restrição real, não desculpa de quem procrastina |

**Arquivar** (`node scripts/ideias.cjs arquivar`) move para `ideias-arquivo.jsonl`, na mesma pasta de dados, as ideias já colhidas, descartadas ou unificadas; o `ideias.jsonl` fica só com as abertas. Cada linha movida chega igual ao arquivo, e um id arquivado não se replanta nem se edita.

O resto do plugin não é botânico e não tenta ser: `/foco`, `depurar` e as travas
se chamam pelo que fazem.

## Seus dados não moram aqui

`FOCO.md`, `ideias.jsonl` e `projetos.json` ficam fora do repositório e fora do
git: quem instala o plugin recebe as regras, **não** o foco nem as ideias de
quem o publicou. Onde eles moram sai de uma cadeia de quatro níveis —
`RFM_ROOT` → `<repo>/.rainforest/` → `~/.rainforest/` → o próprio plugin.

→ A cadeia inteira, o teto do FOCO.md e as variáveis de ambiente:
[`docs/dados-e-foco.md`](docs/dados-e-foco.md)

## Memória: reconciliação e consolidação automáticas

`scripts/observar.cjs` resume o transcrito e grava cada observação em
`rainforest.db` (mesma cadeia de raiz de dados acima). Duas passadas rodam por
cima disso sozinhas, sem você chamar nada:

- **Reconciliação** (`node scripts/memoria.cjs reconciliar`) — observação nova
  que corrige, repete ou complementa uma antiga passa a atualizá-la ou se
  fundir a ela, em vez de virar mais uma linha solta. Nada é apagado: a antiga
  ganha `substituida_por` e sai da injeção de abertura e da busca; a fusão
  insere uma terceira observação. As candidatas vêm do FTS5 (mesmo projeto,
  por `bm25`), até 200 observações reconciliadas por execução.
- **Consolidação** (`node scripts/memoria.cjs consolidar`) — a partir de 30
  dias, agrupa observações por origem e sintetiza cada grupo num resumo, até
  30 observações por grupo e 10 grupos por execução. Quando o `reconciliar`
  supera 1/4 ou mais das observações de um resumo, o resumo ganha
  `invalidado_em` e sai da abertura. Pedaço em que o LLM falha é contado: a
  manutenção grava `consolidar: fim (N pedaço(s) pulado(s))` e termina em
  `completa com falhas`.
- **Poda** (`node scripts/memoria.cjs podar`) — manual, a manutenção não a chama: move para `rainforest-arquivo.db`, na mesma pasta de dados, as observações substituídas que nenhum resumo vivo do grupo usa, os resumos invalidados e as linhas de `uso_memoria` dessas referências. Faz backup antes e VACUUM depois; `--seco` só conta; recusa enquanto a manutenção do dia estiver em curso. Nada é apagado, e `node scripts/memoria.cjs podar --help` traz a restauração por SQL.
- **Manutenção diária** (`node scripts/memoria.cjs manutencao`) — dispara uma
  vez por dia no `SessionStart`, em processo destacado (nunca dentro do hook
  de captura, que tem orçamento curto): garante o esquema, reconcilia e
  consolida, e grava em `manutencao.log`. O processo roda fora da pasta do
  projeto (cwd temporário, raiz fixada em `RFM_ROOT`), então não impede apagá-la. Falha da manutenção, ou captura
  parada há mais de 48h, vira uma linha na abertura da sessão seguinte. A
  abertura que dispara a manutenção apaga as travas `manutencao-<data>.lock` de
  dias anteriores; a do dia, e qualquer outro arquivo da raiz, ficam.

O FTS5 como buscador de candidatas mediu recall de 82,0% contra 200 sondagens
do acervo real (74,6% na metade em português, 89,2% na metade em inglês) —
acima do limiar de 70% definido para as duas metades, então segue sem índice
vetorial por ora:
[`relatorios/2026-09-18-recall-fts5-reconciliacao.md`](relatorios/2026-09-18-recall-fts5-reconciliacao.md).

### Memória pelo assunto: três canais

A memória chega por três caminhos, cada um com o seu evento:

| Canal | Evento | O que entra |
|---|---|---|
| **Abertura** | `SessionStart` (ou o mod) | O bloco `## Memória (corpus residentes)`, só do projeto atual. Com o foco desligado (o padrão), entram as 14 de maior pontuação entre as 20 observações mais recentes, até 20 que já foram úteis e os resumos recentes: a recência somada à nota média de utilidade. Com o foco ligado, entram as 9 mais recentes e até 5 que casam com o título do foco. A vaga que sobra fica vazia. |
| **Pedido** | `UserPromptSubmit` | Até **2 memórias** de qualquer projeto que tratam do assunto do pedido, sob o cabeçalho `## Memória do assunto`. Não repete o que a sessão já recebeu (nem o que a abertura serviu) e só entra o que passa do limiar de relevância (bm25 ≤ -10, buscando pelos 30 termos mais raros do pedido e descartando palavras presentes em mais de 2% das memórias). Pedido que começa por `/` ou com menos de 3 palavras úteis é ignorado. |
| **Subagente** | `PreToolUse` da ferramenta `Agent` | O bloco do assunto, acrescentado ao **fim do briefing** do subagente, pelo `updatedInput`, com a consulta limpa do briefing (sem números puros, sem hashes, sem tokens de 1 caractere e sem as palavras de instrução como `rode`, `cole` e `severidade`) e até 2 memórias, só do projeto da sessão e dos projetos que o briefing cita pelo slug, pelo caminho ou por um nome composto que case com um só. O hook só reescreve o texto do briefing; não decide permissão. Cada subagente começa do zero, então recebe a memória do assunto mesmo que a sessão já a tenha recebido. Briefing com a linha `Contexto: cego` sozinha (o leitor cego do `plano` e o diagnóstico cego do `depurar`) não ganha nenhum dos blocos, nem memória, nem glossário, nem a linha de busca. Com o banco de memória presente, todo outro briefing ganha também a linha `Memória de outro assunto: node "<plugin>/scripts/memoria.cjs" buscar --texto "<termos>"`, mesmo quando não há memória a injetar; sem banco ela não sai, porque o comando falharia. É o comando para o subagente buscar por conta própria. O que o harness entrega a todo subagente (CLAUDE.md, índice de memória, escada do `SubagentStart`) continua chegando. **No modo automático** o briefing não muda, porque o modo recusa o despacho com input alterado: o `PreToolUse` grava os mesmos blocos numa fila em `os.tmpdir()` e o `SubagentStart` do mesmo despacho (mesmo `prompt_id` e tipo de agente) os entrega por `additionalContext`. Entrada que nenhum subagente pegou em 10 minutos é descartada, e dois despachos paralelos do mesmo tipo no mesmo pedido podem receber o bloco um do outro. |

Sem candidata acima do limiar, nada é injetado. Cada bloco tem no máximo
**1.500 bytes**. O projeto atual só desempata entre candidatas de mesma
relevância. Os hooks só leem o banco: o que gravam é a lista de ids já
servidos da sessão, sem texto. No modo automático gravam também a fila do
subagente em `os.tmpdir()`: a entrada entregue some na entrega, e a que nenhum
subagente pegou some quando outro despacho da mesma sessão passa por ela depois
de 10 minutos. Quem grava a lista de ids é a abertura (os ids das
memórias que de fato entraram no bloco, somados aos que já estavam lá na sessão
retomada) e o canal do pedido (só o que entrou no bloco, não as candidatas que o
teto de 1.500 bytes cortou). Se a gravação da abertura falhar, a abertura sai
como sempre. A sessão aberta antes da atualização segue pela leitura do
transcrito.

**Falha calada.** Banco ausente ou travado e qualquer erro saem com exit 0 e sem
injeção, e o hook tem teto de 5 s no `hooks.json`: o pedido ou o despacho do
subagente segue como se o canal não existisse.

**Régua D7: o canal novo tem que se pagar.** A medição de 2026-10-08 deu base de
**27%** das sessões com memória útil (nota ≥ 0,5) e **171** de 255 sessões
com perda para a recência. Catorze dias depois de a versão estar viva no
cache, o canal do assunto (pedido e subagente) fica se a fração de sessões com
memória útil dele chegar à da abertura, na mesma janela; abaixo disso, sai. A
conta é por canal: uma sessão que recebeu os dois entra nos dois lados. Com
menos de 30 sessões em qualquer lado, a régua diz `sem dado suficiente`. As
perdas não decidem a régua (quem decide é a D9). Desde o PR #776
([design](docs/rainforest/design/2026-12-04-regua-d7.md)). Para ler:

```bash
node scripts/memoria.cjs utilidade --relatorio
```

O relatório separa a utilidade por canal e por faixa de posição em que a memória foi servida (1–3, 4–7, 8+), conta as buscas ativas (quando a
sessão ou o subagente consultou a memória por conta própria) e fecha com a
linha `régua D7: FICA` ou `SAI`, depois da linha com as duas frações. A janela começa na primeira memória servida
pelo canal novo; sem canal novo servido, ou com o banco ainda sem a migração,
a linha diz `sem dado`. A conta dos 14 dias é de quem lê: o relatório não
espera por ela. O design, com o porquê de cada número:
[`docs/rainforest/design/2026-10-08-memoria-por-assunto.md`](docs/rainforest/design/2026-10-08-memoria-por-assunto.md).

Em 2026-10-09, antes da régua por canal, mudou o que entra no número que ela lê
([design](docs/rainforest/design/2026-10-09-assunto-regua.md)):

- **Busca ativa é instrução, não texto.** Só conta o comando em que alguma
  instrução começa por `node <caminho>memoria.cjs buscar`. Citar o comando num
  `grep`, num `echo`, no corpo de um heredoc ou numa mensagem de commit não
  conta.
- **A nota do pedido e do subagente desconta o que o pedido já tinha.** Ela mede
  só os termos raros da memória que não estavam no texto que disparou a injeção
  (a linha do pedido, ou o briefing). A abertura não muda.
- **Memória sem termo raro fora do pedido sai da conta.** Não conta como útil
  nem como inútil, em nenhum lado da régua nem do relatório por canal. O
  relatório diz quantas saíram na linha `servidas fora da conta`.
- **Só vai para os já servidos o que entrou no bloco.** A memória cortada pelo
  teto de 1.500 bytes não fica marcada como servida.
- **Banco ocupado não tira a sessão da fila.** Se a migração das colunas de
  utilidade esbarra em banco ocupado, a sessão fica para a próxima passada em
  vez de virar falha definitiva.
- **O peso do projeto atual continua só desempatando o bm25 igual.** A parte
  das duas grafias do mesmo projeto já foi resolvida pelo nome canônico (#435).

O que já foi pontuado carrega as regras antigas. Para refazer a janela com as
novas, antes do `--relatorio`:

```bash
node scripts/memoria.cjs utilidade --repontuar --desde 2026-10-08
```

Faz backup do banco antes, refaz as sessões pontuadas a partir da data
(mantendo o `pontuada_em` de cada uma), e imprime quantas refez, quantas ficaram
sem transcrito e quantas servidas saíram da conta. Sessão sem transcrito não é
tocada: fica com a nota antiga e aparece contada. Rodar duas vezes dá o mesmo
resultado. Sai com 2 se o banco estava ocupado e restaram sessões adiadas.

### Um nome por projeto no banco

O projeto de cada memória fica gravado com **um nome só**: o caminho do
repositório principal com todo caractere que não é letra nem número trocado por
hífen, a mesma regra que o Claude Code usa para a pasta de transcritos
(`C:\Projetos\alfa` vira `C--Projetos-alfa`). A sessão aberta num worktree
grava no projeto do repositório principal, e a tela continua mostrando o nome
curto (`alfa`). A comparação não diferencia maiúscula de minúscula.

Antes, o mesmo projeto aparecia com dois ou mais nomes (o curto, que vinha do
importador, o slug da pasta e um slug por worktree), e cada leitura enxergava só
um pedaço. Os dados antigos migram na primeira abertura do banco depois da
atualização, junto com os resumos:

- **Nome curto com correspondência única** vai para o slug do projeto. No banco
  medido em 2026-10-08, foram 9 nomes e 8.777 linhas.
- **Nome curto sem correspondência** fica como está e continua aparecendo na
  busca sem filtro de projeto. Foram 17 nomes e 1.458 linhas, todos de worktrees
  antigos cujas pastas de transcritos já não existem.
- **Memória de sessão em worktree** que repetiria a origem de uma memória da
  pasta principal recebe o nome do worktree na origem (`sessao:<id>:wt:<nome>:offset:<n>`).

Antes de mexer em qualquer linha, a migração faz backup do banco em
`.rainforest-backups/` e grava o que fez em `migracao-projeto-canonico.txt`, na
pasta de dados. Ela roda uma vez; depois disso, toda abertura corrige só o que
uma versão antiga do plugin (na outra conta, por exemplo) tiver gravado fora do
padrão.

`node scripts/memoria.cjs buscar --projeto <valor>` aceita o nome curto, o slug
ou o caminho. Nome curto que casa com mais de um projeto, ou com nenhum, sai com
erro listando os candidatos. O design:
[`docs/rainforest/design/2026-10-08-projeto-canonico.md`](docs/rainforest/design/2026-10-08-projeto-canonico.md).
Com `--texto`, o resultado vem pelo mais relevante (bm25 do FTS5, reordenado pela proximidade dos termos entre os 50 melhores), e o empate fica com o mais
recente; cada linha mostra o trecho com o termo entre `[` e `]`, e o `--json` traz o campo `trecho`; sem `--texto`, a lista é dos mais recentes. `--desde AAAA-MM-DD` e `--ate AAAA-MM-DD` limitam pela data da observação, com as duas pontas incluídas, e combinam com os outros filtros; data que não existe sai com exit 2. Busca vazia com filtro diz quantas observações vivas há no escopo sem os filtros (ou que não há nenhuma), para o zero não passar por ausência de fato; com `--json` segue `[]`.

## Mais fundo

| | |
|---|---|
| [`docs/travas-mecanicas.md`](docs/travas-mecanicas.md) | O incidente por trás de cada trava, e os scripts com exit code |
| [`docs/dados-e-foco.md`](docs/dados-e-foco.md) | Cadeia de quatro níveis, rotação do FOCO.md, variáveis |
| [`docs/runtime-e-orcamento.md`](docs/runtime-e-orcamento.md) | Por que só Node, os gêmeos em Python, o custo de contexto medido |
| [`docs/pontes.md`](docs/pontes.md) | Codex e Gemini CLI: o que atravessa e o que não |
| [`docs/vigias.md`](docs/vigias.md) | Automação agendada fora da sessão |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Mexer no plugin: baterias, mutação, política de versão |
| [`relatorios/`](relatorios/) | O que cada trava custou e rendeu, com método e números |

## De onde isso veio

**O problema não é falta de ideia. É o que recebe luz agora.** A frase nasceu de
um perfil específico — **2e**, altas habilidades com TDAH — e é ele que explica
por que a ferramenta é assim.

O que a origem explica é o **rigor**, não o público:

- um assistente que só funciona quando você lembra de ativá-lo não serve pra quem esquece — então nada aqui depende de lembrar;
- um aviso que dispara errado ensina a ignorar o aviso — então cada gatilho é medido antes de entrar;
- uma checagem redigida por quem ela deveria travar não trava nada — então virou hook com exit code.

As três restrições nasceram de uma necessidade pessoal e valem pra qualquer um.

## Créditos

- *Your Rainforest Mind* — Paula Prober, a metáfora que dá nome ao plugin.
- [i-have-adhd](https://github.com/ayghri/i-have-adhd) — inspiração de formato e prova de que skill de neurodivergência funciona.
- [task-observer](https://github.com/rebelytics/one-skill-to-rule-them-all) — Eoghan Henn (rebelytics.com), CC BY 4.0: o gatilho "correção do usuário = observação" e o ciclo de revisão que viraram a regra 13.
- [mattpocock/skills](https://github.com/mattpocock/skills) — MIT: a árvore de decisão e a fronteira de `grilling` (regra 16 e `/brainstorm`), o loop vermelho-capaz de `diagnosing-bugs` (skill `depurar`), expandir–contrair de `to-tickets`, o portão triplo do registro de decisão de `domain-modeling`, e da v1.3: o corpo de PR de `pr` (skill `fechar`), as lentes de `retro` sobre o transcript real (skill `semear`), a pergunta redigida para "sim" aceitar a recomendada (`grilling`) e a prova de que a mutação pousou (`diagnosing-bugs`). Acoplado por compressão — nenhuma skill dele instalada.
- [guanyang/open-agent-hub](https://github.com/guanyang/open-agent-hub) e [hamen/material-3-skill](https://github.com/hamen/material-3-skill) — MIT: a régua do `auditor-de-ui` reescreve as prioridades da skill `ui-ux-pro-max` e o método do "MD3 Compliance Audit" da skill `material-3`.
- [andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills) — a rastreabilidade de cada linha do diff até o pedido, no `modo-dev`.
- [karpathy/autoresearch](https://github.com/karpathy/autoresearch) — MIT: as duas peças da `regua` 1.22 — o juiz que o agente avaliado não pode editar (aqui, a régua selada pelo commit que a adicionou) e o keep/discard automático contra o melhor guardado. Reimplementado a partir da descrição, sem copiar arquivo.
- [dietrichgebert/ponytail](https://github.com/dietrichgebert/ponytail) — MIT: a escada YAGNI e as carve-outs de "onde a escada não desce" (`modo-dev`), a convenção de marcador `atalho:` com teto e caminho de upgrade mais o ledger que a colhe (`scripts/atalhos.cjs`), a fronteira que mantém revisão de excesso separada de revisão de correção (skill `enxugar`), e o hook de `SubagentStart` — que é dele o achado de que `SessionStart` não alcança subagente e de que ali só a forma `hookSpecificOutput` entrega, texto cru sendo descartado em silêncio. A fronteira de honestidade da `regua` ("nunca imprimir economia estimada sobre repo vivo: a versão não construída nunca foi escrita") também vem de lá.
- [obra/superpowers](https://github.com/obra/superpowers) — Jesse Vincent, MIT: o nome e o lugar do estágio `brainstorm` no par `brainstorm` → `plano`, e a divisão entre o que é commitado e o que morre com a máquina (worktree, briefing de agente, diff de review ficam git-ignored). Serviu também de **contraste** em duas decisões, e as duas estão escritas onde valem: lá a transição entre estágios é texto que o modelo lê e obedece, aqui é arquivo com parser e hook (`scripts/estado.cjs`); e lá o paralelo de implementadores foi proibido, aqui não precisa ser porque `isolation: "worktree"` é obrigatório (`skills/executar/SKILL.md`).
- [unlazy](https://github.com/Leonxlnx/unlazy) — Leonxlnx, MIT: o mecanismo do `scripts/portoes.cjs` — portão declara o comando que o decide e o marcador que a saída precisa conter. O **lint de autoria** não vem do original: é acréscimo deste repo.
- [johnworkson/rainforest-e](https://github.com/johnworkson/rainforest-e) — fork deste plugin, MIT: de lá vieram, com código copiado e adaptado, a leitura do placar do pytest na catraca, as formas inertes e o repositório do `cd` no gate de mensagem, o filtro da memória do subagente por projeto e a saída dos `commands/` com nome de skill.
- [UditAkhourii/adhd](https://github.com/UditAkhourii/adhd) — a tese que sustenta o `/divergir`: *tree-of-thought* alarga a busca mas caminha num contexto compartilhado, então a ancoragem persiste entre os ramos — problema de arquitetura, não de prompt. Contrato reimplementado a partir da descrição, sem copiar código.

Desenho orientado por pesquisa sobre dupla excepcionalidade em adultos
profissionais (Barkley, ADDitude, CHADD) e por análise de skills públicas de
ADHD para assistentes de IA. Lacuna que nenhuma delas cobria: **aviso de desvio
de escopo** e **fechamento de loops abertos**.

## Licença

[MIT](LICENSE) — use, modifique e redistribua, inclusive comercialmente,
mantendo o aviso de copyright.

É a mesma licença de boa parte do que está creditado acima, e a escolha é por
coerência: este plugin foi montado aproveitando trabalho que outras pessoas
liberaram, e devolvê-lo sob condição mais apertada do que a que o tornou
possível não faria sentido.

O que **não** está sob esta licença é a sua pasta de dados — `FOCO.md`,
`ideias.jsonl`, `projetos.json`, `config.json` e `AVANCOS.md` moram na raiz que
a cadeia de quatro níveis resolver, nunca no repositório, e são só seus.
