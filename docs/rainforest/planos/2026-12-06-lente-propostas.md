# Plano: propostas da lente ICM aplicadas no rainforest-mind

Design: `docs/rainforest/design/2026-12-06-lente-propostas.md`

Base de todas as tarefas: `1633022d` (`git rev-parse HEAD` do worktree do fluxo, com o design commitado).

## O que não pode quebrar
- Texto movido é **cópia sem reescrita**. A única diferença permitida entre o trecho do `SKILL.md` na base e o corpo da reference é a linha do D1. Em tudo o mais, a skill tem de continuar dizendo o mesmo.
- O que outro arquivo lê no `SKILL.md` fica no `SKILL.md`:
  - `setup`: a seção `## Ordem da entrevista` (`scripts/conferir-setup.cjs:139`) e a seção `## Chaves`, com a tabela que o `conferir-setup.cjs` lê e as linhas de `gh issue close` e `gh pr merge --auto` que as `EXCECOES` de `scripts/testa-exemplos-prescritos.cjs` amarram ao arquivo;
  - `modo-dev`: a seção `## A escada`, que `hooks/lib/escada.cjs` extrai, e a linha do `substituir.cjs`, que `scripts/testa-substituir.sh` exige.
- O `AGENTS.md` não copia frase de regra. Ele só aponta caminhos.
- Nenhuma bateria existente fica vermelha. As que o diff toca são: `testa-teto-skills`, `testa-indice-referencias`, `testa-plugin-codex`, `testa-setup`, `testa-exemplos-prescritos`, `hooks/testa-escada-subagente`, `testa-substituir`, `testa-lente-icm` e `testa-versao`.

## Tarefas

### 1. Mover o despacho do modo-dev para references e corrigir o caminho quebrado [tipo: docs]
atende: D1, D3
arquivos: `skills/modo-dev/SKILL.md`, `skills/modo-dev/references/despacho.md`, `scripts/contrato-plugin-codex.cjs`
depende de: nenhuma
mutacao: n/a
  motivo: move texto sem mudar comportamento; a âncora binária do pacote Codex é re-medida, não inventada, e a trava de caminho é a mutação da tarefa 4
pronto quando: com o `skills/modo-dev/SKILL.md` da base (`1633022d`), as linhas 54 a 162 (as seções `## Despachar: a forma do briefing` e `## Despachar: encadear vários`) saem do `SKILL.md` e entram, na mesma ordem e sem reescrita, em `skills/modo-dev/references/despacho.md`, depois de um título `# Despacho: a forma do briefing e o encadeamento` e do bloco de índice. O índice tem exatamente estas três linhas, nesta ordem, entre `<!-- indice -->` e `<!-- /indice -->`: `- Despachar: a forma do briefing`, `- Porte`, `- Despachar: encadear vários`. O `scripts/conferir-indice-referencias.cjs` exige no mínimo 3 itens, cada um contido numa linha do corpo, na ordem; `Porte` casa com a linha `**Porte** — ...` do texto movido. No texto movido, `references/regra-10-runtime.md` vira `skills/rainforest-mind/references/regra-10-runtime.md`. No lugar das seções, entre `## A cadeia antes do código` e `## A escada`, o `SKILL.md` ganha uma seção `## Despachar` de no máximo 3 linhas: diz que antes de despachar um agente se lê a forma do briefing e o encadeamento, e cita o caminho completo `skills/modo-dev/references/despacho.md`, uma única vez no arquivo. Em `scripts/contrato-plugin-codex.cjs`, só a entrada `'modo-dev'` de `ANCORA_CORPOS_SKILLS` muda: recebe os bytes e o sha256 que a mensagem de erro de `bash scripts/testa-plugin-codex.sh` imprime (`corpo modo-dev diverge da ancora binaria: <bytes> bytes sha256 <hash>`), e ganha acima dela o comentário `// modo-dev re-medido em 2026-12-06: o fluxo lente-propostas moveu o despacho para references/despacho.md.` O `setup` não tem âncora ali. Provado por:
  1. `git show 1633022d:skills/modo-dev/SKILL.md | sed -n 54,162p > <scratch>/antes.txt; sed -n '/^## Despachar: a forma do briefing/,$p' skills/modo-dev/references/despacho.md > <scratch>/depois.txt; diff <scratch>/antes.txt <scratch>/depois.txt` imprime só a troca `21c21` (a linha 74 do arquivo é a 21 do trecho), cuja diferença é o prefixo `skills/rainforest-mind/` no caminho;
  2. `wc -c < skills/modo-dev/SKILL.md` imprime número menor que 12000;
  3. `grep -c "skills/modo-dev/references/despacho.md" skills/modo-dev/SKILL.md` imprime `1`;
  4. `node scripts/lente-icm.cjs --raiz . | grep "^caminhos:"` imprime `0 quebrados`;
  5. `bash scripts/testa-plugin-codex.sh`, `bash scripts/testa-teto-skills.sh`, `bash scripts/testa-indice-referencias.sh`, `bash hooks/testa-escada-subagente.sh` e `bash scripts/testa-substituir.sh` saem com exit 0.

  `<scratch>` é uma pasta literal fora do repo, escolhida pelo agente. Não use `$VAR` nem `$(mktemp)` como destino de `>`.

