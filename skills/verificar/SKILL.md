---
name: verificar
description: Use no estágio 'verificar' do fluxo rainforest-mind — depois de 'executar' e 'revisar' fechados, roda o critério de cada tarefa do plano contra o artefato real e decide ok ou reprovado. Nunca redige critério novo, só executa o que o plano já definiu.
---

# Verificar

Abre sempre com:

```
node scripts/estado.cjs exigir --slug <slug> --estagio verificar
```

Exit 2 significa que `executar` ou `revisar` ainda não fecharam — pare e
rode o que falta antes, não force `marcar` por cima. A própria saída do
comando nomeia o estágio bloqueado.

Antes de aplicar a regra que sustenta esta skill, leia a **regra 12** em
`skills/rainforest-mind/references/regra-12.md` (a elaboração —
incidentes, cuidados finos — está lá completa). Esta skill é a regra 12
virando estágio do fluxo: mesmo princípio, aplicado a um artefato específico
em vez de a um agente.

## O que valida

Uma tarefa por vez, na ordem do plano (`docs/rainforest/` do fluxo em
curso). O critério de cada tarefa **já veio pronto de lá** — comando exato
e saída esperada, definidos no estágio `plano`. Aqui ele é **executado**,
nunca redigido nem afrouxado: se o plano não deixou um critério
falsificável para alguma tarefa, isso é falha do estágio `plano`, não
licença para inventar um agora — registre a lacuna e trate como critério
não cumprido.

**Validação é rodar o artefato real e olhar a saída.** Suíte relatada
como verde não é evidência; relato de agente (o seu de uma rodada anterior,
ou o de um subagente) não é evidência. Rode o comando do critério, leia a
saída literal, e só então decida. **✅ sem o comando e a saída colados no
relatório = não feito** — vale para o relatório desta skill tanto quanto
para o de qualquer agente despachado.

Quem verifica não afrouxa a régua. Critério que não passou é **reprovado**,
nunca "passou com ressalva", "não afeta o essencial" ou renomeado para
observação. A régua é do plano; quem verifica só lê o resultado dela.

Item definido no plano e **não executado** também é critério não cumprido. Ele só sai como "não executado" com decisão do usuário. "O código não mudou" não basta quando o risco é dado ou chave nova sobre código antigo (regressao-e2e-dispensada-por-codigo-nao-mudou).

## Baterias locais pelo diff

Para escolher quais baterias rodar localmente, use `node scripts/baterias-do-diff.cjs --base <base do fluxo>`: ele lista as `testa-*` que o diff toca. Exit 3 significa dúvida (arquivo que nenhuma bateria cita, ou biblioteca compartilhada) e manda rodar a varredura completa, `bash scripts/varrer-baterias.sh`.

## Quando a mutação fica verde: prove que mutação mudou comportamento

A bateria pode ficar verde por dois motivos: a mutação não mudou nada no comportamento, ou o teste não alcança o ramo mutado. **Antes de "verde" virar achado**, confira que a mutação realmente mudou comportamento — não a bateria, o artefato. Rodar o artefato mutado à mão e ver a saída diferente é o teste barato. Se rodar idêntico, a mutação é neutra e "verde" significa "o código vivo não é testado" — um achado legítimo, mas diferente de "o teste não morde". Só depois que **a mutação de fato mudou o comportamento** é que "bateria verde" significa "o teste falhou em cobrir essa mudança".

## Cuidado nomeado: exit code através de pipe não é exit code

`comando | tail`, `| grep`, `| head` devolvem o status do **último elo do
pipe**, não do comando que importa. `docker build ... | tail -5` pode sair
0 mesmo com o build quebrado, porque o 0 é do `tail`. Quando o exit code é
o próprio sinal do critério, não canalize — capture com
`${PIPESTATUS[0]}` (bash) ou rode sem pipe e leia a saída à parte.

## Validação de mutações (catraca D9)

Antes de `marcar verificar ok` gravar o estado, roda `node scripts/conferir-fluxo.cjs mutacoes --slug <slug>` para validar que cada tarefa do plano com `mutacao:` declarada tem uma bateria que sabe falhar. Saída esperada de cada tarefa: `tarefa N: vermelho` (mutação casou e bateria saiu com exit ≠ 0) ou `tarefa N: pulada (...)` para tarefas com `mutacao: n/a` ou erros de aplicação.

Exit code do subcomando:
- 0: nenhum mutante sobreviveu (todas vermelhas ou puladas)
- ≠ 0: algum mutante sobreviveu (bateria verde com mutação)

Quando um mutante sobrevive, `marcar verificar ok` recusa com exit 2, imprime a saída acima e não grava o estado — é a mesma forma do `executar` quando a catraca de mutação falha.

## Checagens baratas do CI

O `marcar verificar ok` roda também as três checagens que o CI roda antes das baterias (`conferir-versao`, `conferir-glossario --exigir --caminhos`, `conferir-caixas --base <merge-base>`), desde que o repositório tenha `.github/workflows/baterias.yml` e a execução não use `--raiz`. Exit diferente de zero em qualquer uma recusa com exit 2 e mostra o comando e as últimas 20 linhas da saída.

