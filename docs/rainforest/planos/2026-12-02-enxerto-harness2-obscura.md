# Plano: Enxerto das peças do harness2 e do obscura

Design: docs/rainforest/design/2026-12-02-enxerto-harness2-obscura.md

Base: `origin/main` @ `4bafac9b`, branch `fluxo/enxerto-harness2-obscura`. A primeira camada (T1 a T9)
mexe em arquivos disjuntos e roda em paralelo; a T10 fecha a versão depois de todas.

Restrições que valem para todas as tarefas:

- **Repo público.** Nenhum caminho desta máquina nem nome de empregador ou cliente em código, teste
  ou fixture.
- **Toda asserção nova tem os dois ramos** (`if/else` que conta `ok` e `falhou`). Os helpers que cada bateria já tem (`igual`, `tem`, `ok()`) fazem isso: use-os.
- **Teste não lê o texto do fonte.** Ele exercita o comportamento.
- **Edição de skill, reference ou agente** roda as três baterias de teto antes de entregar:
  - `bash scripts/testa-teto-skills.sh`;
  - `bash hooks/testa-abertura-mod-config.sh`;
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
arquivos: `scripts/ideias.cjs`, `scripts/testa-ideias.sh`, `commands/ideia.md` (emenda da volta 1 do revisar: o exemplo do colher cita os campos)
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
`echo '{"resultado":"x"}' | node scripts/ideias.cjs colher --id <obs>` sai 1, com stderr contendo
`cue, evidencia, confianca`, e o arquivo fica intacto (hash igual antes e depois). O mesmo comando na ideia sem
`tipo` sai 0. Com `{"resultado":"x","cue":"c","evidencia":"2026-11-01, 2026-11-20","confianca":"media"}` a
observação colhe (exit 0) e a linha gravada traz os três campos. `confianca` `"talvez"` sai 1, com stderr contendo
`confianca invalida`. `conferir` sobre acervo com observação colhida sem os campos sai 0.
Provado por `bash scripts/testa-ideias.sh`, com os casos novos:
- `colher observacao sem cue recusa`;
- `colher ideia comum sem cue passa`;
- `colher observacao completa grava os tres campos`;
- `colher observacao com confianca invalida recusa`;
- `conferir nao cobra observacao colhida antiga`;

todos `ok`, falhou=0 e exit 0.

Texto exato no fonte, dentro de `cmdColher`, logo depois de `const obj = JSON.parse(antes[i]);` e antes do teste de `obj.status === "colhida"`:
```
    const faltam = ["cue", "evidencia", "confianca"].filter((k) => !(entrada[k] || obj[k]));
    if (obj.tipo === "observacao" && faltam.length > 0) {
      throw new Erro(`observacao colhida exige ${faltam.join(", ")} — cue = formato da situacao, evidencia = ocorrencias datadas, confianca = alta|media|baixa (regra 13)`);
    }
    if (obj.tipo === "observacao" && !["alta", "media", "baixa"].includes(entrada.confianca || obj.confianca)) {
      throw new Erro(`confianca invalida: '${entrada.confianca || obj.confianca}' — use alta, media ou baixa`);
    }
```
- Campo já gravado na observação, vindo do `plantar` ou de um `editar`, vale; por isso o `|| obj[k]`.
- Os campos passam a ser gravados pelo laço que já copia a entrada (`ideias.cjs:400-402`), sem mudança nele.
- Os casos novos usam os helpers que a bateria já tem (`igual`, `tem` ou equivalentes), que contam ok e falha.

### 2. Regra 13 diz como julgar a própria colheita [tipo: docs]
atende: D4
arquivos: `skills/rainforest-mind/references/regra-13.md`
depende de: nenhuma
paralela: sim
mutacao: n/a
  motivo: texto de regra sem comportamento executável; a coerência com D2/D4 se confere por leitura e pelos tetos