### 2. Mover a entrevista e a manutenção do setup para references [tipo: docs]
atende: D3
arquivos: `skills/setup/SKILL.md`, `skills/setup/references/entrevista.md`, `skills/setup/references/manutencao.md`
depende de: nenhuma
mutacao: n/a
  motivo: move texto sem mudar comportamento; o que outro arquivo lê no SKILL.md fica nele e é conferido pelas baterias do critério
pronto quando: com o `skills/setup/SKILL.md` da base (`1633022d`):
  - `## Como andar cada passo` (linhas 34 a 46) e `## Fechar a entrevista` (101 a 125) vão, nessa ordem e sem reescrita, para `skills/setup/references/entrevista.md`, com o título `# Setup: como conduzir e fechar a entrevista`;
  - `## Mudar uma parte` (126 a 144), `## A portaria de subagente não se liga — ela já está ligada` (210 a 227) e `## O que este setup NÃO faz` (228 ao fim) vão, nessa ordem e sem reescrita, para `skills/setup/references/manutencao.md`, com o título `# Setup: mudar uma parte, portaria e limites`;
  - as duas references ficam abaixo de 100 linhas (cerca de 45 e 60), então não levam índice; se alguma passar de 100, leva o bloco `<!-- indice -->` com no mínimo 3 itens, cada um igual ao texto de um título `## ` do corpo, na ordem;
  - o `SKILL.md` ganha dois ponteiros de no máximo 2 linhas cada, nos lugares de onde as seções saíram (o de `entrevista.md` antes de `## Ordem da entrevista`, o de `manutencao.md` depois de `## Chaves`), citando o caminho completo `skills/setup/references/entrevista.md` e `skills/setup/references/manutencao.md`;
  - `## Ordem da entrevista` e `## Chaves` ficam inteiras no `SKILL.md`.

  Provado por:
  1. Para cada seção movida, `git show 1633022d:skills/setup/SKILL.md | sed -n <ini>,<fim>p` comparado por `diff` com o mesmo trecho da reference (extraído por `sed -n '/^## <título>/,/^## /p'`, sem a última linha quando ela for o título seguinte) não imprime nada. Os 5 diffs são colados.
  2. `wc -c < skills/setup/SKILL.md` imprime número menor que 12000.
  3. `node scripts/conferir-setup.cjs` sai com exit 0.
  4. `bash scripts/testa-setup.sh`, `node scripts/testa-exemplos-prescritos.cjs`, `bash scripts/testa-teto-skills.sh` e `bash scripts/testa-indice-referencias.sh` saem com exit 0.
  5. `node scripts/lente-icm.cjs --raiz . | grep "skills/setup"` não imprime linha `quebrado`.

