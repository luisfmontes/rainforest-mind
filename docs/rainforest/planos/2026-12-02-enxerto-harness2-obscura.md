# Plano: Enxerto das peças do harness2 e do obscura

Design: docs/rainforest/design/2026-12-02-enxerto-harness2-obscura.md

Base: `origin/main` @ `4bafac9b`, branch `fluxo/enxerto-harness2-obscura`. A primeira camada (T1 a T9)
mexe em arquivos disjuntos e roda em paralelo; a T10 fecha a versão depois de todas.

Restrições que valem para todas as tarefas:

- **Repo público.** Nenhum caminho desta máquina nem nome de empregador ou cliente em código, teste
  ou fixture.
- **Toda asserção nova tem os dois ramos** (`if/else` que conta `ok` e `falhou`).
- **Teste não lê o texto do fonte.** Ele exercita o comportamento.
- **Edição de skill, reference ou agente** roda as três baterias de teto antes de entregar:
  - `bash scripts/testa-teto-skills.sh`;
  - `bash scripts/testa-abertura-mod-config.sh`;
  - `bash scripts/testa-plugin-codex.sh`.

## O que não pode quebrar

- `ideias.cjs colher` de ideia comum (sem `tipo` ou `tipo: ideia`) segue aceitando só `resultado`.
- `ideias.cjs conferir` não passa a acusar observação colhida antes desta versão.
- `integrar-tarefa.cjs`: a retomada com **um** commit da tarefa segue igual (pula 1 a 4 e segue do 5).
- `orcamento.cjs`: as linhas `Hook (additionalContext):`, `Skills (descriptions):`,
  `Commands (descriptions):`, `Agentes (descriptions):` e `Total:` continuam, no mesmo formato.
- `limitar`/`limitarBytes`: a saída continua cabendo no teto pedido (o aviso já cabe dentro dele hoje).
- `skills/revisar/SKILL.md` continua abaixo do teto de `testa-teto-skills.sh` (hoje 16.288 B).

## Tarefas

### 1. colher de observação exige cue, evidencia e confianca [tipo: implementar]
atende: D2, D3, D11
arquivos: `scripts/ideias.cjs`, `scripts/testa-ideias.sh`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz scripts | estendo cmdColher de scripts/ideias.cjs:387
desfecho: estender
mutacao:
  arquivo: `scripts/ideias.cjs`
  de: `if (obj.tipo === "observacao" && faltam.length > 0)`
  para: `if (false && faltam.length > 0)`
  bateria: `bash scripts/testa-ideias.sh`
  fixture: caso "colher observacao sem cue recusa"
prova: `bash scripts/testa-ideias.sh 2>&1 | grep -qE 'ok +colher observacao sem cue recusa'`
pronto quando: com um `ideias.jsonl` de caixa que tem uma linha `"tipo":"observacao"` plantada e outra sem `tipo`,
`echo '{"resultado":"x"}' | node scripts/ideias.cjs colher --id <obs>` sai 1, com stderr nomeando `cue`, sem tocar
o arquivo (hash igual antes e depois). O mesmo comando na ideia sem `tipo` sai 0. Com
`{"resultado":"x","cue":"c","evidencia":"2026-11-01, 2026-11-20","confianca":"media"}` a observação colhe (exit 0)
e a linha gravada traz os três campos. `confianca` fora de `alta|media|baixa` sai 1. `conferir` sobre um acervo
com observação colhida sem os campos sai 0.
Provado por `bash scripts/testa-ideias.sh`, com os casos novos:
- `colher observacao sem cue recusa`;
- `colher ideia comum sem cue passa`;
- `colher observacao completa grava os tres campos`;
- `colher observacao com confianca invalida recusa`;
- `conferir nao cobra observacao colhida antiga`;

todos `ok`, `falhou=0` e exit 0.

Forma exigida no fonte: dentro de `cmdColher`, depois de ler `obj`, uma linha
`const faltam = ["cue", "evidencia", "confianca"].filter((k) => !entrada[k]);` e, em seguida, o `if` literal do
`de:` acima, lançando `Erro` com a lista. A validação de `confianca` é um `if` separado.

### 2. Regra 13 diz como julgar a própria colheita [tipo: docs]
atende: D4
arquivos: `skills/rainforest-mind/references/regra-13.md`
depende de: nenhuma
paralela: sim
mutacao: n/a
  motivo: texto de regra sem comportamento executável; a coerência com D2/D4 se confere por leitura e pelos tetos
