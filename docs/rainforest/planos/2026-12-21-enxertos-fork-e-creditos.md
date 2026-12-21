# Plano: Enxertos do fork rainforest-e e dos repos creditados

Design: docs/rainforest/design/2026-12-21-enxertos-fork-e-creditos.md

"Patch" quer dizer um arquivo tirado com `git diff 56b6cfe4 be30fa14` do fork `johnworkson/rainforest-e`. O caminho literal de cada um vai no briefing. Aplica-se com `git apply <patch>`, depois de ler o patch inteiro. Os commits do fork não existem neste repositório: o patch é a única fonte. As referências internas do fork já foram trocadas nele pela decisão daqui.

## O que não pode quebrar
- Exit codes: `conferir-fluxo.cjs mutacoes` segue com 0, 1 e 2 nos mesmos casos de hoje. Gate segue só com 0 e 2.
- O gate de mensagem nunca passa a aceitar expansão (`$`, crase), pipe, redirecionamento nem segundo heredoc na linha do commit.
- `limpar-worktrees.cjs --remover` nunca remove o que hoje não remove. A mudança só tira itens da classe "limpo".
- O hook de memória do agente sai 0 e calado em qualquer falha, e a fila do modo automático (#810) continua igual.
- Baterias de caixa copiam `conferir-mutacao.cjs`, `conferir-fluxo.cjs` e `estado.cjs` com poucas libs. Nenhuma lib nova é criada, e nenhum `require` novo entra no topo desses três.
- Comentário novo em bateria `.sh` não cita nome de arquivo `testa-*` com extensão.
- `hooks/hooks.json` não é tocado.
- Comentário copiado do fork não cita `atrito-poda`, `Issue #11`, `Issue #14`, `P1`, `P2` nem nome de pessoa: troca pela decisão daqui, na forma `enxertos-fork D<n>`.

## Tarefas

### 1. Catraca: placar do pytest e causa da recusa [tipo: implementar]
atende: D1, D2
arquivos: `scripts/conferir-mutacao.cjs`, `scripts/conferir-fluxo.cjs`, `scripts/estado.cjs`, `scripts/testa-mutacao-mediu.cjs`, `scripts/testa-conferir-fluxo.sh`
depende de: nenhuma
busca:
- repo | rg -i pytest scripts | só o marcador de skip do conferir-fluxo; ninguém lê o placar do pytest
- catalogo | listar --raiz scripts | estendo mediuEFalhou de scripts/conferir-mutacao.cjs:767
desfecho: enxertar
mutacao:
  arquivo: `scripts/conferir-mutacao.cjs`
  de: `if (/(?:^|, )[1-9]\d* failed\b/.test(m[1])) return true;`
  para: `if (/(?:^|, )[1-9]\d* failed\b/.test(m[1])) return false;`
  bateria: `node scripts/testa-mutacao-mediu.cjs`
  fixture: `testa-mutacao-mediu.cjs, casos do placar do pytest`
prova: `node -e 'const m=require("./scripts/conferir-mutacao.cjs");process.exit(m.mediuEFalhou("1 failed, 4 passed in 2.31s")?0:1)'`
pronto quando: com a saída real do pytest `==== 2 failed, 10 passed, 1 xfailed in 3.10s ====`, `mediuEFalhou` devolve `true`; com `1 error in 0.4s`, `0 failed, 3 passed in 1s` e `1 failed, 4 passed` sem o tempo, devolve `false`. Com um plano cuja mutação sobrevive, o fechamento de `conferir-fluxo.cjs mutacoes` cita a tarefa e diz `mutante sobrevivente`; com um plano cujo `de:` não casa, diz `sem medição` e não contém `mutante sobrevivente`. Provado por `node scripts/testa-mutacao-mediu.cjs` e `bash scripts/testa-conferir-fluxo.sh`, os dois com exit 0.

O que fazer:
1. Aplicar o patch `t1-pytest.patch` (mexe em `conferir-mutacao.cjs` e `testa-mutacao-mediu.cjs`).
2. Em `scripts/conferir-mutacao.cjs`, criar e exportar duas funções puras:
   - `causaDeAmbiente(status, signal)`: devolve texto quando o processo não chegou a rodar, senão `null`.
     - `status === null`: devolve `processo encerrado (<signal>)`, ou `processo encerrado (sem sinal)` quando `signal` é vazio.
     - Número com `(status >>> 0) >= 0xC0000000`: devolve `o processo não iniciou, 0x<hexadecimal em maiúsculas de status >>> 0>`.
     - Resto: `null`.
   - `fechamentoDaCatraca({ sobreviventes, semMedicao, ambiente })`: recebe três listas de números de tarefa e devolve uma lista de linhas, uma por lista não vazia, nesta ordem e com este texto:
     - `mutações: mutante sobrevivente na(s) tarefa(s) <lista> — a bateria não pega o defeito`
     - `mutações: sem medição na(s) tarefa(s) <lista> — leia o motivo de cada uma acima; ninguém provou que a bateria falha`
     - `mutações: o ambiente não rodou a bateria na(s) tarefa(s) <lista> — confira processos órfãos desta sessão e rode de novo`
3. Em `cmdMutacoes` de `scripts/conferir-fluxo.cjs`:
   - carregar as duas com `require(CONFERIR_MUTACAO)` dentro da função, logo depois da constante;
   - trocar os booleanos `algumSobreviveu` e `algumaFalhaDeMedicao` por três listas, mantendo os comentários da Issue #281;
   - no `else` final (outro exit), se `causaDeAmbiente(exit, resultado.signal)` devolver texto, imprimir `tarefa <n>: pulada (ambiente: <causa>)` e pôr na lista `ambiente`; senão fica como hoje, em `semMedicao`;
   - antes do `process.exit`, imprimir cada linha do fechamento com `console.log`. O exit é 1 se alguma lista tiver item, senão 0.
4. Em `scripts/estado.cjs:3506`, a mensagem vira `RECUSADO: catraca de mutações não passou. O motivo está nas linhas "mutações:" acima.`
5. Baterias:
   - em `testa-mutacao-mediu.cjs`, casos das duas funções: `0xC0000142`, `0xC0000142 | 0` (a forma negativa), `null` com `SIGKILL`, `6`, e o fechamento com cada lista e com as três vazias;
   - em `testa-conferir-fluxo.sh`, dois `exige_msg` novos, um no plano `t-mutacao-sobrevive` e outro no `t-de-nao-casa`, e, para o segundo, um helper novo `exige_sem_msg <regex> <rotulo> <comando...>`, cópia do `exige_msg` com a condição invertida e que também falha com saída vazia, provando que a saída não contém `mutante sobrevivente`.

### 2. Gate de mensagem: leituras, aspas, amend e repositório do cd [tipo: implementar]
atende: D3, D4, D5
arquivos: `hooks/gate-mensagem-commit.cjs`, `hooks/testa-gate-mensagem-commit.sh`
depende de: nenhuma
busca:
- repo | rg cwdPorSegmento hooks | o gate-fechar-issue já mede o repositório pelo cd da linha
- catalogo | listar --raiz hooks | reaproveito cwdPorSegmento de hooks/lib/cwd-efetivo.cjs e estendo mensagemDeHeredoc
desfecho: enxertar
mutacao:
  arquivo: `hooks/gate-mensagem-commit.cjs`
  de: `if (reusaMensagem && !temMensagemNova) process.exit(0);`
  para: `if (reusaMensagem) process.exit(0);`
  bateria: `bash hooks/testa-gate-mensagem-commit.sh`
  fixture: `testa-gate-mensagem-commit.sh, seção "enxertos-fork D4"`
prova: `printf '%s' '{"tool_name":"Bash","tool_input":{"command":"git commit --amend -m \"Assunto ruim com ponto.\""}}' | node hooks/gate-mensagem-commit.cjs; test $? -eq 2`
pronto quando: com o payload `PreToolUse` real do Bash, saem com exit 0 o commit por heredoc citado depois de `git status --short &&`, depois de `cd "C:/x/a b" &&` e com `--amend` e mensagem boa, e também `git commit --amend --no-edit`, `git commit --amend` e `git commit -C HEAD`. Saem com exit 2 o `--amend -m` e o `--amend -F -` com assunto acima de 72 colunas ou com ponto final, e o commit por heredoc com `git log --output=x &&` antes, com `git push origin "--receive-pack=x"` na linha, com `--fixup=HEAD` ou com `cd "$X" &&` antes. Provado por `bash hooks/testa-gate-mensagem-commit.sh` com exit 0 e o placar colado.

Parada desta trava: contorno que exige expansão, wrapper ou abreviação de opção é resíduo do modelo de ameaça da D3, não achado.

O que fazer:
1. Aplicar o patch `t2-gate-commit.patch`.
2. Desfazer a ordem que o patch cria no `main` e deixar assim: logo depois de `leFlagsCommit`, `const temMensagemNova = mParts.length > 0 || fFile !== null;` e `if (reusaMensagem && !temMensagemNova) process.exit(0);`. Depois vêm a checagem `-<` e a do `-F -`, como na base. A linha `if (reusaMensagem) process.exit(0);` que o patch põe mais abaixo sai.
3. Acrescentar `"--amend"` e `"--no-edit"` a `OPCOES_DE_COMMIT` e tirar `--amend` do comentário que explica as opções de fora.
4. O patch chama `cwdPorSegmento` direto, sem o embrulho do `gate-fechar-issue`: fica assim, porque o `rodarComDuasLeituras(main)` já cobre as duas leituras. Ajustar o cabeçalho e os comentários: `--amend`, `--no-edit`, `-C` e `-c` pulam a checagem **só sem mensagem nova**.
5. Bateria: o caso do patch em que o commit com `--amend` antes do `-F -` sai 2 vira dois, mensagem boa com exit 0 e assunto longo com exit 2. Criar a seção `enxertos-fork D4` com os casos de amend do critério. Se algum caso antigo da bateria afirma que `--amend -m` com assunto ruim passa, ele muda de expectativa, com comentário citando a D4.

### 3. limpar-worktrees: arquivo ignorado não descartável [tipo: implementar]
atende: D6
arquivos: `scripts/limpar-worktrees.cjs`, `scripts/testa-limpar-worktrees-ignorados.sh`, `skills/limpar/SKILL.md`
depende de: nenhuma
busca:
- repo | rg "ignored" scripts/limpar-worktrees.cjs | nada: a classificação só lê o porcelain comum
- catalogo | listar --raiz scripts | estendo classificar de scripts/limpar-worktrees.cjs
desfecho: construir
mutacao:
  arquivo: `scripts/limpar-worktrees.cjs`
  de: `"--ignored=matching"`
  para: `"--ignored=no"`
  bateria: `bash scripts/testa-limpar-worktrees-ignorados.sh`
  fixture: `testa-limpar-worktrees-ignorados.sh, caso "relatorio ignorado segura o worktree"`
prova: `bash scripts/testa-limpar-worktrees-ignorados.sh`
pronto quando: com um repositório real criado em `mktemp -d`, um `.gitignore` com `relatorio.html` e `node_modules/`, e dois worktrees, o que tem `relatorio.html` de 20 minutos atrás aparece como `sujo`, com `relatorio.html` no detalhe, e sobrevive ao `--remover`; o que só tem `node_modules/x.js` aparece como `limpo` e sai no `--remover`. A pessoa que lê a tabela vê o nome do arquivo que perderia. Provado por `bash scripts/testa-limpar-worktrees-ignorados.sh`, `bash scripts/testa-limpar-worktrees.sh` e `bash scripts/testa-limpar-worktrees-arquivo.sh`, os três com exit 0.

O que fazer:
1. Em `scripts/limpar-worktrees.cjs`, perto do topo:
   - `DESCARTAVEIS_PASTA`, um `Set` com `node_modules`, `__pycache__`, `.venv`, `venv`, `dist`, `build`, `out`, `target`, `coverage`, `.nyc_output`, `.cache`, `.parcel-cache`, `.next`, `.turbo`, `.gradle`, `.dart_tool`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`;
   - `DESCARTAVEIS_CAMINHO`, um array de regex sobre o caminho com `/`: `.claude/settings.local.json`, `.rainforest/fluxos`, `.rainforest/colheita`, `.rainforest/portaria/despachos.jsonl`, `.rainforest/cache-visibilidade-repo.json`, `docs/rainforest/estado/.*.lock`, `docs/rainforest/estado/*.tmp`, `evals/results`, `tsconfig.json`, `*.pyc`, `*.tsbuildinfo`, `*.lock`, `*.tmp`, `.DS_Store` e `Thumbs.db`. Os que têm barra e o `tsconfig.json` ancoram no início (`^`) e aceitam o caminho exato ou algo dentro dele (`(\/|$)`); os de extensão ancoram no fim (`$`); `.DS_Store` e `Thumbs.db` casam o último segmento. Backup, `sessoes.json`, `skill-observations/` e `.claude/fixtures/` seguram o worktree de propósito: são dado de alguém.
2. Função `ehDescartavel(caminho)`: verdadeira se algum segmento do caminho está no `Set` ou se alguma regex casa.
3. Em `classificar`, a chamada do `git status` ganha o argumento `"--ignored=matching"`, com aspas duplas como o resto do arquivo. Linha que começa com `!! ` e é descartável sai da lista; a que não é fica, e segue a regra que já existe (recente ou sujo). Antes do teste, tirar as aspas e a barra final do caminho.
4. Detalhe: sem ignorado, o texto fica igual ao de hoje. Com ignorado, a contagem de alterações deixa de incluir as linhas `!! `, e o texto ganha `; <k> ignorado(s) pelo git: <até 3 nomes>`, com ` (+<resto>)` quando passar de 3. Só com ignorado, o detalhe é `<k> ignorado(s) pelo git: <nomes>`, sem a parte das alterações.
5. Bateria nova no molde de `scripts/testa-limpar-worktrees-arquivo.sh`, com `mktemp -d`, `trap` e placar. Arquivo antigo se faz com `touch -d "20 minutes ago"`, como na bateria vizinha. Casos:
   - os dois do critério;
   - `.env` ignorado segura o worktree;
   - ignorado e alteração comum juntos citam os dois;
   - ignorado criado agora é `em-uso-recente`;
   - quatro ignorados mostram três nomes e `(+1)`;
   - `--remover-sujo` com a frase remove o worktree com ignorado.
6. Em `skills/limpar/SKILL.md`, seção 1: o item **sujo** passa a dizer que arquivo ignorado pelo git e fora da lista de descartáveis também conta, porque remover o worktree o apaga.

### 4. Memória do subagente só do projeto da sessão e dos citados [tipo: implementar]
atende: D7
arquivos: `hooks/lib/memoria-assunto.cjs`, `hooks/memoria-assunto-agente.cjs`, `hooks/testa-memoria-assunto-agente.cjs`, `hooks/testa-memoria-assunto-acerto.cjs`, `hooks/testa-memoria-assunto-auto.cjs`, `hooks/testa-glossario-agente.cjs`, `hooks/testa-gate-worktree.sh`, `scripts/testa-setup-entrevista.sh`
depende de: nenhuma
busca:
- repo | rg casarCurto scripts | só a importação do claude-mem e a migração de projeto usam; nada filtra por projeto citado
- catalogo | listar --raiz scripts | reaproveito slugDoCaminho e casarCurto de scripts/lib/projeto-canonico.cjs
desfecho: enxertar
mutacao:
  arquivo: `hooks/memoria-assunto-agente.cjs`
  de: `max: MAX_ASSUNTO, projetos });`
  para: `max: MAX_ASSUNTO });`
  bateria: `node hooks/testa-memoria-assunto-agente.cjs`
  fixture: `testa-memoria-assunto-agente.cjs, caso "sessao do projeto A recebe so memoria de A"`
prova: `node -e 'process.exit(typeof require("./hooks/lib/memoria-assunto.cjs").projetosPermitidos==="function"?0:1)'`
pronto quando: com o payload real de `Agent` e um banco de caixa com memórias de dois projetos sobre o mesmo assunto, o bloco traz só linhas do projeto da sessão; com `outro-projeto` ou o caminho dele no briefing, traz também as dele; com a palavra solta `projeto`, não traz. No modo automático, a fila recebe o mesmo bloco filtrado. O hook do pedido continua mostrando os dois projetos. Provado por `node hooks/testa-memoria-assunto-agente.cjs`, `node hooks/testa-memoria-assunto-acerto.cjs`, `node hooks/testa-memoria-assunto-auto.cjs` e `node hooks/testa-glossario-agente.cjs`, todos com exit 0.

O que fazer:
1. Aplicar `t4-memoria.patch` com `git apply --exclude=hooks/memoria-assunto-agente.cjs`.
2. Em `hooks/memoria-assunto-agente.cjs`, à mão:
   - importar `projetosPermitidos`;
   - em `blocoMemoriaDoSubagente`, pegar também `projeto` de `resolverCaminhos(cwd)` e calcular `const projetos = projetosPermitidos(conexao, prompt, { canonico, curto: projeto });` com o prompt cru;
   - passar `projetos` no fim das opções: `{ projetoAtual: canonico, jaServidos: new Set(), max: MAX_ASSUNTO, projetos }`;
   - no cabeçalho, `QUALQUER projeto` vira o projeto da sessão e os citados no briefing (enxertos-fork D7).
   Nada mais muda no arquivo.
3. Em `hooks/testa-memoria-assunto-agente.cjs`, tirar três casos do patch: "auto mode ... nao emite updatedInput nenhum", "auto mode tambem segura o glossario" e "auto mode no projeto B". Aqui o modo automático usa a fila, provada em outra bateria. O caso "modos fora do auto seguem injetando" e os de projeto ficam. Nenhuma marca `#11`, `P1` ou `P2` sobra.
4. Em `hooks/testa-memoria-assunto-auto.cjs`, um caso novo, com os helpers que a bateria já tem (`rodar`, `dirFila` e o payload do caso "auto: PreToolUse sai sem updatedInput"): o banco ganha uma memória do mesmo assunto em outro projeto, e o `bloco` da entrada gravada não a traz.
5. Rodar `node scripts/conferir-caixas.cjs`. Bateria que ele acusar por causa de `projeto-canonico.cjs` se resolve assim: se ela carrega a busca por assunto, copia a lib; se não, ganha a linha `# caixa-sem: scripts/lib/projeto-canonico.cjs — a caixa copia hooks/lib inteira, mas esta bateria nunca carrega a busca por assunto`.

### 5. Saem os sete comandos com nome de skill [tipo: implementar]
atende: D8
arquivos: `commands/arqueologia.md`, `commands/brainstorm.md`, `commands/ponte.md`, `commands/regua.md`, `commands/semear.md`, `commands/setup.md`, `commands/vigiar.md`, `skills/arqueologia/SKILL.md`, `skills/brainstorm/SKILL.md`, `skills/ponte/SKILL.md`, `skills/regua/SKILL.md`, `skills/semear/SKILL.md`, `skills/setup/SKILL.md`, `skills/vigiar/SKILL.md`, `scripts/testa-semear.sh`, `scripts/contrato-plugin-codex.cjs`, `scripts/testa-comando-homonimo.cjs`
depende de: nenhuma
busca:
- repo | rg "readdirSync.*commands" scripts hooks | nenhum checador compara commands com skills
- catalogo | listar --raiz scripts | nada equivalente
desfecho: enxertar
mutacao:
  arquivo: `skills/regua/SKILL.md`
  de: `## Ao ser chamada por /rainforest-mind:regua`
  para: `## Outra coisa`
  bateria: `node scripts/testa-comando-homonimo.cjs`
  fixture: `testa-comando-homonimo.cjs, caso "regua tem a seção da chamada direta"`
prova: `node scripts/testa-comando-homonimo.cjs`
pronto quando: com a árvore entregue, nenhum `commands/<nome>.md` tem par em `skills/<nome>/SKILL.md`; as sete skills têm `argument-hint` entre aspas simples e a seção `## Ao ser chamada por /rainforest-mind:<nome>`; e, com um `commands/regua.md` plantado numa cópia em pasta temporária, a mesma checagem acusa `regua`. Provado por `node scripts/testa-comando-homonimo.cjs`, `bash scripts/testa-plugin-codex.sh` e `bash scripts/testa-teto-skills.sh`, os três com exit 0.

O que fazer:
1. Aplicar `t5-final.patch`.
2. Em `scripts/contrato-plugin-codex.cjs`, medir de novo a âncora `regua` do `ANCORA_CORPOS_SKILLS`, do jeito que o arquivo a calcula, e atualizar `bytes` e `sha256`, com uma linha de comentário no formato das vizinhas: `// regua re-medido em 2026-12-21: enxertos-fork-e-creditos (D8) trouxe o corpo do comando de mesmo nome.` Âncora de outra skill que mude junto recebe o mesmo tratamento.
3. Bateria nova `scripts/testa-comando-homonimo.cjs`: uma função `homonimos(raiz)` que devolve a lista de nomes em `commands/*.md` com `skills/<nome>/SKILL.md`, e os casos: árvore real sem homônimo; cópia temporária com `commands/regua.md` plantado acusa `regua`; e, para cada uma das sete skills, `<nome> tem a seção da chamada direta` e `<nome> tem argument-hint entre aspas simples`. Placar no fim e exit 1 se algum falhar.

### 6. Texto das regras e dos agentes [tipo: docs]
atende: D9, D10
arquivos: `skills/rainforest-mind/references/regra-16.md`, `skills/brainstorm/SKILL.md`, `agents/revisor.md`, `agents/tester.md`, `hooks/testa-abertura-mod-config.sh`
depende de: 5
mutacao: n/a
  motivo: texto de instrução, sem comportamento a inverter
pronto quando: com os quatro arquivos entregues, nenhum texto manda perguntar com busca em curso, a exceção da ferramenta fora do ar está dita, e os dois agentes dizem o que testar em volta de um limite e de onde vem o comportamento do dublê, coerente com a D9 e a D10. Provado por `grep -rnE "trava a rodada|Busca rodando" skills agents` sem saída, e por `bash scripts/testa-teto-skills.sh`, `bash scripts/testa-orcamento.sh` e `bash scripts/testa-indice-referencias.sh` com exit 0.

As frases a trocar quebram de linha no meio: leia o parágrafo e troque-o inteiro. O que fazer, com este texto:
1. `regra-16.md`: a frase que começa em "Busca rodando" e termina em "o resto vai agora." vira: "A rodada espera a busca terminar: a resposta dela costuma mudar a pergunta ou abrir outra, e quem responde não deve ver a pergunta mudar no meio. Ferramenta fora do ar não é busca rodando: vira pendência (abaixo) e não segura a rodada."
2. `skills/brainstorm/SKILL.md`, seção "Fato é meu, decisão é dele": a frase que começa em "Busca rodando" e termina em "na mesma rodada." vira: "A rodada só sobe depois que as buscas em curso voltaram: a resposta delas costuma mudar a pergunta." Na seção "Fim: fronteira vazia", depois de "**nada suposto em silêncio**", entra: " e todo fato conferido. Lista de \"não verificado\" não fecha o estágio".
3. `agents/revisor.md`, depois do item (e4), item novo: "(e5) **Em cada limite, os dois vizinhos.** Todo limite no diff (teto, faixa, índice, data, tamanho) é testado no valor logo abaixo e no logo acima, contra a regra que o próprio código segue, não só contra o exemplo do pedido. Dublê (mock, stub, fixture) que devolve, lança ou grava algo que a dependência real nunca faria é achado: o teste passa sobre um comportamento que não existe."
4. `agents/tester.md`, no item (2) bordas, depois de "limite,": "com o valor logo abaixo e o logo acima dele,". No fim do item (c), uma frase: "Comportamento de dublê vem de fonte independente (resposta gravada, doc, tipo ou teste de contrato), nunca do que o teste precisa que aconteça."

### 7. README, CHANGELOG e versão [tipo: docs]
atende: D11
arquivos: `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2, 3, 4, 5, 6
mutacao: n/a
  motivo: texto e número de versão; a coerência se confere contra o design e o conferir-versao
pronto quando: com a árvore final, a versão é 2.41.0 nos dois manifestos e no selo do README, a seção 2.41.0 do CHANGELOG descreve as D1 a D10 com os números do design, e os créditos citam o fork `johnworkson/rainforest-e` com o que foi copiado, na seção `## Créditos`. O `README.en.md` é snapshot congelado e o `NOTICE` não muda: o fork herda a nossa licença MIT. Provado por `node scripts/conferir-versao.cjs` com exit 0 e pela leitura das duas seções contra o design.
