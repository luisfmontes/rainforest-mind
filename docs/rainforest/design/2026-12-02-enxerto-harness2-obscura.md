# Enxerto das peças do harness2 e do obscura

## Objetivo

Trazer para o rainforest as peças que os dois repos avaliados em 2026-12-02 mostraram faltar:
- lição só com evidência;
- "manter como está" como resposta válida;
- revisão por área exclusiva;
- custo do texto sempre carregado à vista;
- duplicata antes da contagem;
- poda que diz quanto cortou e como pedir o resto;
- leitura dirigida no navegador.

Origem: `relatorios/2026-12-02-harness2.md` e `relatorios/2026-12-02-obscura.md` (PR #756).

Modo autônomo, delegado pelo Luís em 2026-12-02: *"recomendado, não tenho uma parte que chamou
mais atenção, vamos fazer o que tem para melhorar, pode fazer no automático"*. Cada decisão
abaixo é a recomendada, e as marcadas com **[suposição]** ficam para o veto dele no PR.

## Decisões fechadas

- **D1 — Alvo e convivência** — Serve à janela principal e aos agentes nas sessões do Luís, em
  qualquer repo com o plugin. **Complementa** os mecanismos que já existem e não substitui
  nenhum: regra 13, régua, revisar, orçamento do SessionStart e integrar-tarefa. — porquê: as
  sete peças são lacunas medidas no código (mapa da varredura) e nenhuma tem dono concorrente.

- **D2 — Observação colhida carrega evidência** — Enxerto de harness2 `prompts.py:1105`.
  `scripts/ideias.cjs colher`, quando a ideia tem `"tipo": "observacao"`, passa a exigir, além
  de `resultado`, três campos:
  - `cue`: o formato da situação em que a lição dispara, não o fato do caso;
  - `evidencia`: as ocorrências datadas em que a regra se apoia;
  - `confianca`: `alta`, `media` ou `baixa`.

  Recusa com exit 1 e mensagem que diz o campo faltante. Ideia comum (`tipo` ausente ou
  `ideia`) não muda.
  — porquê: hoje `colher` só exige `resultado` (`ideias.cjs:387-391`). Observação vira regra
  sem dizer em que se apoia, e o harness2 mostra que lição sem evidência "envenena a biblioteca
  para toda tarefa seguinte".

- **D3 — O passado não é reescrito** — A exigência vale só no ato de `colher`. O `conferir` não
  cobra os campos de observação já colhida.
  — porquê: CONTRIBUTING, "Campo obrigatório novo vem com o passado resolvido". Resolver aqui é
  não exigir retroativamente, porque o efeito daquelas regras não está registrado em lugar
  nenhum e inventá-lo seria pior que deixar vazio.

- **D4 — Regra 13 diz como julgar a própria colheita** — `regra-13.md` ganha um parágrafo:
  - colher não prova que a regra ajudou;
  - uma ocorrência só, ou várias mudanças de regra juntas, é `confianca: baixa`;
  - observação sem lição transferível se descarta (`ideias.cjs descartar`, com `motivo`) em vez
    de virar regra. É o `NO_ENTRY` do harness2.

  — porquê: o campo sem a orientação vira formulário preenchido por reflexo.

- **D5 — Régua: a versão atual entra na rodada 1** — Enxerto de harness2 `prompts.py:333`.
  Quando o artefato já existe antes da régua (refazer, não criar), a rodada 1 põe a versão
  atual, anônima, ao lado da nova diante do crítico. Se a atual vencer, o resultado é
  **manter**, registrado como tal: a rodada fecha sem `keep` do novo e a régua para.
  — porquê: hoje a rodada 1 entra como `keep` por definição (`regua/SKILL.md:165`), então
  "refazer" sempre troca. O harness2: "mudança que a evidência não pede é regressão".
  **[suposição]** O `conferir-regua.cjs` aceita o resultado "manter" sem mudança de formato; o
  plano confere e, se não aceitar, a tarefa inclui o ajuste no conferidor.

- **D6 — Revisar: cada revisor declarado tem área exclusiva** — Enxerto de harness2
  `prompts.py:347`/`:372` (INV × DOM). No `modo: soma`, o briefing de cada revisor nomeia a
  área dele:
  - o `rainforest-mind:revisor` cuida de **procedimento**: método, prova, contrato, escopo;
  - o revisor de território cuida de **domínio**: regra de negócio e convenção da stack.

  Achado fora da própria área sai como uma linha "para a outra frente", sem veredito.
  — porquê: hoje os dois recebem o mesmo briefing e o mesmo escopo (`revisar/SKILL.md:28`).
  A divisão só aconteceu uma vez, à mão (relatório zerar-issues-16), e o harness2 mostra que a
  frente que pode tudo dilui as duas.

- **D7 — Orçamento mostra o custo por regra** — Enxerto de harness2 `library.py:184`, o
  inventário de caracteres sempre carregados. `scripts/orcamento.cjs` passa a imprimir os bytes
  do núcleo de **cada regra** injetada, em ordem decrescente, além do total que já imprime. O
  cabeçalho do modo `--agregado` diz "cinco comandos", e o `hooks.json` tem oito: o texto é
  corrigido no mesmo commit (regra 6: defeito do repo da sessão, cabe no PR).
  — porquê: a regra 16 do harness2, "parágrafo no texto sempre carregado é pago em toda
  execução", só vira decisão quando o custo de cada parágrafo é visível.

- **D8 — Duplicata antes da contagem na integração** — Enxerto de harness2 `ledger.py:89`.
  `commitDaTarefa` (`integrar-tarefa.cjs:109-117`) devolve o primeiro commit com o trailer
  `Rainforest-Tarefa: <slug>#<N>`. Passa a recolher **todos**. Mais de um recusa com exit
  próprio, citando os hashes, antes de tratar como retomada.
  — porquê: duas integrações da mesma tarefa satisfazem a checagem de retomada do mesmo jeito
  que uma. O harness2: "uma duplicata pode satisfazer a contagem".

- **D9 — Poda diz quanto cortou e como pedir o resto** — Enxerto de obscura `lib.rs:1002-1012`.
  Três lugares que cortam texto mostrado ao modelo ganham marcador com a quantidade cortada e o
  comando para ver o resto:
  - `hooks/lib/contexto-sessao.cjs:1043/1050`: hoje diz o teto, não quanto saiu;
  - `hooks/lib/memoria-assunto.cjs:81`: o `break` no teto não deixa marcador;
  - `scripts/conferir-entrega.cjs:540-541`: lista 5 apagados sem dizer que omitiu o resto.

  — porquê: corte silencioso faz o modelo tratar parcial como inteiro. Os outros lugares do
  mapa são rótulo de tela (`saude`, `conferir-fluxo`) ou já dizem a contagem (`memoria-sessao`,
  `conferir-mutacao`).

- **D10 — Navegador: ler o alvo antes da árvore** — Enxerto de obscura (`browser_count`,
  `browser_search`, `browser_extract`). Os agentes `tester` e `executor` ganham uma orientação
  curta:
  - no Playwright a árvore vai para arquivo;
  - confere-se o alvo antes de ler a árvore inteira, com grep no `.yml` ou com
    `browser_evaluate` devolvendo contagem ou texto do seletor;
  - print só como evidência do passo.

  — porquê: a medição de 2026-12-02 mostrou que a economia vem de ler só o alvo, não de trocar
  de ferramenta (linha do `agent-browser` de 2026-11-11 e linha do obscura). Hoje não há nenhuma
  orientação (grep `browser_` vazio).
  **[suposição]** Esse texto cabe nos tetos de descrição e de corpo dos agentes; o plano confere
  com a bateria de tetos.

- **D11 — Contra quem as travas protegem** — D2 e D8 são travas.
  - **Protegem** contra o modelo (janela ou agente): colher observação sem dizer em que se apoia
    e integrar a mesma tarefa duas vezes sem perceber.
  - **Ficam fora**: o usuário editando o `ideias.jsonl` à mão, conteúdo inventado dentro dos
    campos (um `evidencia` falso passa; o campo obriga a escrever, não prova a verdade) e
    commits feitos fora do `integrar-tarefa`.

  — porquê: modelo de ameaça escrito evita que cada revisão ache um vetor novo.

- **D12 — Versão e documentação** — Minor: 2.19.0 → 2.20.0, porque `colher` passa a recusar
  entrada que antes aceitava. README e CHANGELOG no mesmo commit da entrega. Sem linha de
  crédito no README, porque as peças foram reimplementadas, não copiadas; a origem fica neste
  design.
  — porquê: memórias `readme-acompanha-toda-entrega` e `credito-so-quando-copia-codigo`.

## Avaliado e descartado

- **Instalar o MCP do obscura no lugar do Playwright.** O webapp do ERP não passa da primeira
  tela: o `WebSocket` da página é stub (`bootstrap.js:19118`, #1038) e o snapshot não atravessa
  shadow DOM (`lib.rs:1501`). Medido em 2026-12-02.
- **Rodar o loop do harness2 (Propor → Testar → Compor).** São 4k execuções + 3k sessões de
  modelo por tarefa. É eval paga, e a decisão de 2026-09-29 é não fazer.
- **Orçamento único dividido por ordem de chegada (o snapshot do obscura).** No GitHub ele
  gastou tudo em controles de navegação e devolveu o corpo vazio. Por isso o D9 só acrescenta
  marcador e não muda como cada lugar divide o teto.

## Fora de escopo

- **Revisita do efeito de regra já colhida** (`helped`/`hurt`/`confounded` depois do uso). Não
  há consumidor: os vigias estão desligados desde a 2.0.0, e o jardineiro era quem relia as
  observações.
- **`saida-filtrada-nunca-pior-que-a-crua`** (devolver o cru quando a poda não encolheu). Segue
  plantada, com o anexo de 2026-12-02. É de outra rodada, com âncora em outro repo (rtk).
- **Seleção cega de N implementações da mesma tarefa**
  (`n-implementacoes-da-mesma-tarefa-julgadas-por-criterio`). O `ao_colher` dela manda medir
  antes a taxa de base errada nos despachos.
- **Rótulo "neste workspace…" para fato gravado em memória.** A escrita de memória é do harness
  do Claude Code, não do plugin.

## Varredura

`docs/rainforest/varredura/2026-12-02-enxerto-harness2-obscura.txt`. Nenhuma Issue, PR ou branch
sobre harness2, obscura, confounded ou truncat. Achados que entraram:

- `observacao-de-metodo-nao-reaparece-em-sessao-nenhuma`, plantada: a observação não volta a
  ser lida. Reforça o D4 (a regra 13 escrita é o canal que existe) e fica fora do escopo como
  canal novo.
- `n-implementacoes-da-mesma-tarefa-julgadas-por-criterio`, plantada: tirou a seleção cega do
  escopo.
- `revisor-que-despacha-sub-revisores-nomeados`, colhida: revisor é folha. O D6 divide área
  entre revisores despachados pela janela, nunca por um revisor.

O mapa de encaixes (agente de leitura, citações conferidas na fonte: `ideias.cjs:49`,
`contexto-sessao.cjs:1050`, `regua/SKILL.md:217`, `conferir-entrega.cjs:540` e 8 comandos de
SessionStart no `hooks.json`) achou que o cabeçalho do `orcamento.cjs` diz cinco hooks. Isso
virou parte do D7.

## Resíduo aceito

- **`limitar` de `hooks/lib/contexto-sessao.cjs` não tem chamador em produção** (revisão de 2026-12-02, achado 6). O aviso de D9 foi posto nela e em `limitarBytes`. Só o segundo chega ao modelo, nos blocos Foco e Legenda da abertura. A função fica, porque é exportada e testada. Apagá-la é limpeza de outro trabalho.
- **Precedência na rodada 1 de um refazer** (achado 4): `manter` vem antes de `Venceu`. Se o crítico interno escolhe a versão atual, a régua para, mesmo que o crítico da régua tenha preferido a nova. É o que o D5 decide: mudança que a comparação com a atual não pede é regressão.

## Em aberto

- Nada que trave o plano. As duas **[suposição]** (D5 e D10) se resolvem por medição no plano.
