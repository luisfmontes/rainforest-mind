# Reprovado: o laço

<!-- indice -->
**Índice** — arquivo longo: quem parou no meio não leu o laço inteiro. Seções na ordem; cada item é o começo da seção, sem a marcação:

- Cada volta
- Teto
- O que o laço não protege
- Flaky
- Teto de despachos
<!-- /indice -->

Design: `docs/rainforest/design/2026-10-10-laco-executor-revisor.md`
(enxerto do `execute` do plugin `wildz-data`, de Rafael Siqueira).

Revisor que reprova devolve o trabalho ao executor **sem esperar o usuário e
sem a mão da janela na crítica**. A janela principal gira o laço até o
revisor dar `ok`, até o teto, ou até um achado de design (D1).

Com a chave `executar-autonomo` ligada, cada parada daqui (achado `[design]`, teto, `flaky`, teto de
despachos) avisa por `PushNotification`, e fora delas o fluxo segue até o merge sem perguntar:
`skills/executar/references/modo-autonomo.md`.

## Cada volta

1. `marcar --estagio revisar --status reprovado` como sempre — ele exige o
   veredito `reprovado` gravado pelo hook e reabre o `executar`.
2. Extraia a crítica:

   ```
   node scripts/critica-do-revisor.cjs --slug <slug>
   ```

   | exit | o que fazer |
   |---|---|
   | `0` | segue para o passo 3 com a saída como está |
   | `3` | achado `[design]`: **pare o laço** e leve a crítica ao usuário — o executor não pode mudar decisão (D5) |
   | `4` | não há `reprovado` gravado, ou ele veio sem achado: o laço não tem o que ler; o revisor não fechou o contrato de veredito |
   | `69` | transcrito sumiu: bloqueio de ambiente (regra 14), anuncie e pare |

   A saída `0` é o redespacho: só ela vai ao briefing do executor. Achado
   `[preexistente]` aceito sai do redespacho e vai ao stderr numa de duas
   seções. `## Preexistentes no arquivo da entrega (...)`: o arquivo é tocado
   pelo diff, e a janela principal manda a correção ao executor na volta
   seguinte, num bloco próprio, ou registra no design como resíduo aceito, com
   o porquê. Nunca abre Issue. `## Preexistentes (não são da entrega — Issue, não
   correção)`: o arquivo está fora do diff, e a janela abre a Issue. A comparação com a volta
   anterior não sai mais na crítica: `node scripts/critica-do-revisor.cjs --slug <slug> --comparacao`
   imprime só o bloco `## Comparação com a volta anterior`, e ele vai no briefing
   do **revisor** da volta seguinte, nunca no do executor (D10a do lote 6).

3. `node scripts/estado.cjs exigir --slug <slug> --estagio executar` — é ele
   que aplica o teto; exit 2 encerra o laço (veja **Teto**). Passando,
   redespache o executor: **despacho novo** (`isolation: "worktree"`, nunca
   `SendMessage` — regra 11), base = HEAD do worktree do fluxo, briefing
   original **mais** um bloco `## Achados do último revisor` com a saída do
   passo 2 colada **literal**. Só a última crítica, nunca o histórico das
   voltas anteriores; nenhuma paráfrase sua (D3). Se o achado volta na **mesma
   classe** em voltas seguidas, mesmo em outro arquivo, o bloco ganha uma linha
   sua nomeando a classe, e a volta seguinte pede caso de bateria gerado pela
   classe (todo contexto em que o padrão aparece), não pela instância. Tapar a
   forma da última crítica deixa a classe voltar
   (obs-2026-11-06-revisor-achou-jsx-tres-vezes).
4. Integre pelo `node scripts/integrar-tarefa.cjs`, que roda o
   `conferir-entrega` e a catraca de mutação (com o flake gravado, seção
   Flaky), feche o `executar` e rode o revisor de novo.

## Teto