pronto quando: com `skills/rainforest-mind/references/regra-13.md` editado, o parágrafo novo:
- cobra os três campos com os nomes exatos que a T1 exige (`cue`, `evidencia`, `confianca`, e os valores
  `alta|media|baixa`);
- diz que uma ocorrência só ou mudanças de regra juntas é `confianca: baixa`;
- manda descartar com `ideias.cjs descartar` e `motivo` quando não há lição transferível.

Provado por:
- `grep -c "cue\|evidencia\|confianca" skills/rainforest-mind/references/regra-13.md` devolvendo ≥ 3;
- leitura do revisor contra D2 e D4;
- `bash scripts/testa-teto-skills.sh`, `bash scripts/testa-abertura-mod-config.sh` e
  `bash scripts/testa-plugin-codex.sh` com exit 0.

### 3. Régua: a versão atual entra na rodada 1 [tipo: docs]
atende: D5
arquivos: `skills/regua/SKILL.md`
depende de: nenhuma
paralela: sim
mutacao: n/a
  motivo: nenhum script valida o status do `rodadas.tsv` (grep `keep|discard|abortado` vazio em scripts e hooks); a mudança é de método
pronto quando: com `skills/regua/SKILL.md` editado:
- quando o artefato já existia antes da régua, a rodada 1 põe a versão atual, anônima, ao lado da nova diante do
  crítico;
- a lista de status do `rodadas.tsv` passa a ser `keep|discard|manter|abortado`;
- a condição de parada diz que `manter` encerra a régua sem trocar o artefato;
- o texto da rodada 1 de artefato novo (sem versão anterior) segue entrando como `keep`.

Provado por:
- `grep -n "manter" skills/regua/SKILL.md` com ao menos uma linha na seção da Fase 2 e uma na condição de parada;
- `bash scripts/testa-teto-skills.sh`, `bash scripts/testa-abertura-mod-config.sh` e
  `bash scripts/testa-plugin-codex.sh` com exit 0.

### 4. Revisar: cada revisor declarado tem área exclusiva [tipo: docs]
atende: D6
arquivos: `skills/revisar/SKILL.md`, `agents/revisor.md`
depende de: nenhuma
paralela: sim
mutacao: n/a
  motivo: o briefing é montado pela janela a partir do texto da skill; não há código a inverter
pronto quando: com `skills/revisar/SKILL.md` editado, a linha do `modo: soma` diz que:
- o `rainforest-mind:revisor` cuida de procedimento (método, prova, contrato, escopo);
- o revisor de território cuida de domínio;
- achado fora da área vira uma linha "para a outra frente", sem veredito.

`agents/revisor.md` traz uma frase que obedece à área quando o briefing a nomeia.
A skill continua abaixo do teto: como faltam ~96 B, a frase da skill é curta e o detalhe vai para o
`agents/revisor.md`.

Provado por:
- `wc -c skills/revisar/SKILL.md`;
- `bash scripts/testa-teto-skills.sh`, `bash scripts/testa-abertura-mod-config.sh` e
  `bash scripts/testa-plugin-codex.sh` com exit 0;
- leitura do revisor contra D6.

### 5. orcamento.cjs mostra o núcleo por regra e conta oito comandos [tipo: implementar]
atende: D7
arquivos: `scripts/orcamento.cjs`, `scripts/testa-orcamento.sh`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz hooks/lib | reaproveito extrairNucleo e blocoRegras de hooks/lib/contexto-sessao.cjs:252
desfecho: compor
mutacao:
  arquivo: `scripts/orcamento.cjs`
  de: `.sort((a, b) => b.bytes - a.bytes)`
  para: `.sort((a, b) => a.bytes - b.bytes)`
  bateria: `bash scripts/testa-orcamento.sh`
  fixture: caso "nucleo por regra sai em ordem decrescente"
prova: `bash scripts/testa-orcamento.sh 2>&1 | grep -qE 'ok +nucleo por regra sai em ordem decrescente'`
pronto quando: com o `skills/rainforest-mind/SKILL.md` real do repo, `node scripts/orcamento.cjs`:
- imprime, depois das linhas atuais, um bloco `Núcleo por regra:` com uma linha `  regra <n>: <bytes> B` por
  regra injetada, em ordem decrescente de bytes;