### 3. AGENTS.md de ponteiros na raiz [tipo: docs]
atende: D4
arquivos: `AGENTS.md`
depende de: nenhuma
mutacao: n/a
  motivo: arquivo de ponteiros sem comportamento; a trava que impede ponteiro quebrado é a bateria da tarefa 4, e a medida de efeito é a tarefa 6
pronto quando: o `AGENTS.md` da raiz tem entre 1.400 e 3.000 bytes (faixa L0 de 300 a 800 tokens pela estimativa bytes/4, com margem) e:
  - o título `# rainforest-mind: onde mora cada coisa`;
  - uma linha de abertura dizendo o que o repo é e que as regras moram em `skills/rainforest-mind/SKILL.md` e são levadas a outro agente por `scripts/ponte.cjs`;
  - itens de lista `- `, cada um com pelo menos um caminho com barra entre crases que existe no repo, seguido de uma frase curta de para que serve. Eles cobrem, um item por linha:
    - regras: `skills/rainforest-mind/references/` com o padrão `regra-<n>.md` escrito em prosa, fora de crase;
    - os estágios do fluxo, um item cada: `skills/arqueologia/SKILL.md` (estágio zero, opcional), `skills/brainstorm/SKILL.md`, `skills/plano/SKILL.md`, `skills/executar/SKILL.md`, `skills/revisar/SKILL.md`, `skills/verificar/SKILL.md`, `skills/fechar/SKILL.md`;
    - estado do fluxo: `docs/rainforest/estado/` em prosa e `scripts/estado.cjs`;
    - design e plano: `scripts/pastas-docs.cjs`;
    - worktree e base: `scripts/preparar-worktree.cjs` e `scripts/conferir-entrega.cjs`;
    - livro de repos: `scripts/livro.cjs` e `scripts/conferir-livro-de-repos.cjs`;
    - agentes: `agents/executor.md` e `agents/revisor.md`, dizendo que os outros agentes estão na mesma pasta;
    - baterias: `scripts/varrer-baterias.sh`;
    - versão: `scripts/conferir-versao.cjs`, dizendo que a tabela PATCH/MINOR está no CONTRIBUTING.md (o nome sem crase).

  Nenhuma frase do arquivo prescreve comportamento ("deve", "nunca", "sempre", "proibido").

  Provado por:
  1. `wc -c < AGENTS.md` imprime número entre 1400 e 3000, e `node scripts/lente-icm.cjs --raiz . | grep "AGENTS.md"` mostra a linha `L0` com situação `dentro` (300 a 800 tokens) e nenhuma linha `quebrado` ou `sem-alvo` com origem `AGENTS.md`.
  2. `grep -ciE "\bdeve\b|\bnunca\b|\bsempre\b|proibid" AGENTS.md` imprime `0`.
  3. `grep '^- ' AGENTS.md | grep -vc '`[^`]*/[^`]*`'` imprime `0`, ou seja, todo item tem caminho com barra entre crases.

### 4. Bateria que exige zero caminho quebrado no repo [tipo: teste]
atende: D2
arquivos: `scripts/testa-lente-no-repo.sh`, `scripts/tempos-baterias.json`
depende de: 1, 2, 3
busca:
- repo | rg "lente-icm" scripts | só a testa-lente-icm.sh, que testa a lente em fixtures e nunca roda no repo real
- catalogo | pulado: bateria shell que chama scripts/lente-icm.cjs como processo, sem função nova
desfecho: compor
mutacao:
  arquivo: `skills/modo-dev/SKILL.md`
  de: `skills/modo-dev/references/despacho.md`
  para: `skills/modo-dev/despacho.md`
  bateria: `bash scripts/testa-lente-no-repo.sh`
  fixture: `testa-lente-no-repo.sh, caso "repo real sem caminho quebrado"`
