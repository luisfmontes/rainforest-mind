# Verificação por app: a skill que sobe, dirige e prova cada app

## Objetivo
Dar a cada projeto uma skill própria que diz ao agente como subir o app, usá-lo como um usuário usaria, guardar a prova e limpar o que abriu. O rainforest ganha a peça que cria essa skill e a mantém em dia, e o `verificar` passa a procurar por ela.

## Decisões fechadas
- **D1 — Skill nova `verificacao-por-app`, com dois modos: `criar` e `manter`** — porquê: aprovada pelo Luís (Q1). `criar` lê o projeto e gera a skill dele; `manter` confere se ela ainda bate com o app. Não é extensão do `semear`, que propõe peças e não as gera provadas.
- **D2 — A skill gerada mora no projeto, em `.claude/skills/verificar-<app>/`, e é commitada pelo PR do projeto** — porquê: aprovada pelo Luís (Q2). Quem abre o projeto a recebe junto do código. A pasta tem `SKILL.md`, `funcionalidades/README.md` (índice) e um arquivo por funcionalidade, de 3 a 5 para começar.
- **D3 — `criar` entrevista o repositório, não o usuário** — porquê: regra 16. Cinco perguntas se respondem lendo o código: o que o usuário toca, como sobe, como se dirige, o que se observa, e se duas instâncias convivem. Só sobe pergunta que o repositório não responde.
- **D4 — Formato fixo da skill gerada** — porquê: sem forma fixa não há o que conferir nem manter. O `SKILL.md` tem as seções `## Subir`, `## Conferir`, `## Dirigir`, `## Prova`, `## Limpar` e `## Ajudantes`. Cada funcionalidade tem `## Partes`, `## Como chegar`, `## Como dirigir` e `## Armadilhas`. Todas com conteúdo, sem marcador por preencher.
- **D5 — Um conferidor mecânico, `scripts/conferir-skill-de-app.cjs`, com `detectar` e `conferir`** — porquê: a entrega é quase toda prosa, e o que dá para medir por comando se mede. `detectar` diz se o projeto tem skill de verificação. `conferir` recusa seção faltando ou vazia, marcador por preencher, índice que não bate com os arquivos, e comando que encerra processo por nome.
- **D6 — Skill gerada só é entregue depois de rodar uma vez de ponta a ponta** — porquê: skill nunca executada é rascunho (regra 12). O modo `criar` sobe o app, confere, dirige ao menos uma funcionalidade, guarda a prova, limpa, e confirma que a prova sobreviveu à limpeza.
- **D7 — A verificação nunca usa a base nem a porta de desenvolvimento** — porquê: a base local guarda dado de trabalho do dev. A skill gerada cria banco próprio, usa porta própria, nunca apaga nem reinicia a base existente, e encerra processo só pelo PID que ela mesma abriu. Quando o app não permite duas instâncias, a skill diz isso e manda não dirigir a instância em uso.
- **D8 — A skill gerada cita o nome da variável, nunca o valor da credencial** — porquê: ela é commitada. Senha de administrador de teste é sorteada na hora de subir e morre com o banco. Nenhum passo imprime o `.env`.
- **D9 — `manter` termina em um de três resultados: `limpo`, `mudou` ou `bloqueado`** — porquê: a cobertura fica declarada em vez de presumida. Ele só edita a pasta da skill de verificação e, se o lint do projeto não aceitar um script dela, a configuração do lint (acréscimo de 23/12/2026, ensinado pelo piloto, D12). O que diverge é classificado: texto desatualizado e falha do roteiro se corrigem ali; defeito do app é relatado ao usuário e nunca vira texto novo no mapa.
- **D10 — O `verificar` avisa e não trava** — porquê: aprovada pelo Luís (Q4). Com skill de verificação no projeto, `marcar --estagio verificar --status ok` sem o campo `prova_app` no `--json` imprime um aviso e grava. O campo leva `skill`, `funcionalidade` e `evidencia` (caminho que existe), ou `nao_se_aplica` com o motivo. Vira trava depois do piloto, em outro fluxo.
- **D11 — Contra quem isto protege: o agente apressado e honesto** — porquê: a quarta pergunta do brainstorm. O aviso e o conferidor pegam esquecimento: fechar sem abrir o app, gerar skill pela metade, deixar o índice velho. Ficam fora a prova forjada de propósito, a credencial escondida em texto livre (é do revisor) e a skill escrita à mão com outro formato, que o `detectar` acha e o `conferir` recusa.
- **D12 — A peça é provada num app real antes do merge** — porquê: o piloto aprovado pelo Luís (Q3), um painel web interno com Postgres em Docker, é o que mostra se o método funciona. A skill nova só carrega do cache depois da publicação, então no piloto ela é lida direto do worktree. O painel é dirigido pelas ferramentas do Playwright MCP que a sessão já tem, sem dependência nova no projeto. O que o piloto ensinar volta para o texto antes do merge. O PR do projeto piloto é separado.
- **D13 — Só a jornada provada vai pela tela; massa e limpeza vão por script ou API** — porquê: três observações colhidas (`exclusao-de-dado-de-teste-pela-tela-quando-o-harness-resolvia`, `tela-quando-harness-servia`, `obs-2026-11-16-massa-pela-tela-em-vez-do-harness`) mostram agente gastando turno na tela para o que um script resolvia. A seção `## Dirigir` diz qual é a rota barata do projeto e quando a tela é obrigatória: quando a tela é o que se prova.
- **D14 — Texto próprio, com a origem citada no fim da skill** — porquê: o método veio de ler `create-verification-skill` e `maintain-verification-skill` do pstack (`cursor/plugins`, MIT, commit 6e5454d). Mesmo padrão do `brainstorm` com o `grilling`.

## Avaliado e descartado
- Reaproveitar o contrato de território (`docs/rainforest/referencia/contrato-territorio.md`): ele mora na raiz de um plugin de domínio, casa o projeto por extensão de arquivo e descreve comandos por fonte tocado. A verificação aqui é por app, mora no projeto e descreve uma jornada. O contrato diz em letra que não existe manifesto dentro do repositório de trabalho.
- Adotar a skill `run` nativa do Claude Code no lugar: ela sobe o app e procura skill do projeto que já cubra isso, mas não gera a skill, não tem mapa de funcionalidades nem guarda prova. As duas convivem: a descrição da skill gerada diz que ela sobe o app, e assim serve à `run`.
- Criar `commands/verificacao-por-app.md`: `scripts/testa-comando-homonimo.cjs` recusa comando com nome de skill, porque o comando esconde a skill.
- Instalar Playwright como dependência do piloto: o projeto não tem teste de navegador e o MCP da sessão já dirige a tela.

## Fora de escopo
- Skill de verificação dos outros apps (app de celular vem depois; projeto com plugin de domínio que já tem teste de tela fica com o dele).
- Transformar o aviso em trava.
- Rodar a verificação por app no CI do projeto.
- Agendar o modo `manter`.

## Varredura
docs/rainforest/varredura/2026-12-21-verificacao-por-app.txt — nenhuma Issue, PR ou branch trata de verificação por app. Achou as três observações sobre usar a tela quando o script servia, que viraram a D13, e o agente `auditor-de-ui` (PR #830), que lê prints prontos: os prints guardados em `## Prova` servem de entrada para ele, e nenhum dos dois substitui o outro. Em `scripts/estado.cjs`, 46 decisões antigas seguem intactas; o aviso da D10 entra depois da catraca e não muda nenhuma recusa.

## Em aberto

Nada.
