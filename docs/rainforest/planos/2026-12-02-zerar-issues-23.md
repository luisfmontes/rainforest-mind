# Plano: Rodada 23 — gates de `gh` leem `>|` como redirecionamento (#752)

Design: docs/rainforest/design/2026-12-02-zerar-issues-23.md

## O que não pode quebrar

- Todo caso existente de `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-fechar-issue.sh`, `hooks/testa-gate-subagente-sem-gh.cjs` e `hooks/testa-gate-publicacao-destino.sh` mantém o resultado esperado. Nenhum caso é apagado. Única reescrita: a linha da `RUNNER~1` em `hooks/testa-gate-fechar-issue.sh` passa a montar a pasta por variável (o verificador de publicação lia `C:/Users/<nome>` como pasta pessoal e barrava o commit do arquivo). O comando entregue ao gate é o mesmo, byte a byte, conferido pelo revisor da volta 1.
- Sem a opção `noclobber`, a leitura antiga segmenta como hoje: a referência da invariante D4 da bateria de staging (`hooks/testa-gate-staging-total.sh`) não muda.
- Na ferramenta PowerShell, nada muda.
- Os `segmentosParaGate` do `gate-fechar-issue` e do `gate-subagente-sem-gh` só mudam no `>|` (emenda da volta 1 da D2); na ferramenta PowerShell, não mudam.

## Forma da peça

Em `hooks/lib/cwd-efetivo.cjs`:

1. Função nova, logo depois de `destinoComBarraNoFim`:
   ```js
   // Quantas contrabarras seguidas há logo antes de `pos` (a leitura antiga não marca escape; #752).
   function barrasAntesDe(cmd, pos) {
     let n = 0;
     while (pos - n - 1 >= 0 && cmd[pos - n - 1] === "\\") n += 1;
     return n;
   }
   ```
2. Em `segmentosComAspas`, logo depois da linha do `doPowerShell`:
   ```js
     // #752: os gates de `gh` pedem o `>|` lido como redirecionamento também na leitura antiga (fora do PowerShell).
     const noclobber = leEscape || (opcoes.noclobber === true && !doPowerShell);
   ```
   e o ramo do `>|` passa a ser
   ```js
       } else if (noclobber && c === '|' && cmd[i - 1] === '>' && !escapados.has(i - 1) && (leEscape || barrasAntesDe(cmd, i - 1) % 2 === 0)) {
   ```
3. `cwdPorSegmento` repassa a opção: `segmentosComAspas(comando, ehPowerShell, { ferramentaPowerShell: opcoes.ferramentaPowerShell === true, noclobber: opcoes.noclobber === true })`.

Nos gates, só a chamada da lib ganha `{ noclobber: true }`, sem mudar o dialeto que cada um já passa.

## Tarefas

### 1. Opção `noclobber` na leitura antiga [tipo: implementar]
atende: D1, D3, D4
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: nenhuma
busca:
- repo | grep -n "noclobber" hooks/lib/cwd-efetivo.cjs | só o comentário do ramo `>|` da leitura nova
- catalogo | pulado: uma condição a mais no ramo do noclobber que já existe em `segmentosComAspas`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: as peças 2 e 3 da forma acima. Sem a opção, a leitura antiga segue cortando no `>|`. Com ela, fora do PowerShell, o `|` colado num `>` não escapado deixa de separar.
- `hooks/testa-cwd-efetivo.sh`, caso 752a: na leitura antiga com `{ noclobber: true }`:
  - `echo a >| cd <A>; x` dá um segmento a menos, e o `x` fica no cwd do evento;
  - `cd <A> >| /dev/null; x` põe o `x` em `<A>`.
  Sem a opção, `echo a >| cd <A>; x` segue cortando em três segmentos. Na ferramenta PowerShell, a opção não muda nada.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  const noclobber = leEscape || (opcoes.noclobber === true && !doPowerShell);`
  para: `  const noclobber = leEscape;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(752a) leitura antiga com noclobber: >| é redirecionamento"
prova-na-base: verde — caso novo. Na base `17cc196a`, a leitura antiga dá `<A>` como cwd do segmento depois de `echo a >| cd <A>;` (medido em 2026-12-02 com `cwdPorSegmento` direto).
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 752a, com `0 falha(s)` na linha final.