pronto quando: com `skills/rainforest-mind/references/regra-13.md` editado, o parágrafo abaixo entra **imediatamente
antes** da linha que começa com `**Observação prescrita três vezes sem`, e casa com D2 e D4: mesmos três campos e
mesmos valores da tarefa 1.
Provado por:
- `grep -n "Colher não prova que a regra ajudou" skills/rainforest-mind/references/regra-13.md` com 1 linha;
- `bash scripts/testa-teto-skills.sh`, `bash hooks/testa-abertura-mod-config.sh` e
  `bash scripts/testa-plugin-codex.sh` com exit 0.

Parágrafo exato:
```
**Colher não prova que a regra ajudou.** Observação colhida leva três campos, e o `colher` recusa sem eles: `cue` (o formato da situação em que a lição dispara, não o fato do caso), `evidencia` (as ocorrências datadas em que ela se apoia) e `confianca` (`alta`, `media` ou `baixa`). Uma ocorrência só, ou várias regras mudadas juntas sem execução que separe o efeito de cada uma, é `confianca: baixa`. Observação sem lição que transfira para outro caso não vira regra: sai por `ideias.cjs descartar` com `motivo`.
```

### 3. Régua: a versão atual entra na rodada 1 [tipo: docs]
atende: D5
arquivos: `skills/regua/SKILL.md`, `scripts/contrato-plugin-codex.cjs`, `docs/rainforest/criterios/fluxo-13-regua-loop.md` (emenda da revisão 2: nota de que o critério antigo descreve a skill até a 2.19.0)
depende de: nenhuma
paralela: sim
mutacao: n/a
  motivo: nenhum script valida o status do `rodadas.tsv` (grep `keep|discard|abortado` vazio em scripts e hooks); a mudança é de método
pronto quando: com `skills/regua/SKILL.md` editado nas três âncoras abaixo, o refazer passa a ter o crítico interno
já na rodada 1 contra a versão atual e a saída `manter` (D5), sem mudar a rodada 1 de artefato novo.
Provado por:
- `grep -c "manter" skills/regua/SKILL.md` ≥ 3;
- `grep -n "Cinco saídas" skills/regua/SKILL.md` com 1 linha;
- `bash scripts/testa-teto-skills.sh`, `bash hooks/testa-abertura-mod-config.sh` e
  `bash scripts/testa-plugin-codex.sh` com exit 0.

Edições exatas:
1. Na linha que lista o status do `rodadas.tsv` (contém `keep|discard|abortado`), trocar `keep|discard|abortado` por `keep|discard|manter|abortado`.
2. Logo depois do parágrafo que termina em "a rodada, que é de onde sai o SHA." (fim do parágrafo do `rodadas.tsv`), inserir um parágrafo novo:
```
**Refazer, não criar: a versão atual é o primeiro melhor guardado.** Quando o artefato já existe antes da régua, o crítico interno roda já na rodada 1 e compara a versão nova com a atual, como `A` e `B` em ordem sorteada, sem dizer qual é qual. Se ele escolher a atual, a rodada fecha com status `manter`: a linha do `rodadas.tsv` leva o commit da versão atual, `venceu_regua` vazio e `venceu_interno` com o veredito dele, e a régua para sem trocar o artefato. Mudança que a comparação não pede é regressão. Artefato novo, sem versão anterior, segue como está: a rodada 1 entra `keep`.
```
3. Em `## Condição de parada`, trocar `Quatro saídas, não três:` por `Cinco saídas:` e acrescentar, como primeiro item da lista:
```
- **Manter** — num refazer, o crítico interno da rodada 1 escolheu a versão atual. Fim: o artefato não muda, e a linha entra `manter`.
```
4. **Re-medir a âncora binária da régua** (emenda de 2026-12-02: o corpo da `regua` é fixado em `scripts/contrato-plugin-codex.cjs`). Com as três edições feitas, rode `bash scripts/testa-plugin-codex.sh`. A linha `FALHA corpo regua diverge da ancora binaria: <bytes> bytes sha256 <hash>` traz os valores novos, medidos pelo próprio contrato. Troque, na entrada `regua:` do objeto de âncoras, `bytes` e `sha256` por esses valores. Acima dela, acrescente o comentário `// regua re-medido em 2026-12-02: o fluxo enxerto-harness2-obscura (tarefa 3, D5) acrescentou de proposito a saida manter.` e mantenha os comentários antigos. Rode a bateria de novo; ela tem que sair 0.