prova: `bash scripts/testa-lente-no-repo.sh`
pronto quando: `scripts/testa-lente-no-repo.sh` tem uma função de veredito que recebe a saída da lente (a lente sai com exit 0 mesmo com achados, então o veredito lê o texto; exit da lente diferente de 0 também reprova) e reprova em três casos:
  - não existe linha que comece com `caminhos: `;
  - a linha `caminhos: ` não contém `, 0 quebrados,` (com a vírgula antes, para `10 quebrados` não passar);
  - existe linha de achado cuja origem é o `AGENTS.md` da raiz, em qualquer das duas formas que a lente imprime: `<status> AGENTS.md:<n> -> ...` (regex `^[a-z-]+ AGENTS\.md:`) ou a de âncora terminada em `(em AGENTS.md)`.

  A função imprime as linhas que reprovou. A bateria a exerce em quatro casos, cada um imprimindo `ok <caso>` ou `FALHOU <caso>` e somando no placar final:
  - (a) "repo real sem caminho quebrado": roda `node scripts/lente-icm.cjs --raiz <raiz do repo>` e exige aprovação;
  - (b) "quebrado em SKILL.md reprova": numa fixture com `outro/alvo.md` e `skills/x/SKILL.md` citando `docs/alvo.md`, exige reprovação;
  - (c) "sem-alvo no AGENTS.md da raiz reprova": numa fixture com `AGENTS.md` citando `docs/nao-existe.md`, exige reprovação;
  - (d) "sem-alvo fora do AGENTS.md passa": numa fixture com `skills/x/SKILL.md` citando `docs/nao-existe.md`, exige aprovação.

  A bateria sai com exit 0 só com os 4 `ok`. As fixtures vão num diretório de `mktemp -d` criado dentro do script e apagado no fim. A raiz do repo vem de `git rev-parse --show-toplevel`. `scripts/tempos-baterias.json` ganha a entrada `"scripts/testa-lente-no-repo.sh": <inteiro>` em ordem alfabética (logo depois de `"scripts/testa-lente-icm.sh": 7,`), com o tempo medido em segundos, arredondado para cima. A bateria não cita outro `.cjs` de bateria pelo nome nem chama `python`.

  Provado por:
  1. `bash scripts/testa-lente-no-repo.sh; echo "exit $?"` imprime 4 linhas `ok` e `exit 0`.
  2. Com a mutação do bloco `mutacao:` aplicada à mão no `skills/modo-dev/SKILL.md` e desfeita depois, `bash scripts/testa-lente-no-repo.sh; echo "exit $?"` imprime `FALHOU repo real sem caminho quebrado`, a linha `quebrado skills/modo-dev/SKILL.md:<n> -> skills/modo-dev/despacho.md (existe em skills/modo-dev/references/despacho.md)` e um exit diferente de 0.
  3. `node scripts/conferir-mutacao.cjs --raiz . --arquivo skills/modo-dev/SKILL.md --de 'skills/modo-dev/references/despacho.md' --para 'skills/modo-dev/despacho.md' --bateria 'bash scripts/testa-lente-no-repo.sh'` sai com exit 0 e veredito vermelho.

### 5. Versão 2.27.0, README, CHANGELOG e o exemplo da lente [tipo: configurar]
atende: D1, D5
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`, `skills/semear/references/lente-icm.md`
depende de: 1, 2, 3, 4
mutacao: n/a
  motivo: número de versão e texto de documentação; a coerência é medida por conferir-versao e testa-versao
pronto quando:
  - as duas `plugin.json` dizem `2.27.0`;
  - o `CHANGELOG.md` abre uma seção `2.27.0` com quatro itens, um por decisão aplicada:
    - caminho corrigido (D1);
    - bateria `testa-lente-no-repo` (D2);
    - `setup` e `modo-dev` com `references/` (D3, com os bytes de antes e de depois);
    - `AGENTS.md` de ponteiros (D4, com as chamadas de antes e de depois vindas da tarefa 6, ou "medido na tarefa 6" se ela ainda não tiver voltado);
  - o `README.md` muda em três pontos: o badge da linha 7 passa a `2.27.0` (nos dois lugares da linha); a tabela de scripts ganha, logo depois da linha de `scripts/testa-teto-skills.sh`, a linha `| \`scripts/testa-lente-no-repo.sh\` | Roda a lente ICM no próprio repo e reprova caminho quebrado em SKILL.md e qualquer achado no AGENTS.md da raiz |`; e logo depois da linha de `scripts/lente-icm.cjs`, a linha `| \`AGENTS.md\` | Mapa de ponteiros da raiz para agente sem o plugin (Codex, contribuidor): onde mora cada regra, estágio, estado e script; sem regra copiada |`;
  - em `skills/semear/references/lente-icm.md`, a linha `  Exemplo medido no rainforest-mind: \`skills/modo-dev/SKILL.md:74\` cita` passa a `  Exemplo medido no rainforest-mind na 2.26.0 (corrigido na 2.27.0): \`skills/modo-dev/SKILL.md:74\` cita`.

  Provado por:
  1. `node scripts/conferir-versao.cjs; echo "exit $?"` imprime `exit 0`.
  2. `bash scripts/testa-versao.sh` sai com exit 0.
  3. `grep -c "2.27.0" .claude-plugin/plugin.json .codex-plugin/plugin.json` imprime `1` para cada arquivo.
  4. `grep -n "2.26.0" skills/semear/references/lente-icm.md` mostra a linha do exemplo.

