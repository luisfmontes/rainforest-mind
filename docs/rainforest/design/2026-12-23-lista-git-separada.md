# Leitura de git em lista: separar comandos, pular opção e não ler frase como caminho (#846)

## Objetivo

O `gate-staging-total` erra em três formas de script de outra linguagem que chama o git por lista. Medido em `8d73e063` (2.44.2), com o gate real num repositório com arquivo sujo:

| id | corpo do script no heredoc | esperado | veio | o que o gate leu |
|---|---|---|---|---|
| e2 | `s.run(['git','status']); s.run(['git','add','-A'])` | 2 | 0 | `git status git add -A` |
| f1 | `spawnSync('git',['add','a.txt'],{cwd:'.'})` | 0 | 2 | `git add a.txt .` |
| f3 | `print('veja a pasta docs/git', ['add','-A'])` | 0 | 2 | `git add -A` |

A mesma medição achou um furo que a issue dava como coberto: `{cwd: 'x', args: ['add','-A']}` já sai 0 hoje (lido como `git x add -A`), e também com `cwd: dir` e `cwd: path.join(a, 'b')`. A e2 também aparece dentro de uma string só: `os.system('git status && git add -A')` sai 0.

O pedido veio de outra sessão do Luís, em modo autônomo. Toda decisão abaixo é **decidida pela sessão** e fica marcada no PR para veto, menos a emenda de D1 e D2, que o Luís aprovou em 2026-12-23 (opção A), depois de a primeira revisão reprovar com cinco achados.

## Contra quem protege, e o que fica fora

Protege do agente distraído que escreve um script com `git add -A` no corpo do heredoc. Não protege de quem quer esconder o comando: concatenar strings, montar o argv em variável ou usar base64 passa, como já passava.

**Parada:** o leitor é um punhado de expressões regulares, não um parser de Python, Ruby ou JS. Se um caso novo pedir contar parênteses ou aspas aninhadas, ele vira resíduo declarado ou volta ao design; não se soma um parser. Uma exceção, aprovada pelo Luís em 2026-12-23: `fimDoComando` lê um nível de citação dentro da string (D1), porque sem isso a mensagem de um `git commit -m` barrava à toa.

## Decisões fechadas