- traz uma soma desse bloco igual ao `extrairNucleo(blocoRegras(...))` medido em bytes, com tolerância zero,
  porque é a mesma função.

O cabeçalho do modo `--agregado` passa a dizer "oito comandos" e lista os oito do `hooks.json`.

Provado por `bash scripts/testa-orcamento.sh`, com os casos novos `nucleo por regra sai em ordem decrescente` e
`nucleo por regra soma o nucleo inteiro`, ambos `ok`.

A bateria copia o `orcamento.cjs` para uma caixa (`grep -l "cp .*orcamento" scripts/testa-*.sh`), então a caixa
passa a levar `hooks/lib/contexto-sessao.cjs` e as libs que ele requer.

### 6. integrar-tarefa recusa tarefa integrada duas vezes [tipo: implementar]
atende: D8, D11
arquivos: `scripts/integrar-tarefa.cjs`, `scripts/testa-integrar-tarefa.sh`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz scripts | estendo commitDaTarefa de scripts/integrar-tarefa.cjs:109
desfecho: estender
mutacao:
  arquivo: `scripts/integrar-tarefa.cjs`
  de: `if (achados.length > 1)`
  para: `if (false)`
  bateria: `bash scripts/testa-integrar-tarefa.sh`
  fixture: caso "dois commits com o trailer da mesma tarefa recusam"
prova: `bash scripts/testa-integrar-tarefa.sh 2>&1 | grep -qE 'ok +dois commits com o trailer da mesma tarefa recusam'`
pronto quando: com uma branch de fluxo em repo de caixa que tem **dois** commits depois da `--base` carregando
`Rainforest-Tarefa: <slug>#3`, `node scripts/integrar-tarefa.cjs ... --tarefa 3` sai 1. O stderr cita os dois
hashes e a palavra `duplicada`, e não roda o `estado marcar`: o estado fica com o mesmo hash antes e depois. Com
**um** commit, a retomada segue como hoje (caso de retomada existente continua `ok`).

Provado por `bash scripts/testa-integrar-tarefa.sh`, com o caso novo `ok` e os antigos `ok`.

Forma exigida no fonte:
- `commitDaTarefa` vira `commitsDaTarefa`, que devolve a lista de todos os hashes que casam;
- no chamador (hoje `integrar-tarefa.cjs:174`), `const achados = commitsDaTarefa(...)` e o `if` literal do
  `de:`, que recusa antes de qualquer outro uso;
- depois, `let hash = achados[0] || null;`.

### 7. Corte com aviso diz quanto saiu [tipo: implementar]
atende: D9
arquivos: `hooks/lib/contexto-sessao.cjs`, `hooks/testa-contexto-sessao.sh`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz hooks/lib | estendo limitar e limitarBytes de hooks/lib/contexto-sessao.cjs:1039
desfecho: estender
mutacao:
  arquivo: `hooks/lib/contexto-sessao.cjs`
  de: `ficaram de fora ${s.length - max} de ${s.length}`
  para: `ficaram de fora 0 de ${s.length}`
  bateria: `bash hooks/testa-contexto-sessao.sh`
  fixture: caso "limitar diz quantos caracteres ficaram de fora"
prova: `bash hooks/testa-contexto-sessao.sh 2>&1 | grep -qE 'ok +limitar diz quantos caracteres ficaram de fora'`
pronto quando: com um texto de 5.000 caracteres e teto 1.000, `limitar(texto, 1000, "FOCO.md")` devolve um aviso
com `ficaram de fora 4000 de 5000`. `limitarBytes` devolve, com o mesmo formato, o número real de bytes do texto
original que não entraram, e a saída segue ≤ teto em bytes.

Provado por `bash hooks/testa-contexto-sessao.sh`, com os casos novos:
- `limitar diz quantos caracteres ficaram de fora`;
- `limitarBytes diz quantos bytes ficaram de fora e cabe no teto`;

os dois `ok`, e todos os existentes `ok`.

O aviso de `limitar` passa a ser literalmente:
`[${nomeDoBloco} truncado no teto de ${max} caracteres: ficaram de fora ${s.length - max} de ${s.length} — o arquivo em disco está inteiro, leia-o se precisar do resto.]`