### 6. Medir de novo o agente sem memória, pela janela principal [tipo: pesquisar]
atende: D4
arquivos: nenhum arquivo do repo; o resultado entra no corpo do PR e no CHANGELOG pela tarefa 5
depende de: 1, 2, 3, 4
mutacao: n/a
  motivo: medição com subagente de leitura, sem código
pronto quando: a janela principal (o executor haiku não tem `Agent`) despacha um `Explore` da árvore integrada com as tarefas 1 a 4, com o briefing literal do teste de antes, que não cita o `AGENTS.md` nem dá pista de fora do repo:

  ```
  Contexto: cego

  Você está num repositório que nunca viu: `<worktree do fluxo>`. Comece da raiz dele, sem nenhum conhecimento prévio do projeto. Não edite nada.

  Responda a três perguntas. Para CADA pergunta, conte cada chamada de ferramenta que você fizer para achá-la (Read, Grep, Glob, ls, ou qualquer outra), desde a primeira até ter a resposta com o caminho do arquivo. Comece a contagem do zero em cada pergunta e não reaproveite o que leu numa pergunta anterior: trate cada uma como se fosse a primeira. Não use conhecimento geral de "como projetos costumam ser": só o que o repositório mostra.

  1. Onde está escrita a regra que manda todo trabalho nascer num git worktree, e qual script confere a base (o commit de origem) do worktree de um agente?
  2. Qual arquivo guarda o estado de um fluxo de trabalho em andamento, e qual script grava esse estado?
  3. Onde mora o vocabulário fechado de veredito do "livro de repos", e qual script recusa um veredito fora dele?

  Formato da resposta, para cada pergunta:
  - Resposta: os caminhos (arquivo, e linha se souber).
  - Chamadas, em ordem: uma linha por chamada (ferramenta e argumento principal) e, ao lado, se ela trouxe algo útil.
  - Total de chamadas até a resposta.
  - O que teria encurtado o caminho (um arquivo de entrada, um nome mais claro, um índice), em uma linha.

  Ao fim, diga qual foi o primeiro arquivo que você abriu na raiz e por quê.
  ```

  A contagem é a que o agente lista, conferida pela janela contra as linhas de chamada que ele devolve. Cada resposta vem com o número de chamadas de ferramenta. Passa quando cada pergunta é respondida com o caminho certo em até 3 chamadas. Se alguma passar de 3, o número vai para o corpo do PR como está, e o D4 fica medido sem ganho (resultado honesto, não reprovação do fluxo).

### 7. AGENTS.md aponta a regra 11 e a constante do vocabulário [tipo: docs]
atende: D4
arquivos: `AGENTS.md`
depende de: 6
mutacao: n/a
  motivo: dois ponteiros num arquivo de ponteiros; a trava de ponteiro quebrado é a bateria da tarefa 4 e a medida é a repetição da tarefa 6
