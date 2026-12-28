# Impasse: 2026-12-26-rainforest-conduz-protheus

Três revisões reprovaram. O teto recusa a próxima sem a palavra do dono do repositório.

| revisão | causa | consertado em |
|---|---|---|
| 1 | trava de extensão cega a grafias do shell; rastro local incompleto; critério cortado no plano do time | `5c5b4f56` a `23ab6826` |
| 2 | filtro de credencial sem modelo de ameaça; `verify` antigo aceito no `fechar`; retomada em outra máquina | `cc5fbf60` a `42af2235` |
| 3 | comentário de shell lido como argumento; gates de máquina antigos aceitos no `fechar` | depois de `dd52fca7` |

**Leitura:** a terceira não repete a segunda. A área B, que reprovou pelo filtro de credencial, passou.
As duas médias que restam têm causa única cada uma: o leitor da extensão não separa comentário de
comando, e só o `verify` guarda o commit que conferiu.

**Opções para a próxima rodada:**

- **A (recomendada)**: consertar os achados abaixo e fazer uma revisão extra.
- **B**: tirar a trava de extensão (D5) desta entrega e revisar só o resto.
- **C**: fechar o trabalho sem merge.

## 3ª revisão: área A (trava de escrita)

1. **[média]** Comentário vira argumento: em repositório conduzido, `# do not touch x.prw` antes de um
   `grep`, ou `cp a b # backup do fonte.prw`, sai 2. Vale para Bash e PowerShell.
2. **[baixa]** Repositório não conduzido com mapa instalado paga um `git` por pasta: `touch` de 20
   `.prw` em 20 pastas vai de 0,5 s para 6 a 7 s.
3. **[baixa]** `git -C <pasta> mv a.prw b.prw`, com o cwd fora do repositório, sai 0.

## 3ª revisão: área B (gates do time)

Aprovada, com dois baixos.

1. **[baixa]** `failures` antigo de `tests_unit` sobrevive sob `status: ok`.
2. **[baixa]** `patch` antigo de `deploy` sobrevive quando o gate é regravado.

## 3ª revisão: área C (fechamento e retomada)

1. **[média]** Código commitado depois do `verify`, com só o `verify` regravado: o `fechar` sai 0 com
   `compile`, `lint`, `code_review`, `deploy` e `evidence` do código antigo.
2. **[baixa]** A retomada em outra máquina regrava a aprovação do design que já está no git.
3. **[baixa]** Commit de aprovação que o git não lê só avisa.
4. **[baixa]** O comando do passo de fechamento mostra a pasta ignorada, não os arquivos dela.

## 4ª revisão (rodada extra, `f6d1f2aa`)

Áreas B e C aprovadas. A área A reprovou por um achado médio novo:

1. **[média]** No PowerShell, em repositório conduzido, `cp -Destination <pasta de fora> <origem.prw>` sai 2
   e a base deixava passar. O laço de `cp`/`mv` toma o último posicional, a origem, como destino.
   Conserto medido em cópia: incluir `ehPowerShell` na condição de `hooks/gate-worktree.cjs:1401`. As 4 cópias
   para fora voltam a passar, e as 7 escritas dentro do repositório seguem barradas.
2. **[baixa]** `fd cp -t f` é lido como `cp`, e a fixture do `info/exclude` não usa a forma real.

**Opções:**

- **A (recomendada)**: consertar o médio com caso de teste e revisar só esse conserto.
- **B**: tirar a trava de extensão (D5) desta entrega.

## 5ª revisão (`2d7f276f`)

Reprovada, de novo só pela trava. O conserto da 4ª trouxe regressão no PowerShell, em repositório sem mapa:

1. **[média]** `Get-Help cp -Detailed`, `Get-Alias cp -ErrorAction SilentlyContinue` e
   `wsl cp -Destination <fora> <fora>/a.txt` saem 2 no checkout principal. Na base saem 0.

**Aplicada a opção B.** A trava saiu, e `gate-worktree.cjs` voltou ao conteúdo da base. O trabalho está
na branch `fluxo/trava-extensao-guardada`. D5 e D6 foram reescritas, e a tarefa 7 virou texto.
