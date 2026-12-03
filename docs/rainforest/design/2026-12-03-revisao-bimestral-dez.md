# Design: revisão bimestral das regras, dezembro de 2026

Fluxo `2026-12-03-revisao-bimestral-dez`. A revisão anterior foi em 2026-10-05 (1.41.0). Desde então entraram 273 observações, das quais 138 seguiam abertas em 2026-12-03.

## Objetivo

Triar as 138 observações abertas desde a revisão de 2026-10-05, transformar em texto das regras e das skills o que é lição nova, consertar os defeitos de script no próprio fluxo e datar a revisão.

### Material

- Quatro agentes de leitura classificaram as 138 observações abertas: 28 cobertas, 38 lições, 3 defeitos, 56 locais e 13 duplicatas. Cada classificação veio com `arquivo:linha` e o trecho literal, e 27 das citações que sustentam as decisões foram conferidas por grep: 27 de 27 existem.
- O `semear` agrupou o histórico inteiro, inclusive as observações já colhidas, por família e por reincidência. Ele devolveu 8 famílias que voltaram depois da revisão de outubro.
- A #761 foi aberta no mesmo dia, sobre o `gate-publicacao-destino`.

## Decisões fechadas

### Do Luís (2026-12-03)

- **D1 — escopo:** as 138 observações abertas, de todos os projetos (Q1 A).
- **D2 — defeito de script se conserta no próprio fluxo**, sem abrir Issue (Q2 A).
- **D3 — entram neste fluxo** S2 (idioma), S4 (briefing com caminho literal), S5 (commit só de estado não invalida a revisão), S7 (`iniciar` recusa trilho protheus), o defeito do `gate-pergunta-memoria` (mensagem que induz broadcast) e a #761.
- **D4 — os gates novos maiores** (S1 `Já conferi:` em toda Q, S3 `verificar` exige as checagens baratas do CI, S6 Issue barrada quando cabe no PR, S8 termos recusados) vão para um fluxo próprio logo depois deste.
- **D5 — observações locais:** as 9 do whatsapp-mcp e do message-standards viram PRs pequenos naqueles repos, inclusive o defeito do `watch_chat.py`. As do Protheus ficam plantadas com gancho "na próxima sessão naquele repo".
- **D6 — decisão pessoal ou de carreira:** pergunta a opinião dele antes da recomendada. Entra.

### Decidido sem você (modo autônomo)

- **D7 — o texto novo das regras injetadas inteiras (11, 12, 16 e 17) mora em arquivo irmão**, com um ponteiro de uma linha na elaboração. Porquê: as elaborações injetadas vivem perto do teto de bytes da abertura, como em outubro.
- **D8 — S2: o padrão da chave `idioma` passa a ser `português do Brasil`.** Porquê: o hook existe desde a 1.43.0, mas é opt-in e a chave nunca foi gravada na conta dele (`grep -c idioma ~/.rainforest/config.json` → 0). Por isso o inglês voltou 6 vezes depois de colhido. O plugin inteiro é escrito em português, e quem quiser outro idioma grava a chave.
- **D9 — S4 entra só como texto neste fluxo:** `skills/modo-dev/SKILL.md:91` mandava gerar o destino com `mktemp`, e o `gate-worktree` barra destino que começa com variável. O texto passa a mandar caminho literal ou a ferramenta Write. A checagem do briefing na portaria vai para o fluxo de D4, porque um gate sobre o texto do prompt tem risco alto de falso positivo: briefing que **descreve** a regra cita a forma proibida.
- **D10 — S5: o `verificarMutacao` aceita HEAD novo quando o diff entre o snapshot e o HEAD toca só `docs/rainforest/estado/<slug>.json` do próprio fluxo.** Qualquer outro caminho continua recusando.
- **D11 — S7: o `iniciar` recusa (exit 2) repo com `docs/plans/*.gates.json` e sem `docs/rainforest/estado/`.** A mensagem aponta o trilho protheus. Repo novo sem nenhum dos dois continua iniciando, como hoje.
- **D12 — #761: endpoints de convite e filiação a organização deixam de contar como publicação** (`orgs/<org>/invitations`, `orgs/<org>/memberships/<login>` e `orgs/<org>/teams/<time>/memberships/<login>`). Porquê: o caso real da Issue é o convite por e-mail, e esses endpoints não publicam texto em lugar nenhum. O critério da Issue pedia mais, "qualquer endpoint fora de `repos/` e `gists`", mas isso derrubaria o caso `726 campo de org com termo barra` (`hooks/testa-gate-publicacao-destino.sh:1103`): a descrição de time da org com termo privado barra de propósito, porque ela pode ficar pública. O critério da Issue é emendado no mesmo passo.
- **D13 — `gate-pergunta-memoria`:** a lista de sessões vivas continua, mas a instrução muda de "pergunte a elas" para "se uma delas cuida do assunto, pergunte só a ela; se não souber qual, pergunte ao usuário — nunca a todas".
- **D14 — versão MINOR, 2.21.0**, porque a revisão muda comportamento (idioma padrão e `iniciar`).
- **D15 — a vigia `revisao-bimestral` não é reagendada.** As vigias estão desligadas desde 2026-10-24 (memória "Rainforest agora é apoio ao dev"); o aviso de dois meses vem da data "Última revisão" na `SKILL.md`, que passa a 2026-12-03.

