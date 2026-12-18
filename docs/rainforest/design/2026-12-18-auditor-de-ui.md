# Design: agente `auditor-de-ui`, auditoria de usabilidade de app que só aponta

Fluxo `2026-12-18-auditor-de-ui`. Issue #825. O desenho foi combinado com o Luís em 18/12, na sessão do Quaselionário, e a Issue o registra. Ele liberou o início no mesmo dia.

## Objetivo

O plugin não tem agente nem skill de usabilidade de app. `impeccable`, `apple-design` e `emil-design-eng` são para web, e o plugin oficial `dart-flutter` cobre layout e código, não usabilidade. No Quaselionário, o Luís achou a interface "não ruim, mas desconfortável" e não tinha como transformar isso em uma lista verificável. O `auditor-de-ui` lê os prints das telas e o código da interface e devolve achados com severidade, tela e `arquivo:linha`, cada um preso a uma regra nomeada da régua.

## Decisões fechadas

### Decididas pelo Luís

- **D1 — Só aponta, nunca conserta.** O formato é o do `auditor-de-seguranca`: sonnet, `disallowedTools` com as ferramentas de escrita, e `escreve: false` no manifesto. O conserto vai pelo fluxo normal (executor e revisor).
- **D2 — Régua própria e curta, embutida no agente.** Não depende de skill externa: carregar duas skills de cerca de 650 linhas a cada uso custa caro. A régua sai de duas fontes MIT, com crédito:
  - `guanyang/open-agent-hub` `skills/ui-ux-pro-max`, com as cinco prioridades: Acessibilidade, Toque e interação, Layout no celular, Formulários e retorno, e Navegação;
  - `hamen/material-3-skill` `skills/material-3`, com o método da seção "MD3 Compliance Audit": nota por categoria, críticos e avisos.
- **D3 — Sem Playwright.** Os prints vêm de um teste do Flutter que desenha cada tela em 390x844 e salva PNG, com as fontes carregadas. O agente lê os PNGs e o código.
- **D4 — Genérico para app, com Flutter primeiro.** Nada no agente cita o Quaselionário.

### Decidido sem você (modo autônomo)

- **D5 — O agente não gera os prints.** Gerar PNG é escrever arquivo, e a D1 proíbe. O briefing traz a pasta dos PNGs.
  - Sem prints, o agente audita só pelo código, marca os achados que dependem de ver a tela como `LACUNA` e devolve, no relatório, a receita do teste de captura para a janela principal criar pelo fluxo.
  - A receita fica no agente: carregar as fontes do app e as de ícone, tamanho 390x844 com `devicePixelRatio` fixo, um `pumpWidget` por tela e `matchesGoldenFile`.
- **D6 — Cada regra da régua tem id, o critério verificável e a fonte com `arquivo:linha` no commit lido.** Regra sem número na fonte entra com o texto da fonte, sem número inventado. É a regra 12: o critério vem pronto, não é construído por quem audita.
- **D7 — Forma do achado,** no molde do `auditor-de-seguranca` (e):
  - `[id] título`, `tela`, `arquivo:linha`, `evidência CONFIRMADO|INFERIDO|LACUNA`, `severidade alta|media|baixa`, `por quê`;
  - `CONFIRMADO` exige o trecho de código, ou a medida lida no PNG, colados no achado;
  - no fim, uma nota de 0 a 10 por categoria e as listas de críticos e avisos, no método do MD3 Compliance Audit.
- **D8 — Severidade tem critério:**
  - `alta`: impede ou engana o uso, como alvo de toque inalcançável, ação destrutiva sem confirmação, estado de carregamento que some antes de ser lido ou texto ilegível;
  - `media`: atrapalha o uso frequente, como alvo pequeno mas usável, retorno ausente numa ação comum ou navegação sem saída clara;
  - `baixa`: desvio do padrão sem dano demonstrado.
- **D9 — Manifesto:** `estagios: ["design", "revisar"]` e `escreve: false`. Em `design`, ele audita a interface que já existe antes do desenho de uma mudança; em `revisar`, confere a entrega. `effort: high`, por ser trabalho de julgamento, como o `auditor-de-seguranca`.
- **D10 — O agente leva os mesmos blocos gerados dos outros:** `ponte-codex` e o perfil de trabalho, este aplicado por `scripts/perfil.cjs --aplicar`.
- **D11 — Bateria própria, `scripts/testa-auditor-de-ui.sh`,** no molde da `testa-auditor-de-seguranca.sh`. Ela confere:
  - as cinco categorias com regras;
  - cada regra com fonte e `arquivo:linha`;
  - a forma do achado;
  - a proibição de escrita no frontmatter;
  - a receita do teste de captura com fonte carregada;
  - os dois créditos;
  - a `description` cabendo no orçamento.
- **D12 — Os dois repos entram no livro de repos** com o veredito "Instalar -> Enxertar: enxerta".
- **D13 — Versão MINOR,** porque entra um agente novo.

## Avaliado e descartado

- **Instalar as duas skills e mandar o agente carregá-las:** descartado pela D2, por custo.
- **Playwright ou navegador:** descartado pela D3.
- **O agente roda `flutter test --update-goldens`:** escreveria os goldens no repositório auditado, o que contradiz a D1. A D5 resolve isso.

## Fora de escopo

- O teste de captura do Quaselionário e a auditoria dele: são trabalho da sessão do Quaselionário, num fluxo dela, depois da versão publicada.
- Web: os agentes e skills de web já existem.

## Varredura

`docs/rainforest/varredura/2026-12-18-auditor-de-ui.txt`, com os termos `auditor-de-ui`, `usabilidade`, `Flutter`, `825` e `interface`. A única Issue aberta achada é a própria #825, e nenhum PR ou branch trata do assunto.

## Em aberto

Nada.

## Pronto quando

- `agents/auditor-de-ui.md` existe com a régua das cinco categorias, a forma do achado, a receita de captura e os créditos.
- `bash scripts/testa-auditor-de-ui.sh` sai 0.
- As baterias de agentes (`testa-agentes-effort`, `testa-agentes-folha`, as `testa-portaria-*` e `perfil.cjs --conferir`) saem 0.
- O manifesto `.rainforest/agentes.padrao.json` declara o agente.