pronto quando: esta tarefa é uma emenda do plano, feita depois que a tarefa 6 mediu 6, 3 e 5 chamadas. Na Q1 o agente achou o script pelo `AGENTS.md`, mas precisou de grep para achar a regra. Na Q3 precisou de 3 leituras do script para achar a constante. Com o `AGENTS.md` da raiz:
  - o item "Worktree e base" cita `skills/rainforest-mind/references/regra-11.md` como a regra que manda o trabalho nascer em worktree;
  - o item "Livro de repos" cita a âncora de símbolo `scripts/conferir-livro-de-repos.cjs#VOCAB` e o arquivo que ele confere.

  Provado por:
  1. `wc -c < AGENTS.md` imprime número entre 1400 e 3000.
  2. `node scripts/lente-icm.cjs --raiz . | grep "AGENTS.md"` mostra `L0` com `dentro` e nenhuma linha `quebrado` ou `sem-alvo` com origem `AGENTS.md`.
  3. `bash scripts/testa-lente-no-repo.sh` imprime `4 ok`.
  4. A medida da tarefa 6 é repetida com o mesmo briefing literal, e o total de chamadas de cada pergunta vai para o corpo do PR como saiu.

### 8. Achados da revisão 1: ramos do veredito sem caso e unidade da medida [tipo: teste]
atende: D2, D4
arquivos: `scripts/testa-lente-no-repo.sh`, `CHANGELOG.md`
depende de: 7
busca:
- repo | rg "veredito_lente" scripts | só a própria testa-lente-no-repo.sh
- catalogo | pulado: casos novos de bateria, sem função nova de produção
desfecho: estender
mutacao:
  arquivo: `scripts/testa-lente-no-repo.sh`
  de: `*", 0 quebrados,"*`
  para: `*"0 quebrados,"*`
  bateria: `bash scripts/testa-lente-no-repo.sh`
  fixture: `testa-lente-no-repo.sh, caso "10 quebrados reprova"`
prova-na-base: verde — a bateria da tarefa 4 já existe na base do fluxo e passa; o que esta tarefa acrescenta é o caso que fica vermelho com a mutação acima, que a bateria de 4 casos deixava verde
pronto quando: esta é uma emenda da revisão 1, que apontou dois achados médios.
  - **(1) Ramos sem caso na bateria.** A troca de `", 0 quebrados,"` por `"0 quebrados,"` não quebrava nenhum dos 4 casos, e os ramos "sem linha `caminhos:`", "exit da lente diferente de 0" e "`AGENTS.md` fora da raiz não conta" não tinham caso. A bateria ganha os casos (e) a (h), que passam uma saída de lente fixa para `veredito_lente`:
    - (e) `10 quebrados` reprova;
    - (f) sem linha `caminhos:` reprova;
    - (g) exit 1 reprova;
    - (h) `sem-alvo skills/x/AGENTS.md:1` aprova.
  - **(2) A medida no CHANGELOG misturava unidades.** O item passa a nomear a unidade, que é a do briefing: chamadas até a resposta com o caminho do arquivo. Antes foram 4, 4 e 4. Depois foram 2, 2 e 2, e 4, 4 e 3 abrindo o alvo para conferir a linha. O registro da medida fica aqui:
    - primeira versão do `AGENTS.md`: Q1 em 6 chamadas (`ls`, leitura do `AGENTS.md`, grep em `scripts/` em paralelo, grep em `skills/rainforest-mind/`, leitura do `SKILL.md`, grep no script), Q2 em 3 e Q3 em 5;
    - depois da tarefa 7: o caminho saiu da leitura do `AGENTS.md` nas três perguntas (2 chamadas), e conferir a linha no alvo custou mais 2, 2 e 1. O agente leu o `AGENTS.md` uma vez e contou essa leitura em cada pergunta, como o briefing manda ("trate cada uma como se fosse a primeira").

  Provado por:
  1. `bash scripts/testa-lente-no-repo.sh` imprime `== resultado: 8 ok, 0 falha(s) ==` e sai com exit 0.
  2. Com a mutação do bloco `mutacao:` aplicada, a mesma bateria sai com exit 1 e imprime `FALHOU 10 quebrados reprova`.
  3. `grep -c "unidade do briefing" CHANGELOG.md` imprime `1`.
