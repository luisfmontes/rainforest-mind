# Handover: rodada do heredoc (#737, #789, #790)

**Âncora histórica:** a branch `fluxo/heredoc-inverter` nasceu de `56b6cfe4`. Para saber o HEAD atual, rode `git rev-parse origin/fluxo/heredoc-inverter`.

## Onde parou

- O fluxo `2026-12-10-heredoc-inverter` tem o **design aprovado**, em modo autônomo e com as recomendadas: `docs/rainforest/design/2026-12-10-heredoc-inverter.md`, D1 a D13. Próximo estágio: `plano`.
- O worktree é `.claude/worktrees/heredoc-inverter`.
- Motivo da pausa: o contexto da sessão anterior ficou alto. Ela entregou a #794 (PR #798) e a #795 (PR #799, 2.28.0) e fez o levantamento desta rodada, cerca de 400k tokens de subagente. A implementação mexe na lib e em sete gates, e rende mais numa sessão nova.

## O que falta, na ordem

1. **Plano.** Cinco tarefas sugeridas:
   - (1) lib: `classificarDestinoDoHeredoc` (D1 a D6, D10), o `.` só em posição de comando (D7) e uma bateria da lib com as classes;
   - (2) `gate-staging-total`: a segunda leitura "só git" por duas passadas (D9), o `.` em prosa (D7) e a seção nova com as 47 formas e os controles (D11);
   - (3) `gate-fechar-issue`, `gate-subagente-sem-gh` e `gate-worktree`: o mapa sobre o texto mascarado e a classe nova (D8, #789);
   - (4) a fixture `736-b4` do `gate-bateria-sem-timeout` (D6) e a conferência do `gate-publicacao-destino` e do `gate-mensagem-commit`;
   - (5) versão 2.29.0, README e CHANGELOG (D13), mais a Issue própria das quatro formas da D12.
2. Executar, revisar, verificar, fechar e merge. O PR fecha a #737, a #789 e a #790.

## Material pronto (fora do git, na raiz de dados)

Em `~/.rainforest/handoff/2026-12-10-heredoc-inverter/`:
- `proto-core2.cjs`: o protótipo das três classes (V6). `fabricar(lib, opcoes)` com as opções `restoFechado`, `visoresInertes`, `gitFechado`, `restoNaoShell`, `gitViewNoAnalisado`, `fdDuvidoso`, `restoNoTextoTodo` e `restoTokensQ`. É ponto de partida, não código de produção: ele anexa a segunda leitura ao texto, e a D9 pede duas passadas.
- `cobertura.cjs` + `cobertura.json`: as 51 formas reconstruídas das Issues. São a base da seção nova da D11, sem as quatro da D12.
- `heredoc-clone2-instrumentado.cjs`: a lib com o seletor `HEREDOC_MODO` (`atual`, `V5`, `V6`) que a medição usou, e `tokensSeparadosQ`, que entra na V6.
- `classificar2.cjs`, `rodar-gate.cjs`, `candidatos-v6.cjs`: a medição sobre os transcripts. O texto dos comandos reais **não** foi copiado, porque é privado. Para refazer, rode o `extrair.cjs` de novo.

## Números que sustentam o design

- Corpus: 8.625 comandos Bash únicos com `<<` (transcripts desde 01/11). O medidor teve 0 divergências contra a lib real.
- Formas da #737 que barram: hoje 10/51; regra literal 27/51; **V6 47/51**.
- Custo no `gate-staging-total` (V6, 839 comandos em que a máscara muda): 104 bloqueios novos e 43 de hoje que somem, saldo +61 (0,7%). Dos 104 novos, 81 são prosa com `.` no começo de frase, que a D7 conserta.
- Fixtures afetadas, medidas:
  - `testa-gate-staging-total.sh`: 8 casos. Seis voltam pela D10 sem mudar a fixture, e o `R3b` volta pela D5.
  - `testa-gate-bateria-sem-timeout.cjs`: o caso `736-b4`.
  - `testa-gate-mensagem-commit.sh`: 97 ok.
- **NÃO MEDIDO:** `testa-gate-worktree.sh`, `testa-gate-publicacao-destino.sh`, `testa-gate-fechar-issue.sh` e `testa-gate-subagente-sem-gh.cjs`.

## Cuidados

- A regra literal da #737 (`python -`/`node -` analisados) desfaz a #780: não volte a ela (design, "Avaliado e descartado").
- O `gate-subagente-sem-gh` barra o subagente que roda cópia não rastreada de bateria contendo `gh issue comment`. Rode as baterias desses gates na janela principal ou de dentro do worktree.
- Bateria `.sh` nova não pode citar nome de `testa-*.cjs`, nem em comentário (reprova `testa-varrer-baterias`).

## Rascunho do corpo do PR

```markdown
## Resumo
Máscara de heredoc invertida (#737): o corpo de um heredoc é dado só quando vai para um consumidor de lista fechada (`git commit -F`, `gh --body-file`, `cat` para arquivo, leitores). Interpretador não-shell (`python -`, `node -`) continua dado, como na #780, e o staging lê só os trechos `git` dele. Qualquer outro destino é analisado. Os gates da #789 montam o mapa de cwd sobre o texto mascarado. As duas formas da #790 passam a mascarar. Versão 2.29.0.

## Evidência
- Antes: 10 de 51 formas barradas. Depois: 47 de 51 (seção nova da `testa-gate-staging-total.sh`).
- Custo medido em 8.625 comandos reais: +61 bloqueios no staging (0,7%).

## Perigo de merge
**Porta:** mão dupla. **Raio de impacto:** médio — o contrato de sete gates muda.

## Deixado para depois
As quatro formas de código de outra linguagem chamando git (D12) vão para a Issue própria.

Closes #737
Closes #789
Closes #790
```