### 4. Revisar: cada revisor declarado tem área exclusiva [tipo: docs]
atende: D6
arquivos: `skills/revisar/SKILL.md`, `agents/revisor.md`
depende de: nenhuma
paralela: sim
mutacao: n/a
  motivo: o briefing é montado pela janela a partir do texto da skill; não há código a inverter
pronto quando: com as duas edições exatas abaixo, a skill nomeia a área de cada revisor no `modo: soma`, o agente
obedece à área (D6) e a skill fica com ≤ 16384 B.
Provado por:
- `wc -c skills/revisar/SKILL.md` ≤ 16384;
- `grep -n "procedimento (nosso)" skills/revisar/SKILL.md` e `grep -n "para a outra frente" agents/revisor.md`,
  com 1 linha cada;
- `bash scripts/testa-teto-skills.sh`, `bash hooks/testa-abertura-mod-config.sh` e
  `bash scripts/testa-plugin-codex.sh` com exit 0.

Edições exatas:
1. `skills/revisar/SKILL.md`, na linha que começa com `` - `modo: soma` `` (hoje termina em `(D4).`): acrescentar depois de `(D4).` o texto ` Área no briefing: procedimento (nosso), domínio (território).` — cabe na folga de 96 B; não acrescentar mais nada na skill.
2. `agents/revisor.md`, logo depois do parágrafo que contém `Fora do alvo não opina.`, inserir um parágrafo novo:
```
**Área do briefing.** Quando o briefing nomeia sua área — procedimento (método, prova, contrato, escopo) ou domínio (regra de negócio, convenção da stack) —, só ela decide o seu veredito. Achado fora dela vira uma linha `para a outra frente: <achado>`, sem veredito.
```

### 5. orcamento.cjs mostra o núcleo por regra e conta oito comandos [tipo: implementar]
atende: D7
arquivos: `scripts/orcamento.cjs`, `scripts/testa-orcamento.sh`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz hooks/lib | reaproveito extrairNucleo e filtrarRegras de hooks/lib/contexto-sessao.cjs:252
desfecho: compor
mutacao:
  arquivo: `scripts/orcamento.cjs`
  de: `.sort((a, b) => b.bytes - a.bytes)`
  para: `.sort((a, b) => a.bytes - b.bytes)`
  bateria: `bash scripts/testa-orcamento.sh`
  fixture: caso "nucleo por regra sai em ordem decrescente"
prova: `bash scripts/testa-orcamento.sh 2>&1 | grep -qE 'ok +nucleo por regra sai em ordem decrescente'`
pronto quando: com um SKILL.md de fixture (seção `## As regras` com três regras `**1.`, `**2.` e `**3.` de tamanhos
distintos, cada uma com `<!-- detalhe -->` no meio),
`node -e 'console.log(JSON.stringify(require("./scripts/orcamento.cjs").nucleoPorRegra(process.argv[1])))' <fixture>`
devolve as três regras em ordem decrescente de bytes, com `regra` igual ao número de cada uma. E
`node scripts/orcamento.cjs`, no repo real, imprime depois da linha `Total:` o bloco `Núcleo por regra:`.
Provado por `bash scripts/testa-orcamento.sh`, com os casos novos `nucleo por regra sai em ordem decrescente` e
`nucleo por regra traz o numero de cada regra` `ok`, e todos os existentes `ok`.