## Teste apagado ou pulado (afrouxa)

O `marcar verificar ok` também roda `conferir-fluxo.cjs afrouxa` sobre o diff que o `revisar` aprovou (da `base` dele ao HEAD medido no `exigir revisar`, na raiz do estado). Recusa com exit 2, listando cada achado, quando um arquivo de teste (`testa-*.sh|cjs|py`, `*.test.*`, `*.spec.*`, `*_test.*`, `test_*.py`) foi apagado, renomeado para um nome que não é de teste, ou ganhou linha com marcador de pulo ou foco (`.skip(`, `.only(`, com `.each` e espaço antes do parêntese; `xit(`, `xdescribe(`, `xtest(`, `@pytest.mark.skip`, `@unittest.skip`, `t.Skip(`, `t.Skipf(`, `t.SkipNow(`, `@Disabled`, `@Ignore`). A lista é fechada: `fit(` e `fdescribe(` ficam de fora, e nome de teste fora daqueles padrões (`FooTest.java`, `foo_spec.rb`) não é visto.

Quando a tarefa faz isso de propósito, ela declara `afrouxa: <por que>` no plano, e o `arquivos:` dela tem de casar o arquivo. O achado declarado sai no stdout e passa. Um `.only(` ou `.skip(` de outra API dentro de arquivo de teste também casa, com o mesmo remédio. Exit 69 (sem `git`) e erro do git (exit 1) também recusam: não medir não é aprovar. Sem `base`/`head` no `revisar`, avisa e segue.

## Território

Para cada fonte tocado pela entrega:

```
node scripts/territorio.cjs estagio verificar --arquivo <fonte>
```

`sem territorio` = só o critério do plano. Com território (formato em
`docs/rainforest/referencia/contrato-territorio.md`), rode cada linha
`comando: <id> <comando resolvido> obrigatorio=<bool>` e leia o exit real,
sem pipe (seção acima).

- Exit 3 do `territorio.cjs` é variável sem valor em `~/.rainforest/territorios/<nome>.json`: pare e diga qual falta. É config do usuário; não se inventa caminho (D6, D7).
- Fecha com a evidência de cada comando no `--json`: `"territorio":{"comandos":[{"id":"<id>","comando":"<comando>","saida":"<saida>","exit":0}]}` (D9).
- Comando obrigatório sem evidência no `--json` = o `marcar` recusa com exit 2 (D5, D9).

## Prova no app

Projeto com skill de verificação própria (`verificacao-por-app`):

```
node scripts/conferir-skill-de-app.cjs detectar --raiz <raiz do projeto>
```

Achou, e a entrega muda tela ou comportamento que o usuário vê: siga a skill
listada (subir, conferir, dirigir a funcionalidade que mudou, guardar a prova,
limpar) e cite a prova no `--json` do fechamento:

```
"prova_app":{"skill":"verificar-loja","funcionalidade":"cadastro-de-produto","evidencia":".verificacao/prova/2026-12-21-cadastro-de-produto"}
```

Entrega que o usuário não vê: `"prova_app":{"nao_se_aplica":"<motivo>"}`. Sem o
campo, ou com `evidencia` que não existe no disco, o `marcar` avisa e grava: por
ora é aviso, não trava. Isso não troca o critério do plano, que continua valendo.

## Fechamento

Todo critério passou:

```
node scripts/estado.cjs marcar --slug <slug> --estagio verificar --status ok \
  --json '{"comando":"<comando>","saida":"<saida>","sensor_externo":"<ferramenta>"}'
```

`sensor_externo` repete o trecho de `comando` que nomeia a ferramenta de fora ou a
bateria (`pytest`, `bash scripts/testa-x.sh`). Dispense só se `comando` já cita
um `scripts/conferir-*.cjs` do próprio plugin; sem um dos dois, o `ok` recusa.

Quando o código vive em outro worktree que não o do estado (ex.: PR para upstream
numa branch criada de `upstream/main`), acrescente `--raiz <worktree do código>` ao
`marcar --estagio verificar`. Sem a flag, a catraca de mutações roda na árvore do
estado e recusa. O caminho não é gravado no estado.

Algum critério falhou:

```
node scripts/estado.cjs marcar --slug <slug> --estagio verificar --status reprovado \
  --json '{"criterio":"...","comando":"...","saida":"...","faltou":"..."}'
```

`reprovado` devolve o trabalho ao estágio `executar` — é o mecanismo da
fluxo, não uma anotação: a tarefa reprovada precisa ser corrigida e
reentrar em `revisar` antes de voltar aqui.

## Condição de parada

Critério que **não pode ser executado neste ambiente** — ferramenta
ausente, acesso que falta, dependência fora do ar — não é dado por
cumprido. Vira `reprovado` com o que faltou nomeado no `--json`, nunca
aprovação por falta de prova. "Não deu para testar, mas o código parece
certo" é exatamente o relato que a regra 12 existe para barrar.
