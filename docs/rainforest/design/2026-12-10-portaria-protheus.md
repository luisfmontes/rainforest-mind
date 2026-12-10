# Portaria barra agentes do fluxo rainforest em repositório Protheus (#795)

## Objetivo

Em repositório do trilho protheus, a portaria nega com exit 2 o despacho de `planejador`, `executor`, `revisor` e `tester` do rainforest e aponta o equivalente do plugin protheus. É a família de falha mais repetida do `/semear` (12 observações, a última de 2026-12-07), e a #794 mediu o custo: 300M de `tester` avulso num repositório Protheus numa semana só.

Brainstorm conduzido em modo autônomo: o Luís mandou seguir pelas recomendadas até o merge. Toda decisão abaixo é **decidida pela sessão** e fica marcada no PR para veto.

## Decisões fechadas

- **D1 — "Repositório Protheus" é o mesmo critério que o `iniciar` já usa: `detectarTrilho(raiz) === "protheus"`** — `docs/plans/*.gates.json` na raiz, sem `docs/rainforest/estado/`. Porquê: o `estado.cjs iniciar` recusa esse repositório desde a 2.21.0 (revisao-bimestral-dez D11, `scripts/estado.cjs:2746`). A portaria só alcança o mesmo ponto pela porta do despacho. Um critério único mantém as duas recusas coerentes: o repositório que não abre fluxo rainforest também não recebe os agentes do fluxo. (Decidido pela sessão.)
- **D2 — A negação vale para os quatro agentes do fluxo, com ou sem o prefixo `rainforest-mind:`** — `planejador`, `executor`, `revisor` e `tester`. Porquê: são os papéis que têm equivalente no trilho protheus. O log de 2026-12 mostra `tester`, `executor` e `revisor` liberados no repositório Protheus. O nome nu entra porque a portaria normaliza o prefixo antes de qualquer decisão (`normalizarNomeAgente`), e o plugin protheus não tem agente com esses nomes. Ficam liberados `documentador`, `depurador`, `arqueologo`, `auditor-de-seguranca`, `resolvedor-de-build` e os nativos (`general-purpose`, `Explore`). (Decidido pela sessão.)
- **D3 — A recusa vem antes do manifesto e não depende de fluxo aberto, de `leve` nem do trilho protheus aberto para a branch** — ela entra logo depois da checagem de agente-folha em `main()`. Porquê: o despacho de 07/12 passou porque o trilho protheus estava aberto para a branch (`protheusLibera`), e foi exatamente isso que liberou o escritor do rainforest dentro do fluxo protheus. A recusa é sobre **qual plugin** atende o repositório, não sobre o estágio. (Decidido pela sessão.)
- **D4 — A mensagem nomeia o equivalente de cada um** — `planejador` → `/protheus:plan`; `executor` → `protheus:protheus-implementer` (via `/protheus:implement`); `revisor` → `protheus:protheus-reviewer` e `protheus:protheus-spec-reviewer`; `tester` → `/protheus:test-web` (E2E de tela) ou `/protheus:qa`. A mensagem também diz como liberar: criar `docs/rainforest/estado/`, que marca o repositório como misto. Porquê: a skill `test-web` do protheus cobre o E2E que o `tester` fazia em 02–04/12. A saída de repositório misto é a mesma que o `iniciar` já imprime. (Decidido pela sessão.)
- **D5 — A negação grava linha `deny` no `despachos.jsonl`, como as outras** — `gravarDespacho(raiz, "deny", ...)` antes do `negar`. Porquê: o log é a trilha que o `/semear` e a #794 leram. Uma negação sem linha esconde a reincidência. (Decidido pela sessão.)
- **D6 — Bateria própria, `hooks/testa-portaria-protheus.cjs`, com controle positivo e mutação** — nove casos, em repositório temporário:
  1. `.gates.json` na raiz + `rainforest-mind:executor` → exit 2 com `/protheus:implement` na saída;
  2. o mesmo com `tester` nu → exit 2;
  3. `revisor` → exit 2;
  4. `planejador` → exit 2;
  5. `protheus:protheus-implementer` → não nega por este motivo;
  6. `rainforest-mind:documentador` → não nega por este motivo;
  7. repositório sem `.gates.json` com `rainforest-mind:executor` → não nega por este motivo;
  8. repositório com `.gates.json` **e** `docs/rainforest/estado/` (misto) → não nega por este motivo;
  9. a linha `deny` aparece no `despachos.jsonl`.

  A mutação desliga a checagem de `"protheus"` e os casos 1–4 ficam vermelhos. Porquê: o critério da #795 pede a bateria e a mutação. Bateria `.cjs` roda no CI (#335). (Decidido pela sessão.)
- **D7 — Versão MINOR (2.28.0), com README, CHANGELOG e a referência da regra 10 atualizados** — é trava nova pela tabela do CONTRIBUTING. A regra 10 (`regra-10-portaria.md`) ganha uma linha sobre a recusa. Porquê: mudou regra e versão, e o README acompanha a entrega no mesmo commit. (Decidido pela sessão.)

## Avaliado e descartado

- **Chave de config `protheus-rainforest-livre` (proposta na #795):** descartada. O repositório já tem uma saída: criar `docs/rainforest/estado/` o torna misto, e com isso o `detectarTrilho` devolve `"rainforest"` e libera o `iniciar` e a portaria juntos. Uma chave a mais criaria um segundo jeito de dizer a mesma coisa, que pode divergir do `iniciar`, porque a chave valeria para um e não para o outro.
- **Recusa no `estado.cjs iniciar` (também na #795):** já existe desde a 2.21.0 (`scripts/estado.cjs:2746`, D11 da revisao-bimestral-dez). Nada a fazer.

## Fora de escopo

- **Repositório multi-cliente com `.gates.json` só na pasta do cliente** (`<cliente>/docs/plans`): o `detectarTrilho` devolve `null` ali, e o `iniciar` também não recusa. Estender a detecção muda o `aviso-fluxo` e o `aviso-fluxo-shell`, que usam o mesmo `detectarTrilho`. Nenhuma das 12 observações veio desse repositório. Se aparecer, vira Issue própria.
- **Recusar ou baratear o E2E de tela por `general-purpose`** (1,18 bi na #794): o E2E é trabalho legítimo. Escolher como fazer é decisão do dono do repositório, não trava do plugin.

## Varredura

`docs/rainforest/varredura/2026-12-10-portaria-protheus.txt`: as #728, #729 e #732 (trilho protheus na pasta do cliente, em monorepo e em repositório misto) já foram fechadas pela 2.17.1 e pela 2.18.0. Elas tratam de **liberar** o escritor do trilho protheus. Esta entrega é a direção oposta: barrar os agentes do rainforest. As observações `obs-2026-09-22-planejador-rainforest-no-fluxo-protheus`, `obs-2026-09-17-ams-sem-trilho-protheus` e `obs-2026-09-29-demanda-fora-do-trilho` confirmam a família. O `deriva` de `hooks/portaria.cjs` lista D1 da portaria-publicacao e D2 da zerar-issues-21 (`protheusAberto` nos dois trilhos) intactas. Este design as herda: a recusa nova não toca o `protheusLibera`, ela vem antes dele.

## Em aberto

- (vazio)