### 2. O escape do `>` vale na leitura antiga com a opção [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 1
busca:
- repo | grep -n "function barrasAntesDe\|function destinoComBarraNoFim" hooks/lib/cwd-efetivo.cjs | só a contagem de barras do fim do destino
- catalogo | pulado: `destinoComBarraNoFim` conta as barras do fim da palavra, não as de antes de uma posição
desfecho: construir
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: a peça 1 da forma acima, usada no ramo do `>|` (peça 2). Com a opção, `\>|` é `>` literal seguido de pipeline, como no bash, e `\\>|` é redirecionamento.
- `hooks/testa-cwd-efetivo.sh`, caso 752b: na leitura antiga com `{ noclobber: true }`, `echo a\>| cd <A>; x` dá os segmentos `echo a\>`, `cd <A>` e `x`; `echo a\\>| cd <A>; x` dá `echo a\\>| cd <A>` e `x`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: ` && (leEscape || barrasAntesDe(cmd, i - 1) % 2 === 0)) {`
  para: `) {`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(752b) leitura antiga com noclobber: \>| é pipeline, \\>| é redirecionamento"
prova-na-base: verde — caso novo; a opção não existe na base `17cc196a`.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 752b, com `0 falha(s)` na linha final.

### 3. O `gate-fechar-issue` pede a opção [tipo: implementar]
atende: D2, D4
arquivos: `hooks/gate-fechar-issue.cjs`, `hooks/testa-gate-fechar-issue.sh`
depende de: 2
busca:
- repo | grep -n "cwdPorSegmento(comando, cwdDoEvento\|cwdPorSegmento(conteudoSource" hooks/gate-fechar-issue.cjs | as duas chamadas no Bash
- catalogo | pulado: uma opção a mais nas chamadas que já existem
desfecho: estender
O que fazer:
- `hooks/gate-fechar-issue.cjs`: no Bash, `main` chama `cwdPorSegmento(comando, cwdDoEvento, undefined, { noclobber: true })`. O mapa do arquivo de `source` também ganha a opção: `cwdPorSegmento(conteudoSource, cwdSource || path.dirname(resolvidoSource), undefined, { noclobber: true })`. O dialeto segue desconhecido, como hoje.
- `hooks/testa-gate-fechar-issue.sh`, função `caso_752` (Bash, cwd em `$SBP/wt`, cujo `corpo.txt` tem `closes #12`; o de `$SBP/principal` não tem):
  - 752-fi1: `echo a >| cd <principal>; gh pr create -t x --body-file corpo.txt` sai 2 citando `#12`;
  - 752-fi2: `cd <principal> >| /dev/null; gh pr create -t x --body-file corpo.txt` sai 0.
mutacao:
  arquivo: `hooks/gate-fechar-issue.cjs`
  de: `    : cwdPorSegmento(comando, cwdDoEvento, undefined, { noclobber: true });`
  para: `    : cwdPorSegmento(comando, cwdDoEvento);`
  bateria: `bash hooks/testa-gate-fechar-issue.sh`
  fixture: testa-gate-fechar-issue.sh, caso "752-fi1"
  timeout: 1200000