O laço não conta nada: quem conta é o `estado.cjs` (`TETO_TENTATIVAS = 3`).
Depois da 3ª reprovação, o `exigir --estagio executar` do passo 3 recusa
(exit 2); a próxima volta só com
o impasse escrito em `docs/rainforest/portoes/<slug>-impasse.md`, a palavra do
usuário e `liberar --estagio revisar --rodada-extra "<o que ele disse>"` (D2).

## O que o laço não protege

Revisor errado. Achado falso gasta voltas até o teto — o teto é o limite
desse custo, não um juiz do revisor (D4).

## Flaky

Design: `docs/rainforest/design/2026-10-10-flaky-teto.md` (D2 a D17).
Bateria instável aprova ou reprova entrega por acaso. Por isso, no passo 4
da volta, você **não** roda a bateria nem a catraca à mão: a integração de
cada tarefa é `node scripts/integrar-tarefa.cjs`, que roda a catraca pelo
`conferir-fluxo.cjs mutacoes --gravar-flake`, e esse repassa `--slug` e
`--tarefa` ao `conferir-mutacao.cjs` (#498). A bateria da tarefa roda ali,
primeiro no fonte íntegro e depois com a mutação.

A nova tentativa mora nesse script, nunca na sua prosa (D4): o exit **vale
depois dela**. Bateria verde só na nova tentativa grava um flake no estado
(`node scripts/estado.cjs registrar-flake`); falha ao gravar o flake é só
aviso e não muda o exit. O `verificar` roda a mesma catraca sem
`--gravar-flake`: o laço do flaky é `executar` e `revisar`. Tarefa com
`mutacao: n/a` não tem bateria declarada, e por isso não tem flake.

O mesmo gate (tarefa mais bateria) que só passa na nova tentativa em duas
voltas seguidas é terminal. A saída da integração não mostra isso (ela só
imprime `tarefa N: vermelho`): quem avisa é o `marcar --estagio executar
--status ok`, que recusa com exit 2 enquanto houver flake terminal, nomeando
a tarefa e o gate. Feche então com:

```
node scripts/estado.cjs marcar --slug <slug> --estagio executar --status flaky
```

Feche assim e **suba ao usuário**: `flaky` não é reprovação e não consome
`TETO_TENTATIVAS` (D6). O `exigir --estagio executar` recusa até a palavra
dele e o `estado.cjs liberar --slug <slug> --estagio executar`, que vale uma
rodada. Flake de uma volta só fica gravado e o laço segue.

## Teto de despachos

O hook `hooks/gate-teto-despachos.cjs` conta todo despacho de agente da
sessão no fluxo ativo (inclusive o que a portaria nega) e nega, com exit 2, o despacho
que passa do teto. O teto padrão, `max(40, 1,5 × tarefas do plano)`, vale quando
o plano não declara outro; o plano declara com `teto-despachos: N` no cabeçalho (veja
`skills/plano/references/teto-despachos.md`). Não há liga/desliga nem
variável de escape (D15). A única porta acima do teto, com a palavra do
usuário:

```
node scripts/estado.cjs liberar-teto --slug <slug> --motivo "<o que ele disse>"
```

Sessão nova no mesmo fluxo começa do zero (#812). Cada liberação soma +10
despachos ao teto de cada sessão e grava o motivo no estado; o
`--motivo` vazio é recusado. Subagente com despacho negado não pede liberação:
pare e reporte à janela principal.

**Não protegem**, na ordem do D3: bateria **determinística** que mede a coisa
errada (é da catraca de mutação, não do flaky) e agente despachado **fora de
fluxo** (é da portaria; o teto nem o conta).

## Base antes da última volta

Antes de despachar o revisor da última volta, rode `git fetch` e, se a `origin/main` andou nos arquivos do diff, traga-a (merge ou rebase) para a revisão cobrir também a resolução. Trazer a base depois do `revisar ok` faz o `verificar` recusar por código alterado depois da revisão, e custa uma volta inteira (obs-2026-11-07-merge-da-main-depois-do-revisar-custa-uma-rodada).