## Lições que viram texto (por família)

1. **Decisão dita não se reabre** (regra 1, regra 5, brainstorm): `Q` reescrita conserva a ordem e as letras das opções; "resolvo depois" é resposta e vira pendência datada; decisão, recusa ou validação que ele deu vale até ele mudar, e termo recusado sai do texto na hora; resposta ambígua se confirma em uma linha, sem `Q` nova. Origem: ressalva-reaberta-apos-usuario-confirmar-validacao, obs-2026-11-06-insisti-no-conector-claude-ai, horas-repergunta-na-mesma-conversa, termo-recusado-sai-do-texto-na-hora, obs-repergunta-decisao-ja-dada-brainstorm, repeti-pergunta-ja-respondida-e-fato-medido-como-decisao, letra-de-opcao-mudou-entre-rodadas, perguntas-reordenadas-por-prioridade.
2. **Ordem explícita já é a decisão** (regra 16, irmão): ordem de compilar ou implantar leva o aviso de risco em uma linha, sem rodada de `Q`; com roteiro aprovado, decisão técnica reversível segue a recomendada; conselho que só ele executa vai em prosa, sem `Q`; ligar serviço já instalado e parado é fato (regra 15). Origem: ordem-explicita-de-compilar-virou-rodada-de-q, obs-2026-11-18-pedi-ok-ao-emerson-quando-o-luis-ja-tinha-dado, obs-2026-11-12-e2e-rodadas-recomendado, recomendacao-sem-decisao-subiu-como-q, servico-local-parado-subir-antes-de-perguntar.
3. **Varrer antes de dizer que não existe** (regra 16, irmão; regra 12, irmão; depurar): termo dele se procura nas memórias de todos os projetos e nas skills do dono; conjunto declarado completo exige todas as refs e comando que não trunca; relatório alheio que não lista X precisa de controle positivo; sonda usa o endereço que o código consome. Origem: termo-do-usuario-buscar-em-toda-memoria, obs-perguntei-fato-p12-luis-30-10, obs-glpi-auditoria-antes-de-dizer-que-nao-da, cadastro-de-projetos-deduzido-sem-ler-memoria, obs-listagem-de-fontes-olha-branches-nao-mergeadas, fonte-padrao-enviado-sem-conferir-versao, conclui-ausencia-de-licenca-por-relatorio-de-filtro-nao-conferido, obs-2026-11-25-rest-sondada-no-host-errado.
4. **Fato com data e fato que só ele sabe** (regra 16, irmão): decisão antiga é fato datado e se relê contra as posteriores; alvo herdado de ideia plantada ou README é hipótese; texto em nome dele não afirma o que ele não disse; valor visto truncado não vai em célula copiável; pergunta a terceiro em nome dele só para contradição ou regra de negócio sem leitura; ação irreversível com alvo implícito lista todos os candidatos; decisão pessoal pergunta a opinião antes da recomendada (D6). Origem: stec120-recomendei-reembolso-fora-sem-ler-decisao-do-rdv, obs-2026-11-10-smartclient-premissa-sem-perguntar, obs-2026-11-11-avaliei-repo-sem-perguntar-o-criterio, afirmei-por-ele-o-que-ele-nao-faz, valor-truncado-de-print-em-tabela-de-copia, perguntas-ao-po-sem-filtrar-decisao-tecnica, merge-das-mr-ambiguo-mergeei-a-propria-sem-teste, recomendada-sempre-vira-carimbo.
5. **Sessões vizinhas** (regra 17): coordenar é uma mensagem, para a sessão certa; aprovação repassada com o trecho citado vale para leitura e diagnóstico, e envio externo e compilação pedem o ok na janela. Origem: obs-spam-status-sessoes-29-10, reconfirmar-aprovacao-ja-dada-via-sessao-par, broadcast-entre-sessoes-sem-necessidade.
6. **Fluxo** (skills): trazer a `main` antes da última revisão; achado da mesma classe em voltas seguidas pede caso de bateria pela classe; PR só de doc também sobe versão; o commit do estado pós-CI refaz o CI; item de regressão definido e não executado é critério não cumprido; Issue à mão leva o critério de pronto; briefing com redirecionamento só para caminho literal; run autônomo confere a conta nas fronteiras; falha relatada por terceiro pergunta quando e com quais parâmetros; confrontar o verbo do pedido com o que a ferramenta entrega; entregável ignorado pelo git some com o worktree. Origem: obs-2026-11-07-merge-da-main-depois-do-revisar-custa-uma-rodada, obs-2026-11-06-revisor-achou-jsx-tres-vezes, obs-2026-11-07-pr-so-de-doc-tambem-sobe-versao, obs-2026-11-06-estado-empurrado-depois-do-ci-verde, regressao-e2e-dispensada-por-codigo-nao-mudou, obs-2026-11-27-issue-a-mao-sem-pronto-quando, obs-2026-11-11-mktemp-no-criterio-barrado, obs-2026-12-02-briefing-sem-caminho-literal-para-redirecionamento, obs-2026-11-12-run-longo-sem-conta-status, diagnostico-pelo-estado-atual-nao-pelo-momento-do-teste, obs-2026-11-06-picker-nao-entrega-busca, obs-2026-11-16-worktree-de-agente-com-arquivo-ignorado-some.
7. **Deste repo** (CONTRIBUTING): o gêmeo Python do `conferir-entrega`, o bloco gerado dos `agents/*.md` e o `conferir-caixas` antes do push. Origem: obs-2026-12-02-plano-esquece-gemeo-python-do-conferir-entrega, obs-2026-12-02-texto-novo-em-agente-dentro-do-bloco-gerado, obs-2026-12-02-conferir-caixas-barato-antes-do-push.

## Avaliado e descartado

- **Abrir Issue para cada defeito, como em outubro.** Descartado pela D2: a rodada de outubro abriu 12 Issues e precisou de outra rodada só para fechá-las.
- **Gate sobre o texto do briefing na portaria (S4) neste fluxo.** Adiado pela D9, por risco de falso positivo.

## Fora de escopo

- Gates S1, S3, S6 e S8, mais a checagem de briefing na portaria (D4, D9): fluxo próprio, logo depois.
- PRs no whatsapp-mcp e no message-standards (D5): depois do merge deste.
- Colheita no `ideias.jsonl`: no `fechar`, depois do merge.

## Varredura

`docs/rainforest/varredura/2026-12-03-revisao-bimestral-dez.txt`: Issues e PRs casados são as revisões anteriores (#406, #416), o hook de idioma (#401) e o trilho protheus na portaria (#733). Nenhuma Issue aberta além da #761 e da #737 (fora deste fluxo).

## Em aberto

Nada.