Código exato a acrescentar em `scripts/orcamento.cjs`:
```
function nucleoPorRegra(caminhoSkill) {
  let lib;
  try { lib = require('../hooks/lib/contexto-sessao.cjs'); } catch (e) { return null; }
  if (typeof lib.extrairNucleo !== 'function' || typeof lib.filtrarRegras !== 'function') return null;
  const nucleo = lib.extrairNucleo(lib.filtrarRegras(fs.readFileSync(caminhoSkill, 'utf8')));
  return nucleo.split(/\n(?=\*\*\d+\.)/).map((b) => b.trim()).filter(Boolean)
    .map((b) => { const m = /^\*\*(\d+)\./.exec(b); return { regra: m ? m[1] : '?', bytes: Buffer.byteLength(b, 'utf8') }; })
    .sort((a, b) => b.bytes - a.bytes);
}
```
- **Bytes:** contam o bloco inteiro de cada regra como `extrairNucleo` o devolve, `↳` incluído.
- **Impressão:** só o modo padrão imprime. Depois da linha que imprime `Total:`, calcula
  `const porRegra = nucleoPorRegra(path.join(LOCAL, 'skills', 'rainforest-mind', 'SKILL.md'));`. Se não for null,
  imprime `Núcleo por regra:` e, por item, uma linha `  regra <n>: <bytes> B`. O `--agregado` não muda.
- **Caixas da bateria:** as atuais, que copiam um `contexto-sessao.cjs` falso só com `TETOS`, ficam como estão. Com
  a lib falsa, `nucleoPorRegra` devolve null e nada novo é impresso. Os casos novos chamam `nucleoPorRegra` direto
  do `scripts/orcamento.cjs` real.
- **Require sem efeito:** a última linha `main();` vira `if (require.main === module) main();`, e o arquivo ganha
  `module.exports = { nucleoPorRegra };`.
- **Cabeçalho** (linhas ~22-24): "os cinco comandos declarados em hooks/hooks.json (foco, memória, marca de
  memória, transferência do Codex, observador)" passa a "os oito comandos declarados em hooks/hooks.json (foco,
  memória, marca de memória, transferência do Codex, observador, manutenção da memória, idioma, aviso de conta)".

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
`Rainforest-Tarefa: <slug>#3`, `node scripts/integrar-tarefa.cjs ... --tarefa 3` sai **2**. O stderr contém
`RECUSADO: duplicada`, os dois hashes e a palavra `duplicada`, e o `estado marcar` não roda (o arquivo de estado tem
o mesmo hash antes e depois). Com **um** commit, a retomada segue como hoje.
Provado por `bash scripts/testa-integrar-tarefa.sh`, com o caso novo `ok` e os antigos `ok`.

Texto exato:
- `commitDaTarefa` vira `commitsDaTarefa`: mesma leitura do log, mas acumula num array `achados` todo hash cujo
  trailer casa, e devolve o array (vazio quando nenhum casa).
- No chamador (hoje `let hash = commitDaTarefa(slug, numero, base, topo);`, em `integrar-tarefa.cjs:174`), trocar por:
```
  const achados = commitsDaTarefa(slug, numero, base, topo);
  if (achados.length > 1) {
    recusar('duplicada', { stderr: `tarefa ${numero} integrada mais de uma vez depois da base (duplicada): ${achados.join(', ')}\n` });
  }
  let hash = achados[0] || null;
```
O `recusar` já existe (linha ~151): sai com 2 e imprime a linha JSON de recusado.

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
pronto quando: com um texto de 5.000 caracteres e teto 1.000, `limitar(texto, 1000, "FOCO.md")` traz
`ficaram de fora 4000 de 5000`. Com um texto de 20.000 bytes e teto 3.000, `limitarBytes` traz
`ficaram de fora <N> de 20000`, em que N é exatamente 20000 menos os bytes do trecho mantido, e a saída inteira tem
≤ 3.000 bytes.
Provado por:
- `bash hooks/testa-contexto-sessao.sh`, com os casos novos `limitar diz quantos caracteres ficaram de fora` e
  `limitarBytes diz quantos bytes ficaram de fora e cabe no teto` `ok`, e todos os existentes `ok`;
