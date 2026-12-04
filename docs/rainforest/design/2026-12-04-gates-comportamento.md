# Gates de comportamento do semear: S6 barra Issue que cabia no PR, S8 avisa termo recusado

## Objetivo
Fechar as duas famílias do semear de 2026-12-03 que a medição mostrou que um gate pega com pouco falso positivo:
- **S6:** Issue aberta para defeito de arquivo que o PR em curso já toca.
- **S8:** termo que o Luís já recusou ("SmartClient" desktop) reaparece no texto do modelo.

S1 e S4 saem descartados, com a medição registrada. Fluxo de comportamento de D4 do design `2026-12-03-revisao-bimestral-dez`. As decisões são da sessão, aplicadas pela recomendada ("recomendado vc ta no automatico. esse repositorio é seu.", 2026-12-04).

## Decisões fechadas
- **D1 — S6 barra `gh issue create` quando o corpo cita caminho de código que está no diff da branch** — porquê: no histórico desde 2026-10-05, 31 de 57 Issues com diff recuperado disparariam a condição. Na amostra, o falso positivo foi de 2 em 15, e caiu para 1 em 13 na variante "só código" (V2, ignorando `docs/` e teste). A preferência do Luís já está gravada na memória `issue-so-para-defeito-do-repo`: erro do trabalho em curso se corrige na branch, sem Issue.
  - **Caminho de código:** caminho relativo com extensão de código (`.cjs`, `.js`, `.mjs`, `.ts`, `.sh`, `.py`, `.ps1`, `.prw`, `.tlpp`), fora de `docs/`. Bateria (`testa-*`, `test_*`, `*.test.*`) não conta. Um `:linha` colado no caminho é aceito e removido antes de comparar.
  - **Diff da branch:** `git diff --name-only <merge-base HEAD origin/<padrão>>..HEAD`, mais as mudanças rastreadas ainda não commitadas.
  - **Saída explícita:** uma linha `Fora deste PR: <motivo não vazio>` no corpo libera. A mensagem de recusa ensina essa linha.
- **D2 — S6 não age fora da branch de trabalho do mesmo repositório** — porquê: são os falsos positivos de outra natureza que a medição achou. Passa em silêncio quando:
  - a branch é a padrão, ou o HEAD está destacado (diff vazio por definição);
  - `--repo dono/repo` aponta para outro repositório que não o `origin` do cwd (Issue de outro repositório que cita arquivo homônimo);
  - o corpo é ilegível (variável, `$(...)`, arquivo ausente);
  - o gate está desligado (`ligado('gate-issue-no-pr')` = false).
- **D3 — S8 é aviso ao modelo, uma vez por turno, no Stop** — porquê: na variante estreita, o falso positivo foi de 1 em 15 (cerca de 7%), com 63 disparos e cobertura de 3 dos 4 eventos. Um hook de Stop não tem canal para avisar o modelo sem barrar. Por isso o aviso é um `decision: block` com o motivo, e o `stop_hook_active` do harness libera o turno seguinte: o modelo lê, corrige ou segue. O custo de um falso positivo é um turno a mais, nunca uma trava. Não roda em subagente (payload com `agent_id`).
- **D4 — a lista de termos mora em `hooks/termos-recusados.json`** — porquê: entrada nova não exige código. Cada termo leva `uso` (regex da variante estreita: preposição ou verbo de uso antes do termo), `exclusoes` (negação, remoção, meta e link/porta), `flags`, `motivo` e `fonte` (a memória que registrou a recusa). A lista começa só com SmartClient: a medição não diz como outros termos se comportariam.
- **D5 — S1 descartado** — porquê: o gate dispararia em 4.535 turnos com `Q` desde 2026-10-05. Na amostra, 11 de 15 eram decisões legítimas. Ele só cobra o formato da linha, então `Já conferi: nenhum` passaria, e os dados não mostram que ele teria evitado nenhuma das 10 ocorrências. As variantes por compactação e por repetição pegam 0 e 1 das 21 correções do usuário.
- **D6 — S4 (portaria barrando briefing) descartado** — porquê: 13 dos 34 disparos (38%) seriam falso positivo, 11 deles briefings que só descrevem a regra, incluindo o da própria medição. O gate de execução (#580 D1) já barrou 10 dos 12 casos reais posteriores a ele. O caso de 2026-12-02, em que o executor gerou o redirecionamento sozinho, não passa por gate de prompt.

## Avaliado e descartado
- **S6 só pelo primeiro caminho citado (V1):** 17 disparos, mas perde 5 verdadeiros da amostra. O recall cai demais.
- **S8 pela condição ampla (qualquer menção):** 120 disparos com 7 de 15 falsos positivos (correção, meta, título de link, tabela de portas).
- **S4 com `mktemp` na condição:** dispararia em 519 prompts, quase todos orientação legítima.
- **Hash de base com comprimento diferente de 40 (S4, item b):** 249 disparos, e a amostra de 8 era toda legítima. Os 3 eventos de hash da família tinham 40 caracteres.

## Fora de escopo
- A reincidência de família em PR diferente (#693–#708) e a Issue criada da `main` (#475, #737): o S6 por arquivo não as vê, e pegá-las pede outro mecanismo (memória por família), não um gate de comando.
- Outros termos na lista do S8: só entram com registro de recusa.

## Varredura
docs/rainforest/varredura/2026-12-04-gates-comportamento.txt — nenhuma Issue ou PR aberto. Casaram as observações das famílias S8 (5, de 2026-10-06 a 2026-11-28) e duas ideias do `gate-pergunta-memoria` sobre marcador e filtro de projeto, que ficam fora porque o S1 foi descartado. A medição completa (medidores, controle positivo e amostras) está em `docs/rainforest/pesquisas/2026-12-04-gates-comportamento-medicao.md`.

## Em aberto
- Nada. As seis decisões foram tomadas pela sessão e vão em "Decidido sem você" no PR, para veto.
