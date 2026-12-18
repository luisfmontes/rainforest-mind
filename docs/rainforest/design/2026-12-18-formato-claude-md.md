# Design: o formato do CLAUDE.md do projeto vence o das regras 1 e 16

Fluxo `2026-12-18-formato-claude-md`. Item 2 da #793, decidido pelo Luís em 18/12 ("recomendado": sim, uma linha na skill).

## Objetivo

As regras 1 e 16 pedem respostas numeradas e uma rodada de `Q1` `Q2` com a recomendada. Num projeto cujo CLAUDE.md pede outro formato (no exemplo da #793, resposta enxuta, no máximo 10 linhas no celular), o CLAUDE.md venceu na prática sem que o plugin dissesse isso. A skill passa a dizer, no núcleo injetado, que o formato do CLAUDE.md vence e o conteúdo das duas regras continua valendo.

## Decisões fechadas

### Decididas pelo Luís

- **D1 — O formato do CLAUDE.md do projeto vence o das regras 1 e 16, e o conteúdo delas continua.** Continua valendo responder todo pedido e subir cada decisão com a recomendada. O que cede é a forma: numeração, tamanho e o rótulo `Q`.

### Decidido sem você (modo autônomo)

- **D2 — A frase mora no núcleo da regra 1, não na elaboração.** O núcleo é injetado em toda sessão, e a elaboração só é lida sob demanda. Se a frase ficasse só em `references/regra-01.md`, a sessão continuaria sem saber da precedência, que é justamente o defeito relatado. A frase entra uma vez, na regra 1, e nomeia a 16. Repeti-la na 16 gastaria orçamento de injeção duas vezes. A folga do núcleo é zero (`hooks/testa-contexto-sessao.sh:741`), então a frase se paga por subtração no próprio núcleo da regra 1, e diz só "CLAUDE.md": vale o do projeto e o do usuário.
- **D3 — A elaboração da regra 1 ganha um parágrafo com o porquê e a origem (#793 item 2).**
- **D4 — Versão PATCH, 2.36.1.** É texto de regra, sem mudança de código.

## Avaliado e descartado

- **Frase na seção "Como este arquivo é lido":** essa seção não é injetada, então a frase nunca chegaria à sessão.
- **Frase valendo para todas as regras:** a #793 trata só do formato das regras 1 e 16, e o conteúdo das outras não é formato.

## Fora de escopo

- **#796** (colheita "coberta pelo texto"): fluxo próprio, depois deste.

## Varredura

`docs/rainforest/varredura/2026-12-18-formato-claude-md.txt`, com os termos `CLAUDE.md do projeto`, `precedência`, `formato` e `793`.
- Só a própria #793 e a #796 tratam do assunto, e nenhum PR ou branch aberto mexe no núcleo da regra 1.
- O PR #821 entregou os itens 1 e 3 da mesma Issue.

## Em aberto

Nada.

## Pronto quando

- O hook real `hooks/foco-session-start.cjs`, rodado no repositório, injeta no núcleo da regra 1 a frase da D1.
- As baterias de teto (`testa-teto-skills`, `testa-contexto-sessao`, `testa-abertura-mod-config`, `testa-plugin-codex`) seguem verdes.