- `bash hooks/testa-abertura-mod-config.sh` e `bash scripts/testa-orcamento.sh` com exit 0.

Texto exato:
- Em `limitar`, o aviso vira:
  `` `\n\n[${nomeDoBloco} truncado no teto de ${max} caracteres: ficaram de fora ${s.length - max} de ${s.length} — o arquivo em disco está inteiro, leia-o se precisar do resto.]` ``.
- Em `limitarBytes`, o número depende do tamanho do próprio aviso. Corpo fixo, depois da checagem de que cabe:
```
  const total = Buffer.byteLength(s, 'utf8');
  const avisoDe = (fora) => `\n\n[${nomeDoBloco} truncado no teto de ${maxBytes} bytes: ficaram de fora ${fora} de ${total} — o arquivo em disco está inteiro, leia-o se precisar do resto.]`;
  const espaco = Math.max(0, maxBytes - Buffer.byteLength(avisoDe(total), 'utf8'));
  const mantido = cortarBytes(s, espaco).trimEnd();
  return mantido + avisoDe(total - Buffer.byteLength(mantido, 'utf8'));
```
O `total` dimensiona o pior caso: o número real nunca tem mais dígitos que ele, então a saída cabe.

### 8. Memória do assunto avisa quantas ficaram fora do teto [tipo: implementar]
atende: D9
arquivos: `hooks/lib/memoria-assunto.cjs`, `hooks/testa-memoria-assunto.cjs`, `hooks/testa-prompt-so-o-que-entrou.cjs` (emenda do CI do PR 759: a bateria do hook conta linhas do bloco, e a linha de fora não é memória)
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
pronto quando: com 40 linhas candidatas de 300 caracteres (total acima do `TETO_BYTES`),
`montarBlocoAssuntoComIds(linhas)` devolve `bloco` terminando na linha de fora, com `fora` = 40 menos `ids.length`;
o bloco inteiro tem ≤ `TETO_BYTES` bytes, e `ids` só traz as que entraram. Com 2 linhas curtas, não sai linha de
fora. Com nenhuma cabendo, sai `{ bloco: '', ids: [] }`, como hoje.
Provado por `node hooks/testa-memoria-assunto.cjs`, com os casos novos:
- `bloco do assunto diz quantas memorias ficaram fora do teto`;
- `bloco que cabe inteiro nao ganha linha de fora`;
- `nenhuma cabendo segue vazio`;

todos `ok` e exit 0.

Texto exato, dentro de `montarBlocoAssuntoComIds`, antes do laço:
```
  const linhaFora = (n) => `\n(+${n} memória(s) do assunto fora do teto — node scripts/memoria.cjs buscar --texto "<termo>")`;
  const reserva = Buffer.byteLength(linhaFora(linhas.length), 'utf8');
```
- **No laço**, a condição de parada passa a ser `const resto = linhas.length - ids.length - 1;` seguido de
  `if (Buffer.byteLength(proxima, 'utf8') + (resto > 0 ? reserva : 0) > TETO_BYTES) break;`.
- **Depois do laço**, antes do `return`:
```
  const fora = linhas.length - ids.length;
  if (fora > 0) bloco += linhaFora(fora);
```
- **O `return` final** segue igual: `ids.length > 0 ? { bloco, ids } : { bloco: '', ids: [] }`.
- **Caso antigo `bloco comeca por cabecalho e cabe em 1500 bytes`** (em `hooks/testa-memoria-assunto.cjs`): a asserção `partes.slice(1).every((p) => p.startsWith('['))` passa a excluir a linha de fora, que é sempre a última quando existe. Ou seja, filtra `p.startsWith('(+')` antes do `every`. O limite de 1500 bytes do mesmo caso não muda. Emenda de 2026-12-02: o primeiro despacho da T8 mostrou que a linha nova quebrava essa asserção.