prova-na-base: verde — caso novo. Na base `17cc196a`, o gate lê o corpo em `<principal>` e sai 0 em 752-fi1 (é o cenário da #752).
pronto quando: `bash hooks/testa-gate-fechar-issue.sh` imprime `ok` em 752-fi1 e 752-fi2, com `0 falha(s)` na linha final.

### 4. O `gate-subagente-sem-gh` pede a opção [tipo: implementar]
atende: D2, D4
arquivos: `hooks/gate-subagente-sem-gh.cjs`, `hooks/testa-gate-subagente-sem-gh.cjs`
depende de: 2
busca:
- repo | grep -n "porSegmentoCwd = cwdPorSegmento" hooks/gate-subagente-sem-gh.cjs | a chamada do mapa
- catalogo | pulado: uma opção a mais na chamada que já existe
desfecho: estender
O que fazer:
- `hooks/gate-subagente-sem-gh.cjs`: `porSegmentoCwd = cwdPorSegmento(comando, projeto, undefined, { noclobber: true });`. O gate só vê a ferramenta Bash.
- `hooks/testa-gate-subagente-sem-gh.cjs`, seção `#752`: duas pastas, `d752a` com `s.sh` (que roda `gh issue close 12`) e `d752b` sem ele.
  - De `d752a`, `echo a >| cd <d752b>; bash ./s.sh` sai 2: o script lido é o de `d752a`.
  - De `d752b`, `cd <d752a> >| /dev/null; bash ./s.sh` sai 2: o `cd` move.
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: `    porSegmentoCwd = cwdPorSegmento(comando, projeto, undefined, { noclobber: true });`
  para: `    porSegmentoCwd = cwdPorSegmento(comando, projeto);`
  bateria: `node hooks/testa-gate-subagente-sem-gh.cjs`
  fixture: testa-gate-subagente-sem-gh.cjs, caso "(#752) echo a >| cd d752b; bash ./s.sh lê o s.sh do cwd do evento → 2"
prova-na-base: verde — caso novo. Na base `17cc196a`, o gate procura o `s.sh` em `d752b`, não acha e sai 0.
pronto quando: `node hooks/testa-gate-subagente-sem-gh.cjs` imprime os dois casos `#752` como ok e `falhou: 0`.

### 5. O `gate-publicacao-destino` pede a opção [tipo: implementar]
atende: D2, D4
arquivos: `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: 2, 4
busca:
- repo | grep -n "mapa: cwdPorSegmento(texto, o.cwd, ps)" hooks/gate-publicacao-destino.cjs | a chamada do mapa
- catalogo | pulado: uma opção a mais na chamada que já existe
desfecho: estender
O que fazer:
- `hooks/gate-publicacao-destino.cjs`: `mapa: cwdPorSegmento(texto, o.cwd, ps, { noclobber: true })`. Com `ps` verdadeiro, a lib ignora a opção.
- `hooks/testa-gate-publicacao-destino.sh`, junto da tarefa 4 da #702 (`confere702`), com `R702` público e `R702P` privado:
  - 752-pd1: de `R702`, `echo a >| cd <R702P>; gh issue create --title termo702 --body x` sai 2, porque o destino é o repo público;
  - 752-pd2: de `R702`, `cd <R702P> >| /dev/null; gh issue create --title termo702 --body x` sai 0.
mutacao:
  arquivo: `hooks/gate-publicacao-destino.cjs`
  de: `mapa: cwdPorSegmento(texto, o.cwd, ps, { noclobber: true })`
  para: `mapa: cwdPorSegmento(texto, o.cwd, ps)`
  bateria: `bash hooks/testa-gate-publicacao-destino.sh`
  fixture: testa-gate-publicacao-destino.sh, caso "752-pd1"
  timeout: 1200000
prova-na-base: verde — caso novo. Na base `17cc196a`, o gate toma o `cd` por comando, julga o destino em `R702P` (privado) e sai 0.
pronto quando: `bash hooks/testa-gate-publicacao-destino.sh` imprime `ok` em 752-pd1 e 752-pd2, sem falha na linha final.

### 6. Versão PATCH [tipo: docs]
atende: D5
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 1, 2, 3, 4, 5
O que fazer:
- Sobe para 2.19.1 (PATCH sobre a 2.19.0 que a #755 levou à `main` durante a rodada; nasceu 2.18.3) nos dois `plugin.json` e no selo do README. A entrada do CHANGELOG diz, do ponto de vista de quem usa, que os gates de `gh` param de tomar a palavra depois de `>|` por comando.
mutacao: n/a
  motivo: troca de número de versão e texto de changelog, sem comportamento a inverter
pronto quando: `node scripts/conferir-versao.cjs` sai 0, e `grep '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra 2.19.1 nos dois.

### 7. O segmentador do `gate-fechar-issue` não corta no `>|` (revisor, volta 1) [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/gate-fechar-issue.cjs`, `hooks/testa-gate-fechar-issue.sh`
depende de: 6
busca:
- repo | grep -n "function pipeDeNoclobber" hooks/lib/cwd-efetivo.cjs | nenhuma; a regra nasce aqui, sobre a `barrasAntesDe` da tarefa 2
- catalogo | pulado: a regra do ramo noclobber da lib, exportada para os gates casarem o texto
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: exporta `pipeDeNoclobber(cmd, i)`. O `|` em `i` é de `>|` quando está colado num `>` com número par de contrabarras antes.
- `hooks/gate-fechar-issue.cjs`: em `segmentosParaGate`, fora do PowerShell, o `|` que `pipeDeNoclobber` reconhece não separa.
- `hooks/testa-gate-fechar-issue.sh`: `caso_752` aceita o cwd em `C752`.
  - 752-fi3: do principal, a criação de PR com `--body-file corpo.txt >| log.txt` sai 0;
  - 752-fi4: do wt, `cd <principal> &&` a mesma criação de PR com `>| /dev/null` sai 0;
  - 752-fi5: do principal, `cd <wt> &&` a mesma criação de PR com `2>| err.txt` sai 2 citando `#12`.
mutacao:
  arquivo: `hooks/gate-fechar-issue.cjs`
  de: `    if (FERRAMENTA !== "PowerShell" && pipeDeNoclobber(cmd, i)) {`
  para: `    if (false) {`
  bateria: `bash hooks/testa-gate-fechar-issue.sh`
  fixture: testa-gate-fechar-issue.sh, caso "752-fi3"
  timeout: 1200000
prova-na-base: verde — caso novo. No HEAD `dc981ac8`, 752-fi3 sai 2 por cwd incerto (medido pelo revisor da volta 1); na base `17cc196a` sai 0.
pronto quando: `bash hooks/testa-gate-fechar-issue.sh` imprime `ok` em 752-fi1 a 752-fi5, com `0 falha(s)` na linha final.

### 8. O segmentador do `gate-subagente-sem-gh` não corta no `>|` (revisor, volta 1) [tipo: implementar]
atende: D2
arquivos: `hooks/gate-subagente-sem-gh.cjs`, `hooks/testa-gate-subagente-sem-gh.cjs`, `hooks/gate-publicacao-destino.cjs`, `hooks/testa-gate-publicacao-destino.sh`
depende de: 7
busca:
- repo | grep -n "function segmentosParaGate" hooks/gate-subagente-sem-gh.cjs | o segmentador que o gate-publicacao-destino reusa
- catalogo | pulado: a `pipeDeNoclobber` da tarefa 7
desfecho: estender
O que fazer:
- `hooks/gate-subagente-sem-gh.cjs`: `segmentosParaGate(cmd, opcoes = {})`. Sem `opcoes.powershell`, o `|` que `pipeDeNoclobber` reconhece não separa.
- `hooks/gate-publicacao-destino.cjs`: chama `segmentosParaGate(texto, { powershell: ps })`.
- `hooks/testa-gate-subagente-sem-gh.cjs`:
  - de `d752b`, `cd <d752a> && bash ./s.sh >| out.txt` e a forma com `2>| err.txt` saem 2;
  - `segmentosParaGate` não corta `bash ./s.sh >| out.txt`; corta o `\>|` seguido de um fechamento de Issue; com `{ powershell: true }`, corta.
- `hooks/testa-gate-publicacao-destino.sh`:
  - 752-pd3: de `R702P`, `cd <R702> &&` a criação de Issue com `>| out.txt` sai 2;
  - 752-pd4: de `R702`, `cd <R702P> &&` a mesma criação com `>| out.txt` sai 0.
mutacao:
  arquivo: `hooks/gate-subagente-sem-gh.cjs`
  de: `    if (opcoes.powershell !== true && pipeDeNoclobber(cmd, i)) {`
  para: `    if (false) {`
  bateria: `node hooks/testa-gate-subagente-sem-gh.cjs`
  fixture: testa-gate-subagente-sem-gh.cjs, caso "(#752) cd d752a && bash ./s.sh >| out.txt lê o s.sh de d752a → 2"
prova-na-base: verde — caso novo. No HEAD `dc981ac8`, de B, `cd A && bash ./s.sh >| out.txt` sai 0 (medido pelo revisor da volta 1); na base `17cc196a` sai 2.
pronto quando: `node hooks/testa-gate-subagente-sem-gh.cjs` imprime os casos `#752` como ok e `falhou: 0`, e `bash hooks/testa-gate-publicacao-destino.sh` imprime `ok` em 752-pd1 a 752-pd4, sem falha na linha final.

### 9. O mapa do arquivo carregado não pede `noclobber` no PowerShell (revisor, volta 2) [tipo: implementar]
atende: D2
arquivos: `hooks/gate-fechar-issue.cjs`, `hooks/testa-gate-fechar-issue.sh`
depende de: 8
busca:
- repo | grep -n "mapaArquivo = cwdPorSegmento" hooks/gate-fechar-issue.cjs | a chamada do arquivo carregado por `.` ou `source`
- catalogo | pulado: casa a chamada da lib com o `segmentosParaGate` da tarefa 7
desfecho: estender
O que fazer:
- `hooks/gate-fechar-issue.cjs`: o `mapaArquivo` pede `{ noclobber: FERRAMENTA !== "PowerShell" }`, a mesma condição do segmentador.
- `hooks/testa-gate-fechar-issue.sh`: `caso_752` aceita a ferramenta em `T752` (padrão Bash).
  - 752-fi6: na ferramenta PowerShell, do principal, `. ./f752.sh`, com o arquivo criando PR com `--body-file corpo.txt >| log.txt`, sai 0.
mutacao:
  arquivo: `hooks/gate-fechar-issue.cjs`
  de: `{ noclobber: FERRAMENTA !== "PowerShell" }`
  para: `{ noclobber: true }`
  bateria: `bash hooks/testa-gate-fechar-issue.sh`
  fixture: testa-gate-fechar-issue.sh, caso "752-fi6"
  timeout: 1200000
prova-na-base: verde — caso novo. No HEAD `87b85476`, 752-fi6 sai 2 por cwd incerto (medido pelo revisor da volta 2); na base `17cc196a` sai 0.
pronto quando: `bash hooks/testa-gate-fechar-issue.sh` imprime `ok` em 752-fi1 a 752-fi6, com `0 falha(s)` na linha final.