### 8. Memória do assunto avisa quantas ficaram fora do teto [tipo: implementar]
atende: D9
arquivos: `hooks/lib/memoria-assunto.cjs`, `hooks/testa-memoria-assunto.cjs`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz hooks/lib | estendo montarBlocoAssuntoComIds de hooks/lib/memoria-assunto.cjs:75
desfecho: estender
mutacao:
  arquivo: `hooks/lib/memoria-assunto.cjs`
  de: `if (fora > 0)`
  para: `if (false)`
  bateria: `node hooks/testa-memoria-assunto.cjs`
  fixture: caso "bloco do assunto diz quantas memorias ficaram fora do teto"
prova: `node hooks/testa-memoria-assunto.cjs 2>&1 | grep -qE '^ok bloco do assunto diz quantas memorias ficaram fora do teto'`
pronto quando: com linhas candidatas cujo total passa do `TETO_BYTES`, `montarBlocoAssuntoComIds(linhas).bloco`
termina com uma linha que diz quantas ficaram fora e o comando `node scripts/memoria.cjs buscar --texto` para
vê-las. O bloco inteiro, com a linha, segue ≤ `TETO_BYTES`, e `ids` contém só as que entraram. Com todas
cabendo, não há a linha.

Provado por `node hooks/testa-memoria-assunto.cjs`, com os casos novos:
- `bloco do assunto diz quantas memorias ficaram fora do teto`;
- `bloco que cabe inteiro nao ganha linha de fora`;

os dois `ok` e exit 0.

Forma exigida: `const fora = linhas.length - ids.length;` depois do laço, e o `if` literal do `de:`, que acrescenta
a linha. O laço reserva o espaço dela: para quando a próxima mais a linha passariam do teto.

### 9. conferir-entrega diz quantos apagados omitiu, e navegador lê o alvo antes da árvore [tipo: implementar]
atende: D9, D10
arquivos: `scripts/conferir-entrega.cjs`, `scripts/testa-conferir-entrega.sh`, `agents/tester.md`, `agents/executor.md`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz scripts | estendo a falha N3 dentro de main de scripts/conferir-entrega.cjs:396
desfecho: estender
mutacao:
  arquivo: `scripts/conferir-entrega.cjs`
  de: `` (apagados.length > 5 ? ` e mais ${apagados.length - 5}` : "") ``
  para: `""`
  bateria: `bash scripts/testa-conferir-entrega.sh`
  fixture: caso "sete apagados dizem e mais 2"
prova: `bash scripts/testa-conferir-entrega.sh 2>&1 | grep -qE 'ok +sete apagados dizem e mais 2'`
pronto quando: com um worktree de caixa em que o agente apagou 7 arquivos rastreados, `node scripts/conferir-entrega.cjs`
reprova pela falha N3 com a mensagem contendo `7 arquivo(s)`, os 5 primeiros nomes e `e mais 2`. Com 3 apagados,
não há `e mais`.

Provado por `bash scripts/testa-conferir-entrega.sh`, com os casos novos `sete apagados dizem e mais 2` e
`tres apagados sem e mais`, ambos `ok`.

Em `agents/tester.md` e `agents/executor.md`, uma orientação de até ~400 B: no Playwright a árvore vai para
arquivo; antes de lê-la inteira, confere-se o alvo (grep no `.yml` gravado, ou `browser_evaluate` devolvendo
contagem ou texto do seletor); print só como evidência do passo. Conferido por:
- `grep -n "browser_evaluate" agents/tester.md agents/executor.md`, com uma linha em cada;
- `bash scripts/testa-teto-skills.sh` e `bash scripts/testa-plugin-codex.sh` com exit 0.

### 10. Versão 2.20.0, README e CHANGELOG [tipo: docs]
atende: D1, D12
arquivos: `.claude-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1, 2, 3, 4, 5, 6, 7, 8, 9
paralela: não
mutacao: n/a
  motivo: versão e documentação, sem comportamento
pronto quando: com o repo no HEAD da branch:
- `node -e 'console.log(require("./.claude-plugin/plugin.json").version)'` devolve `2.20.0`;
- o CHANGELOG tem a entrada 2.20.0 com uma linha por decisão D2 a D10, com os mesmos nomes de campo e de
  comando das tarefas;
- o README descreve a exigência nova do `colher` de observação, sem linha de crédito para harness2 ou obscura.

Provado por:
- `grep -n "2.20.0" .claude-plugin/plugin.json CHANGELOG.md`;
- `grep -c "harness2\|obscura" README.md` devolvendo 0.