### 9. conferir-entrega diz quantos apagados omitiu, e navegador lê o alvo antes da árvore [tipo: implementar]
atende: D9, D10
arquivos: `scripts/conferir-entrega.cjs`, `scripts/conferir-entrega.py`, `scripts/testa-conferir-entrega.sh`, `agents/tester.md`, `agents/executor.md`
depende de: nenhuma
paralela: sim
busca:
- catalogo | listar --raiz scripts | estendo a falha N3 dentro de main de scripts/conferir-entrega.cjs:396
desfecho: estender
mutacao:
  arquivo: `scripts/conferir-entrega.cjs`
  de: `apagados.length > 5 ?`
  para: `false ?`
  bateria: `bash scripts/testa-conferir-entrega.sh`
  fixture: caso "sete apagados dizem e mais 2"
prova: `bash scripts/testa-conferir-entrega.sh 2>&1 | grep -qE 'ok +sete apagados dizem e mais 2'`
pronto quando: com um worktree de caixa em que 7 arquivos rastreados foram apagados sem commit,
`node scripts/conferir-entrega.cjs` reprova pela falha N3, com a mensagem contendo `7 arquivo(s)` e terminando em
`e mais 2`. Com 3 apagados, a mensagem não contém `e mais`.
Provado por:
- `bash scripts/testa-conferir-entrega.sh`, com os casos novos `sete apagados dizem e mais 2` e
  `tres apagados sem e mais` `ok`;
- `grep -c "browser_evaluate" agents/tester.md agents/executor.md` devolvendo `1` em cada;
- `bash scripts/testa-teto-skills.sh` e `bash scripts/testa-plugin-codex.sh` com exit 0.

Texto exato:
- Em `scripts/conferir-entrega.cjs`, a expressão `apagados.slice(0, 5).map((l) => l.slice(3)).join(", ")`, dentro
  do `c.falha` da N3, passa a ser seguida de `+ (apagados.length > 5 ? ` e mais ${apagados.length - 5}` : "")`.
- Em `agents/tester.md` e em `agents/executor.md`, imediatamente antes da linha
  `## O padrão de evidência de quem recebe este trabalho`, inserir:
```
## Navegador: o alvo antes da árvore

No Playwright a árvore da página vai para um arquivo `.yml`. Antes de ler a árvore inteira, confira o alvo: `grep` no `.yml` gravado, ou `browser_evaluate` devolvendo a contagem ou o texto do seletor. Print só como evidência do passo, nunca para achar o elemento.

```

### 10. Versão 2.20.0, README e CHANGELOG [tipo: docs]
atende: D1, D12
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`
depende de: 1, 2, 3, 4, 5, 6, 7, 8, 9
paralela: não
mutacao: n/a
  motivo: versão e documentação, sem comportamento
pronto quando: com o repo no HEAD da branch:
- `node -e 'console.log(require("./.claude-plugin/plugin.json").version, require("./.codex-plugin/plugin.json").version)'`
  devolve `2.20.0 2.20.0`;
- o `CHANGELOG.md` tem, acima de `## 2.19.0 — 2026-12-02`, a seção `## 2.20.0 — 2026-12-02`, com uma linha por
  decisão D2 a D10 usando os mesmos nomes de campo e de comando das tarefas;
- o README ganha uma frase sobre a exigência de `cue`, `evidencia` e `confianca` para observação, no trecho em que
  descreve o `/ideia` ou o `ideias.cjs colher` (achar por `grep -n "colher" README.md`), sem linha de crédito a
  harness2 ou obscura.

Provado por:
- `grep -n "2.20.0" .claude-plugin/plugin.json .codex-plugin/plugin.json CHANGELOG.md`;
- `grep -c "harness2\|obscura" README.md` devolvendo 0;
- `bash scripts/testa-plugin-codex.sh` com exit 0.