- **D1 — Cada trecho de git lido no corpo vira um comando separado por `;`** — em `mascaraSoGit`, o caractere que encerra um trecho corrido (aspa, `;`, `|`, `&`, `)`) sai como `;`, e a primeira e a última posição de uma lista também. O comprimento do texto não muda. Porquê: o que fica entre dois comandos virava espaço, e a análise lia os dois como um só. O mesmo defeito colava a mensagem de um `git commit -m` no `git add` anterior e barrava à toa. **Emenda:** a aspa que abre uma citação dentro da string não encerra o comando. `os.system("git commit -m 'veja git add -A'")` é um commit só; o que vem depois da citação, até `;`, `|`, `&`, `)` ou a aspa de fora, ainda é o mesmo comando. A citação pula a aspa escapada (`"o \"x\""`) e segue pela emenda do shell (`'don'\''t'`, `'don'"'"'t'`). Só abre citação a aspa depois de espaço, `=`, `:`, `$`, `-m`, `-S` ou `-G`; colada em outra palavra, como em `` `${sh('git status')} ${sh('git add -A')}` ``, ela fecha a string e encerra o comando. A aspa igual à que vem logo antes do `git` também fecha, mesmo depois de espaço (`'git status ' + x`). A citação só decide onde vai o `;`: o texto dela continua lido, sem `;` dentro, como na 2.44.2. Uma aspa mal pareada, portanto, no máximo deixa de separar dois comandos, e nunca esconde um. Vale também fora de string, no heredoc de shell (terceira revisão, 2026-12-23). As chaves de uma interpolação (`#{dir}`, `${dir}`, `{dir}`) saem como `_`, porque a análise parte o comando no `}` e perdia o `-A` seguinte. Num argumento de lista, o separador do shell (`;`, `|`, `&`, parênteses) também (`'notas (v2); fim'`, `'a(1).txt'`). A troca vale para uma das leituras; a outra vê o texto como está (D6; quinta e sexta revisões, 2026-12-24).
- **D2 — Valor escalar de chave é opção e sai do comando lido; valor em lista ou objeto continua sendo lido** — texto entre aspas, nome, número ou chamada simples logo depois de `chave:` é pulado inteiro, e a leitura segue. Porquê: resolve o `cwd: '.'` sem lista de nomes de opção, e faz `{cwd: 'x', args: [...]}` chegar ao `args`. **Emenda:** três limites. `args`, `argv` e `arguments` carregam o comando, então o valor delas é lido mesmo quando é texto. Nome, número e chamada só são pulados antes do primeiro argumento; depois dele a leitura para ali, senão chega a listas que não são do git (`{timeout: 5000, ignore: ['.']}`). E `'git'` numa lista aberta depois do primeiro argumento começa outro comando, o que separa `[['git','status'],['git','add','-A']]`; na mesma lista ele é argumento, como em `['git','add','git','-A']`. O valor de `-m`, `--message` ou `--grep` com outra aspa dentro (`"don't use git add -A"`) conta como um argumento e não é lido, mas a opção colada nele (`"-amdon't"`) é; em qualquer outra posição a aspa interna encerra a leitura, porque ali pode haver comando (`git rebase --exec "git commit -am 'x'"`). O prefixo de string do Python (`f'...'`) não encerra a lista: sem isso a leitura parava na mensagem, e o que sobrava da linha era lido como comando (segunda revisão, 2026-12-23).
- **D3 — Caminho do programa com espaço só vale se começa por raiz** — letra de unidade, `/`, `\`, `.`, `~`, ou variável (`$`, `%`, `{`, `#`). Caminho sem espaço continua valendo com qualquer começo. Porquê: separa `'C:/Program Files/Git/cmd/git.exe'` de `'veja a pasta docs/git'`. Substitui o item "Recortar o caminho do programa só quando o literal não tem espaço" descartado no design `2026-12-18-lista-git`: ali a alternativa era proibir todo espaço, o que perderia o Program Files.
- **D4 — Os casos novos entram em `hooks/testa-lista-git.cjs` e se repetem na seção `#737` de `hooks/testa-gate-staging-total.sh`, sem mexer nos 17 que já existem** — porquê: é a convenção da #801, e a bateria curta serve à mutação.
- **D5 — Versão PATCH sobre a versão da `main` no fechamento, com CHANGELOG** — porquê: conserto de trava existente, sem contrato novo.
- **D6 — O gate barra se qualquer uma das leituras barrar, e um alvo que não resolve não encerra a busca** — o corpo do script é lido com as chaves trocadas por `_` e com elas como estão, e o mesmo com o separador do shell num argumento de lista. Porquê: cada leitura vê o que a outra perde. Trocada, `git add {dir} -A` barra, mas o `-A` de `git add -A{x}` some; intacta, é o contrário. Com `shell: true`, `['git','status','&&','git','add','-A']` são dois comandos, e só a intacta os separa. Exceção: na f-string em lista (`f'./{d}'`), que a 2.45.3 não lia, a troca vale nas duas, senão o `./` passaria a barrar. E o segmento cujo repositório não existe, ou é worktree isolado, não conta; a busca segue para o próximo. Antes o primeiro motivo decidia sozinho, e `git -C {d} add -A` ou `git -C nao_existe add -A` escondia o `git add -A` seguinte. Cada alvo novo chama o git, então depois de dez que não barram só o diretório da sessão ainda é consultado, e o gate avisa que parou: hook que passa do prazo libera tudo. **Muda comportamento também fora de script:** `git -C nao_existe add -A; git add -A` saía 0 e passa a barrar. Decidida pela sessão depois da sexta revisão, 2026-12-24. **Emenda aprovada pelo Luís em 2026-12-24, depois da sétima revisão:** pulado um alvo, o segmento cujo diretório o gate não sabe (grupo, bloco, variável) também não conta. Sem isso ele era julgado no diretório da sessão, e `cd <worktree isolado> && git add -A && (git commit -am x)` barrava trabalho legítimo que a 2.45.3 liberava. Voltar por escrito ao principal, `cd <worktree> && git add -A && cd <principal> && git add -A`, continua barrando. Pela mesma regra, pulado um alvo, o `-C` relativo é lido a partir do `cd` da linha: `cd <worktree> && git add -A && git -C . commit -am x` passa, e `git -C <worktree> add -A; git -C sub add -A` barra. Detalhe decidido pela sessão depois da oitava revisão, 2026-12-24. O primeiro alvo continua julgado como na 2.45.3.

## Avaliado e descartado

- **Lista de nomes de opção (`cwd`, `encoding`, `env`, `shell`):** descartado. Precisa de manutenção a cada opção e não cobre `env: {HOME: '.'}`. A lista de D2 é o contrário e é fechada: as três chaves que carregam o comando.
- **Encerrar a leitura na primeira chave:** descartado. Perde `{cwd: 'x', args: ['add','-A']}`, que a issue pede para não perder.
- **Contar parênteses para achar o fim da chamada:** descartado. É o começo de um parser, e a parada acima o proíbe.
- **Separar com quebra de linha em vez de `;`:** descartado. O corpo mascarado conserva as linhas do original, e a análise e as mensagens do gate dependem disso.

## Fora de escopo

Resíduos conhecidos, medidos com o protótipo:

- Caminho relativo com espaço, `['meu dir/git','add','-A']`: hoje barra, passa a sair 0. É indistinguível da frase do f3.
- Objeto de um wrapper próprio com o comando em chaves escalares, `{cmd: 'git', sub: 'add', flag: '-A'}`: hoje barra, passa a sair 0. Nenhuma API padrão tem essa forma.
- Chave entre aspas (`{"cwd": "x", "args": [...]}`) e valor composto (concatenação, chamada aninhada) encerram a leitura, como hoje.
- Lista `%w` dentro de interpolação, `system('git', "#{system(*%w[git add -A])}")`: sai 0 hoje e continua saindo 0.
- Texto ou comentário que cita `git add -A` depois de outro `git` na mesma linha (`print('git status; nunca git add -A')`, `os.system('git status')  # nunca git add -A`): saía 0 porque os dois eram lidos como um só, passa a barrar. Sozinho na linha, já barrava.
- Comando dentro de uma citação, `git submodule foreach 'git add -A'`, `git rebase --exec 'git add -A'` ou `git status "$(git add -A)"`: sai 0 hoje e continua saindo 0. Lido como comando, a mensagem de commit que cita `git add -A` voltaria a barrar.
- Argumento com aspa dentro que não é mensagem (`['git','add',"it's.txt",'-A']`, `['git','commit','--author',"O'Brien",'-am','x']`): encerra a leitura, então o que vem depois não é lido. Sai 0 hoje e continua saindo 0. Se o que vem depois é mensagem que cita `git add -A`, saía 0 e passa a barrar.
- Código dentro de uma string (`` `${sh('cd a && git status ' + x)} ${sh('git add -A')}` ``, `exec("...")`) ou entre duas aspas soltas em comentário, quando a primeira chamada termina em espaço, `=`, `:` ou `$` antes da aspa e o `git` não vem colado na aspa que abre (outra palavra ou espaço antes), ou as aspas da string de dentro estão escapadas (`exec("sh(\"git status \" + x); ...")`): a aspa que fecha parece abrir citação, e as duas são lidas como um comando, como na 2.44.2. Com `git status` ou `git commit` na primeira, sai 0 hoje e continua saindo 0; com `git add <caminho>`, barra. Nas outras formas (`'git status'`, `'git status ' + x`), saía 0 e passa a barrar.
- Duas strings coladas sem espaço no heredoc de shell, fora da emenda do apóstrofo (`-m "a""b git add -A"`), e mensagem com escape de mais de uma barra dentro de string: a citação acaba na primeira. Saía 0, passa a barrar se o resto cita `git add -A`.
- Programa entre aspas no heredoc de shell, `"git" commit -m "veja git add -A"`: saía 0, passa a barrar.
- Mensagem em f-string ou outro prefixo do Python que cita `-a` (`f'x {v} -a'`): a string com prefixo não era lida e saía 0; agora barra, como a string comum já barrava. Com `git add -A` citado, passa.
- Mensagem em lista, em string comum, que cita `-a` depois de uma chave ou de um separador (`['commit','-m','x {y} -a']`, `['commit','-m','docs: git; -a']`): saía 0 porque a chave e o `;` partiam o comando, passa a barrar, como `'x -a'` já barrava.
- Segmento de diretório incerto depois de um alvo pulado (D6): `git -C nao_existe add -A; (git add -A)`, o mesmo grupo com `git -C . add -A`, e qualquer comando depois de um `-C` com variável, em script ou direto no shell (`git -C "$X" add -A; git add -A`), porque a variável deixa incerto o resto da linha. Sai 0 hoje e continua saindo 0; quando os dois comandos estão na mesma linha, às vezes barrava porque eram lidos como um só, e aí passa a sair 0 (28 em 80 mil scripts sorteados, contando a família da Issue #855).
- `-C` que não resolve dentro de `bash -c` ou `eval`, `bash -c "git -C nao_existe add -A; git add -A"`: sai 0 hoje e continua saindo 0. A D6 não alcança o texto de dentro.
- Primeiro alvo com `-C` relativo depois de um `cd`: o gate lê o `-C` a partir da pasta da sessão. `cd <worktree isolado> && git -C . add -A` barra à toa, e `cd sub && git -C .. add -A` sai 0. É assim hoje e continua.
- Texto que cita `git add -A` num script depois de um add em worktree isolado (`git -C <worktree> add -A && python - <<PY` com `print('nunca git add -A')`): saía 0 porque o primeiro alvo encerrava a busca, passa a barrar, como o mesmo script já barrava sozinho.
- Lista com o separador num argumento próprio, `shell=True` e uma chave em string comum ou template antes do `-A` (`['git','status','&&','git','add','{d}','-A']`): sai 0 hoje e continua saindo 0. Com a f-string, passa a barrar.
- Lista em f-string com o separador num argumento próprio e `shell=True` (`['git','status',f'&&','git','add','-A']`): sai 0 hoje e continua saindo 0.
- Mensagem de commit que cita `git add -A` fora de uma string só: concatenação (`['commit','-m', msg + ' (git add -A)']`), string de várias linhas com a citação na primeira linha, e `%x(...)`, `%q`, `%Q` ou `<<~SH` do Ruby com `git commit -m '... git add -A'`. Saía 0, passa a barrar.
- Mensagem que cita `git add -A` depois de um apóstrofo sem par na mesma linha, em comentário ou regex literal (`/* don't */`, `/'/g`), e outra string que o cita na mesma linha (`{input: 'veja git add -A'}`). Saía 0, passa a barrar.
- Comentário com colchete no meio da lista, `['git','add', /* [ */ 'git','-A']`: hoje barra, passa a sair 0.
- Ruby sem parênteses, `system 'git', 'add', 'a.txt', chdir: '.'`: continua barrando, porque o valor não tem vírgula nem fechamento depois.
- `run('git', [cmd: 'add', '-A'])`: hoje barra, passa a sair 0; é a família do wrapper com chave escalar.
- Opção depois de um argumento entre aspas num comando corrido, `execSync('git commit -m "fix" -a')` ou `system("git add 'a b' -A")`: a leitura para na aspa. Sai 0 hoje e continua saindo 0; só barrava por acidente, quando outro comando da mesma linha citava `git add -A`. É a Issue #855.
- Dois comentários de bloco em volta de um valor sem aspas, `['add', /* a */ arq /* b */, '-A']`: barrava por acidente do regex antigo, passa a sair 0, como já saía com um comentário ou nenhum. O valor sem aspas depois do primeiro argumento encerra a leitura.
- Aspa colada numa opção curta que não é `-m`, `-S` nem `-G` (`git grep -e"git add -A"`, `-C"d x"`), crase solta em comentário, interpolação com a mesma aspa dentro da mensagem e lista citada em comentário de shell depois de um git (`git status # veja ['git','add','-A']`): saía 0, passa a barrar se o resto cita `git add -A`.
- `stdio: ['ignore','pipe']` é lista e entra como argumento, como hoje; não muda o veredito.

## Varredura

`docs/rainforest/varredura/2026-12-23-lista-git-separada.txt` — termos `trechosDeListaGit`, `mascaraSoGit`, `lista git`. Só a própria #846, a #801 e a #737, de onde a leitura saiu. Nenhum trabalho aberto mexe nas duas funções.

## Em aberto

Nada.

## Pronto quando

O gate sai 2 na e2 e nas formas com `args` depois de outra chave, 0 na f1 e na f3, e os 17 casos anteriores continuam iguais.
