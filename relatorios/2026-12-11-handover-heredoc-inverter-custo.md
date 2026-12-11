# Handover: heredoc-inverter volta ao design (custo e cobertura dos gates)

**Âncora histórica:** a branch `fluxo/heredoc-inverter` está em `b7e11476`. Para saber o HEAD atual, rode `git rev-parse origin/fluxo/heredoc-inverter`. Nada foi para a main.

## Onde parou

- O fluxo `2026-12-10-heredoc-inverter` executou as sete tarefas do plano. O revisar reprovou cinco vezes. A quarta e a quinta rodadas foram liberadas pelo Luís depois do teto.
- Em 11/12 o Luís escolheu **voltar ao design** ("pode seguir" sobre a opção recomendada). O motivo é que o padrão não converge: cada revisão acha o gate seguinte.
- O estado do fluxo tem `revisar` reprovado e `executar` reaberto. O impasse completo, rodada a rodada, está em `docs/rainforest/portoes/2026-12-10-heredoc-inverter-impasse.md`.

## O que já está pronto e não muda

- A lib classifica o destino do heredoc em três classes (`inerte`, `naoshell` e `analisado`), e as classes saem de um ponto fixo calculado uma vez por comando, com orçamento.
- Os quatro gates consomem a classe.
- As 47 formas barram.
- A detecção bate com a base nos 112 pares da revisão 4.
- O custo no corpus é de 72 bloqueios novos e 45 que somem, com saldo de 0,31%.
- As oito baterias dos consumidores passaram sobre `990c449e`.
- As catracas 1, 3 e 4 foram re-rodadas sobre o código final e ficaram vermelhas.
- A #801 tem o resíduo da família em três comentários.

## A causa comum das cinco reprovações

A inversão (#737) entrega como **código**, a gates escritos para corpo-dado, texto que antes eles nunca segmentavam. Com corpo grande ou repetitivo, cada gate mostrou um custo próprio, quadrático ou pior. O custo e a cobertura de cada gate sobre corpo analisado entraram rodada a rodada, por achado, e nunca foram desenhados.

| Rodada | Achado |
|---|---|
| 1 | A classificação recursiva da lib era exponencial no número de heredocs |
| 2 | Custo por tamanho; os gates da #789 refazem o ponto fixo a cada heredoc |
| 3 | `cwdDoSegmento` varria o mapa por segmento (fechar-issue e subagente) |
| 4 | `cwdsDoSegmentoGh` (publicacao-destino) somava cópias de cwd e estourava a memória |
| 5 | (a) O mesmo `gh` em cwds distintos é N² no publicacao-destino (`textosDoSegmentoGh` refaz `corposEmbutidos(cmd)` por cwd): 7 KB dão +4,2 s, e 248 KB dão exit 134. (b) **Perda de detecção desde a rodada 3:** `${G} issue close 7` num corpo executado barrava na base e passa no HEAD (`gate-subagente-sem-gh`). (c) Creep: `gate-publicacao-destino.cjs` sem tarefa no plano |

Gate que morre (exit 134 ou timeout) não bloqueia: o `PreToolUse` segue. Segundo a documentação de hooks, o timeout padrão é de 600 s e não barra a chamada.

## O que a nova decisão de design precisa cobrir

1. **Custo de cada um dos sete gates sobre corpo analisado**, desenhado de uma vez. A memória fica por texto e cwd do segmento, e nenhum trabalho por segmento pode refazer o comando inteiro. O alvo é o acréscimo sobre a base limitado também acima do orçamento, ou o limite explícito por tamanho.
2. **Roteiro adversário como bateria, não como script solto**:
   - linhas repetidas;
   - cwds distintos repetidos (`cd d$i` e `cd x` relativo);
   - N grande;
   - heredoc único analisado.

   Deve haver teto de tempo e exit diferente de 134. O payload grande vai pelo stdin, montado dentro do node, porque por argumento passa do limite do Windows (a primeira versão do caso de 13.000 linhas media um payload vazio).
3. **Cobertura de detecção dos segmentos de corpo analisado** com as mesmas checagens do topo (`${G}` na posição do `gh`, no subagente-sem-gh), e um diferencial base contra HEAD de comandos de corpo executado.
4. **Tarefa no plano para o `gate-publicacao-destino.cjs`** (o creep da rodada 5).

## Material

- Roteiros de medição em `~/.rainforest/handoff/2026-12-10-heredoc-inverter/medicao-custo/`:
  - `tempo-todos.cjs`: doze cenários nos sete gates;
  - `tempo-unico.cjs`: heredoc único analisado;
  - `perfil-*.cjs`: perfil de CPU de um gate;
  - `rev5-*.cjs`: os cenários e pares da revisão 5;
  - os do corpus.
- Os roteiros medem contra uma base exportada com `git archive 9d1e9588 | tar -x -C <pasta>`.
- O protótipo, as 51 formas e o corpus estão na mesma pasta de handoff.
- A decisão do Luís de escopar o critério de custo ao orçamento está no `decididos` do estado e na seção "Critério de custo" do plano.

## Próximo passo

Reabrir o `design` do slug, acrescentar a decisão de custo e cobertura (D14 em diante), replanejar e executar no mesmo branch. Depois vem a fila: a #796 com a #793, e em seguida a #797.
