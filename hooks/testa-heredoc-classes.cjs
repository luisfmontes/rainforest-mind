#!/usr/bin/env node
"use strict";
// Bateria da classificacao do destino do heredoc (#737, design 2026-12-10-heredoc-inverter,
// D1 a D7 e D10). Chama `classificarDestinoDoHeredoc` da lib direto, sem spawn: o gate que
// usa a classe tem bateria propria. Os textos com id (`737-i3`, `c3`...) sao os da cobertura
// do levantamento (handoff da rodada, `cobertura.cjs`).
const path = require("path");
const lib = require(path.join(__dirname, "lib", "heredoc.cjs"));
const { classificarDestinoDoHeredoc, mascararCorposDeHeredoc, posicoesDeOperadorHeredoc, corpoDeHeredoc } = lib;

const BS = String.fromCharCode(92);
const W = "cat > t.sh <<'EOF'\ngit add -A\nEOF\n";
const PY = (corpo) => "python - <<'PY'\n" + corpo + "\nPY";

let ok = 0;
let falhou = 0;
const todos = [];

// Primeiro `<<` de `cmd` que abre heredoc (pula o `<<` de aritmetica e de here-string).
function classeDe(cmd) {
  if (typeof classificarDestinoDoHeredoc !== "function") throw new Error("classificarDestinoDoHeredoc nao exportada pela lib");
  for (const i of posicoesDeOperadorHeredoc(cmd)) {
    const h = corpoDeHeredoc(cmd, i);
    if (h === null) continue;
    return classificarDestinoDoHeredoc(cmd, i, h, Math.min(h.fim, cmd.length));
  }
  throw new Error("nenhum heredoc em: " + JSON.stringify(cmd));
}

function caso(nome, cmd, esperada) {
  todos.push(cmd);
  let r;
  try { r = classeDe(cmd); } catch (e) {
    falhou++;
    console.log(`FALHA ${nome}: esperado ${esperada}, veio erro (${e.message})`);
    return;
  }
  if (r && r.classe === esperada) { ok++; console.log(`ok   ${nome}`); }
  else { falhou++; console.log(`FALHA ${nome}: esperado ${esperada}, veio ${r && r.classe} (${r && r.motivo}; ${r && r.consumidor})`); }
}

// Controle que NAO pode sair analisado por construcao duvidosa.
function casoNaoDuvidoso(nome, cmd) {
  todos.push(cmd);
  let r;
  try { r = classeDe(cmd); } catch (e) { falhou++; console.log(`FALHA ${nome}: erro (${e.message})`); return; }
  if (r && r.motivo !== "construcao duvidosa") { ok++; console.log(`ok   ${nome}`); }
  else { falhou++; console.log(`FALHA ${nome}: saiu analisado por construcao duvidosa (${r && r.consumidor})`); }
}

console.log("== D2: consumidores inertes ==");
caso("D2.1 git commit -F -", "git commit -F - <<'EOF'\ngit add -A\nEOF", "inerte");
caso("D2.1 git commit -F arq", "cat > m.txt <<'EOF'\ngit add -A\nEOF\ngit commit -F m.txt", "inerte");
caso("D2.2 gh issue create --body-file -", "gh issue create --title t --body-file - <<'EOF'\ngit add -A\nEOF", "inerte");
caso("D2.2 cat > n.md + gh --body-file n.md", "cat > n.md <<'EOF'\ngit add -A\nEOF\ngh issue create --title t --body-file n.md", "inerte");
caso("D2.3 cat > a.txt, so gravar", "cat > a.txt <<'EOF'\ngit add -A\nEOF", "inerte");
caso("D2.4 cat no topo", "cat <<'EOF'\ngit add -A\nEOF", "inerte");
caso("D2.5 cat > a.txt + wc a.txt", "cat > a.txt <<'EOF'\ngit add -A\nEOF\nwc -l a.txt", "inerte");
caso("D2.6 cat > a.txt + git add a.txt", "cat > a.txt <<'EOF'\ngit add -A\nEOF\ngit add a.txt", "inerte");
caso("D2.7 cat > a.txt + ls", "cat > a.txt <<'EOF'\ngit add -A\nEOF\nls", "inerte");

console.log("== D3: interpretador nao-shell ==");
caso("D3 python - com print(1)", PY("print(1)"), "naoshell");
caso("D3 cat > t.py + python t.py", "cat > t.py <<'EOF'\nprint(1)\nEOF\npython t.py", "naoshell");
caso("D3 cat <<'EOF' | node -", "cat <<'EOF' | node -\nconsole.log(1)\nEOF", "naoshell");
// O resto chama interpretador nao-shell sem nomear o arquivo (`node t`): o design (D3) o
// trata como nao-shell, e o staging le so os trechos git do corpo.
caso("D3 cat > t.cjs + node t (737-i1)", "cat > t.cjs <<'EOF'\nrequire('child_process').execSync('git add -A')\nEOF\nnode t", "naoshell");

console.log("== D4: o resto e julgado inteiro ==");
caso("D4 cat > t.sh + sh *.sh: analisado", W + "sh *.sh", "analisado");
caso("D4 cat > t.sh + # don't + sh t.sh", W + "# don't\nsh t.sh", "analisado");
caso("D4 cat > t.sh + git config alias.x '!sh t.sh'", W + "git config --global alias.x '!sh t.sh'; git x", "analisado");
caso("D4 cat > t.sh + while read f; do sh $f", W + "ls *.sh | while read f; do sh \"$f\"; done", "analisado");

console.log("== D5: construcoes duvidosas na linha do heredoc ==");
caso("D5 ${ multilinha", "cat > t.sh <<'EOF' ${a:-\n}\ngit add -A\nEOF\nsh t.sh", "analisado");
caso("D5 crase", "cat > t.sh <<'EOF' `echo\n`\ngit add -A\nEOF\nsh t.sh", "analisado");
caso("D5 $((", "cat > t.sh <<'EOF' $((1+\n1))\ngit add -A\nEOF", "analisado");
caso("D5 <(", "cat > t.sh <<'EOF' <(echo\n)\ngit add -A\nEOF\nsh t.sh", "analisado");
// Aspa aberta de verdade: a escapada (`it\'s`) e balanceada no bash.
caso("D5 aspa desbalanceada", "cat > t.sh <<'EOF'; echo \"a\ngit add -A\nEOF", "analisado");
caso("D5 >&3", "exec 3>t.sh\ncat >&3 <<'EOF'\ngit add -A\nEOF\nsh t.sh", "analisado");
caso("D5 >&10 (descritor de dois digitos)", "exec 10>t.sh\ncat >&10 <<'EOF'\ngit add -A\nEOF\nsh t.sh", "analisado");
caso("D5 >&$fd (descritor em variavel)", "exec {fd}>t.sh\ncat >&$fd <<'EOF'\ngit add -A\nEOF\nsh t.sh", "analisado");
caso("D5 sem fechamento", "cat > t.sh <<'EOF'\ngit add -A", "analisado");
casoNaoDuvidoso("D5 controle R3b ${x:-$'\\''}<<'A' nao e duvidoso", "echo ${x:-$'" + BS + "''}<<'A'\ngit add -A\nA");

console.log("== D6: delimitador sem aspas ==");
caso("D6 <<EOF sem expansao com cat > a.txt: inerte", "cat > a.txt <<EOF\ngit add -A\nEOF", "inerte");
caso("D6 <<EOF com $(x) no corpo: analisado", "cat > a.txt <<EOF\n$(git add -A)\nEOF", "analisado");

console.log("== D7: o . so conta em posicao de comando ==");
caso("D7 ls . && python - <<'PY': naoshell", "ls . && " + PY("print(1)"), "naoshell");
caso("D7 find . -name x ; python - <<'PY': naoshell", "find . -name x ; " + PY("print(1)"), "naoshell");
caso("D7 . /dev/stdin <<'EOF': analisado", ". /dev/stdin <<'EOF'\ncd /tmp\nEOF", "analisado");

console.log("== D10: dado de stdin de executor com script proprio ==");
caso("D10 cat > dados.txt + python script.py < dados.txt: inerte", "cat > dados.txt <<'EOF'\ngit add -A\nEOF\npython script.py < dados.txt", "inerte");
caso("D10 cat > dados.txt + sh x.sh < dados.txt: inerte", "cat > dados.txt <<'EOF'\ngit add -A\nEOF\nsh x.sh < dados.txt", "inerte");
caso("D10 controle: cat > t.sh + sh < t.sh: analisado", W + "sh < t.sh", "analisado");
caso("D10 cat dados.txt | node x.js: inerte", "cat > dados.txt <<'EOF'\ngit add -A\nEOF\ncat dados.txt | node x.js", "inerte");
caso("D10 cat d.txt | node tool.cjs -: inerte", "cat > d.txt <<'EOF'\ngit add -A\nEOF\ncat d.txt | node tool.cjs -", "inerte");
caso("copia: cp nota.md copia.md: inerte", "cat > nota.md <<'EOF'\ngit add -A\nEOF\ncp nota.md copia.md", "inerte");
caso("copia: cp t.sh u.sh + sh u.sh: analisado", W + "cp t.sh u.sh\nsh u.sh", "analisado");
caso("stdin de leitor: grep x <<'EOF': inerte", "grep x <<'EOF'\ngit add -A\nEOF", "inerte");

// Revisao de seguranca do commit 6746a736: formas que a primeira versao deixava inertes.
console.log("== contornos da revisao de seguranca ==");
caso("contorno (cat <<'EOF') | sh: analisado", "(cat <<'EOF') | sh\ngit add -A\nEOF", "analisado");
caso("contorno { cat <<'EOF'; } | sh: analisado", "{ cat <<'EOF'; } | sh\ngit add -A\nEOF", "analisado");
caso("contorno python t.py; sh *.py: analisado", "cat > t.py <<'EOF'\ngit add -A\nEOF\npython t.py; sh *.py", "analisado");
caso("contorno sed 'e sh t.sh': analisado", W + "sed -n 'e sh t.sh' a.txt", "analisado");
caso("contorno git bisect run sh t.sh: analisado", W + "git bisect run sh t.sh", "analisado");
caso("contorno git rebase -x 'sh t.sh': analisado", W + "git rebase -x 'sh t.sh' HEAD~1", "analisado");
caso("contorno git submodule foreach 'sh t.sh': analisado", W + "git submodule foreach 'sh t.sh'", "analisado");
caso("contorno git grep --open-files-in-pager=: analisado", W + "git grep --open-files-in-pager='sh t.sh' x", "analisado");
caso("contorno gh alias set x '!sh t.sh': analisado", W + "gh alias set --shell x 'sh t.sh'; gh x", "analisado");
// Segunda revisao de seguranca (commit 2e4dde1f).
caso("contorno cp t.sh .git/hooks/pre-commit: analisado", W + "cp t.sh .git/hooks/pre-commit", "analisado");
caso("contorno cp t.sh ~/.bashrc: analisado", W + "cp t.sh ~/.bashrc", "analisado");
caso("contorno cat t.sh | awk '{system($0)}': analisado", W + "cat t.sh | awk '{system($0)}'", "analisado");
caso("contorno git fetch --upload-p= (abreviada): analisado", W + "git fetch --upload-p='sh t.sh' origin", "analisado");
caso("contorno git clone -u 'sh t.sh': analisado", W + "git clone -u 'sh t.sh' x y", "analisado");
caso("contorno { + cat <<'EOF' + } | sh (multilinha): analisado", "{\ncat <<'EOF'\ngit add -A\nEOF\n} | sh", "analisado");
caso("contorno while; do cat <<'EOF' ... done | sh: analisado", "while true; do\ncat <<'EOF'\ngit add -A\nEOF\nbreak; done | sh", "analisado");
caso("contorno python - <<'PY' | sh: analisado", "python - <<'PY' | sh\nprint('git add -A')\nPY", "analisado");
caso("contorno cat <<'EOF' | python - | sh: analisado", "cat <<'EOF' | python - | sh\nprint('git add -A')\nEOF", "analisado");
// Terceira revisao de seguranca (commit 61c9fcbe).
caso("contorno { cat <<'EOF' ... } > t.sh + sh t.sh: analisado", "{\ncat <<'EOF'\ngit add -A\nEOF\n} > t.sh\nsh t.sh", "analisado");
caso("contorno cp t.sh $D: analisado", W + "cp t.sh $D", "analisado");
caso("contorno cp -t .git/hooks t.sh: analisado", W + "cp -t .git/hooks t.sh", "analisado");
caso("contorno cd sub && cp t.sh x.sh: analisado", W + "cd sub && cp t.sh x.sh", "analisado");
caso("contorno git -C . clone -u 'sh t.sh': analisado", W + "git -C . clone -u 'sh t.sh' x y", "analisado");
// cat dentro de $(...): o dono da substituicao decide (bateria do gate-worktree, #552).
// A lib nao acha `<<` dentro de aspas duplas; o gate-worktree (mascaraHeredocsBash) troca
// `"$(` por ` $(` antes de chamar a mascara, e os casos usam essa forma.
caso("substituicao: git commit -m \"$(cat <<'EOF' ...)\": inerte", "git commit -m  $(cat <<'EOF'\ncd - e git add -A\nEOF\n)\"", "inerte");
caso("substituicao: gh pr create --body \"$(cat <<'EOF' ...)\": inerte", "gh pr create --title t --body  $(cat <<'EOF'\nx (y). Z\nEOF\n)\"", "inerte");
caso("contorno eval \"$(cat <<'EOF' ...)\": analisado", "eval  $(cat <<'EOF'\ngit add -A\nEOF\n)\"", "analisado");
caso("contorno bash -c \"$(cat <<'EOF' ...)\": analisado", "bash -c  $(cat <<'EOF'\ngit add -A\nEOF\n)\"", "analisado");
caso("contorno git -c x=y commit -m \"$(cat <<'EOF' ...)\": analisado", "git -c alias.commit='!sh' commit -m  $(cat <<'EOF'\ngit add -A\nEOF\n)\"", "analisado");
// Quinta revisao de seguranca (commit 027e52f3): a saida da substituicao segue adiante.
caso("contorno echo $(cat <<'EOF' ...) | sh: analisado", "echo  $(cat <<'EOF'\ngit add -A\nEOF\n) | sh", "analisado");
caso("contorno bash <(echo $(cat <<'EOF' ...)): analisado", "bash <(echo  $(cat <<'EOF'\ngit add -A\nEOF\n))", "analisado");
caso("contorno gh meualias --body $(cat <<'EOF' ...): analisado", "gh meualias --body  $(cat <<'EOF'\ngit add -A\nEOF\n)\"", "analisado");
// Sexta revisao (commit 978c9375): continuacao e aspa depois da substituicao.
caso("contorno echo $(cat ...) com continuacao antes do | sh: analisado", "echo  $(cat <<'EOF'\ngit add -A\nEOF\n) " + BS + "\n| sh", "analisado");
caso("contorno echo $(cat ...) com comando entre o fecho e o ): analisado", "echo  $(cat <<'EOF'\ngit add -A\nEOF\n; true) | sh", "analisado");
caso("contorno echo $(cat ...) com ) em linha posterior e redirecionamento: analisado", "echo  $(cat <<'EOF'\ngit add -A\nEOF\n\n  ) > a.sh", "analisado");
caso("contorno echo $(cat ...) \"a;b\" | sh: analisado", "echo  $(cat <<'EOF'\ngit add -A\nEOF\n) \"a;b\" | sh", "analisado");
caso("vizinho legitimo: git commit -m $(cat ...) && git push: inerte", "git commit -m  $(cat <<'EOF'\nnota (x). Fim\nEOF\n)\" && git push", "inerte");
// Quarta revisao de seguranca (commit e939a9fd): opcao global desconhecida do git.
caso("contorno git --bogus clone -u 'sh t.sh': analisado", W + "git --bogus clone -u 'sh t.sh' x y", "analisado");
caso("vizinho legitimo: git add -u depois de gravar: inerte", "cat > a.txt <<'EOF'\nx\nEOF\ngit add -u", "inerte");
caso("vizinho legitimo: cat d.txt | sort: inerte", "cat > d.txt <<'EOF'\nb\na\nEOF\ncat d.txt | sort", "inerte");
caso("vizinho legitimo: cat <<'EOF' | node -: naoshell", "cat <<'EOF' | node -\nconsole.log(1)\nEOF", "naoshell");
caso("vizinho legitimo: git commit -m depois de gravar: inerte", "cat > a.txt <<'EOF'\ngit add -A\nEOF\ngit add a.txt && git commit -m \"nota nova\"", "inerte");

console.log("== invariante: comprimento e \\n preservados ==");
{
  const ruins = [];
  for (const cmd of todos) {
    for (const op of [{}, { scriptNaoShell: true }, { scriptNaoShell: true, soGitNoAnalisado: true }]) {
      let m;
      try { m = mascararCorposDeHeredoc(cmd, op); } catch (e) { ruins.push(JSON.stringify(op) + " erro " + e.message); continue; }
      const nl = (s) => [...s].map((c, k) => (c === "\n" ? k : -1)).filter((k) => k >= 0).join(",");
      if (m.length !== cmd.length || nl(m) !== nl(cmd)) ruins.push(JSON.stringify(op) + " " + JSON.stringify(cmd.slice(0, 40)));
    }
  }
  if (ruins.length === 0) { ok++; console.log("ok   invariante: comprimento e \\n preservados"); }
  else { falhou++; console.log("FALHA invariante: comprimento e \\n preservados: " + ruins.slice(0, 5).join(" | ")); }
}

// Revisao do fluxo: a classificacao era recursiva e exponencial no numero de heredocs
// (N=10 levava 8,7 s), e no teto de profundidade deixava de mascarar. Com o ponto fixo,
// dez corpos que sao dado saem em branco, e depressa.
{
  let cmd = "";
  for (let k = 0; k < 10; k++) cmd += "cat > f" + k + ".txt <<'EOF'\ntexto " + k + "\nEOF\n";
  cmd += "ls";
  const t0 = Date.now();
  const m = mascararCorposDeHeredoc(cmd, { scriptNaoShell: true });
  const ms = Date.now() - t0;
  const visiveis = (m.match(/texto \d/g) || []).length;
  if (visiveis === 0 && ms < 3000) { ok++; console.log("ok   dez heredocs que sao dado: corpos em branco em " + ms + " ms"); }
  else { falhou++; console.log("FALHA dez heredocs que sao dado: " + visiveis + " corpo(s) visivel(is), " + ms + " ms (esperado 0 e menos de 3000)"); }
  // Orcamento de tamanho (revisao 2): 16 corpos de 4 KB passam de 100.000 em heredocs x
  // bytes; tudo fica analisado (corpo visivel) e a classificacao nao roda.
  let grande = "";
  for (let k = 0; k < 16; k++) grande += "cat > d" + k + ".md <<'EOF'\n" + ("linha de texto " + k + "\n").repeat(250) + "EOF\n";
  grande += "ls";
  const t1 = Date.now();
  const mg = mascararCorposDeHeredoc(grande, { scriptNaoShell: true });
  const ms1 = Date.now() - t1;
  if (/linha de texto 15/.test(mg) && ms1 < 1000) { ok++; console.log("ok   16 corpos de 4 KB: fora do orcamento, analisados em " + ms1 + " ms"); }
  else { falhou++; console.log("FALHA 16 corpos de 4 KB: " + ms1 + " ms, corpo visivel=" + /linha de texto 15/.test(mg) + " (esperado visivel e menos de 1000 ms)"); }
  // Heredoc unico nao tem orcamento (revisao 4): 500 KB de dado saem em branco, e depressa.
  const unico = "cat > doc.md <<'EOF'\n" + "linha de texto do documento\n".repeat(18000) + "EOF\nls";
  const t2 = Date.now();
  const mu = mascararCorposDeHeredoc(unico, { scriptNaoShell: true });
  const ms2 = Date.now() - t2;
  if (!/linha de texto/.test(mu) && ms2 < 3000) { ok++; console.log("ok   heredoc unico de 500 KB que e dado: corpo em branco em " + ms2 + " ms"); }
  else { falhou++; console.log("FALHA heredoc unico de 500 KB: " + ms2 + " ms, corpo visivel=" + /linha de texto/.test(mu) + " (esperado em branco e menos de 3000 ms)"); }
  // O corpo que um corpo vizinho executa segue analisado, com o vizinho ja decidido.
  const cadeia = "cat > a.sh <<'A'\ngit add -A\nA\ncat > b.sh <<'B'\nsh a.sh\nB\nsh b.sh";
  const mc = mascararCorposDeHeredoc(cadeia, { scriptNaoShell: true });
  if (/git add -A/.test(mc)) { ok++; console.log("ok   cadeia sh b.sh -> sh a.sh: corpo de a.sh segue visivel"); }
  else { falhou++; console.log("FALHA cadeia sh b.sh -> sh a.sh: corpo de a.sh mascarado: " + JSON.stringify(mc)); }
}

// D14: teto de corpo analisado.
{
  const { tetoDoAnalisado, TETO_ANALISADO_BYTES, TETO_ANALISADO_LINHAS, TETO_HEREDOCS } = require("./lib/heredoc.cjs");
  const teto = (nome, cond, detalhe) => { if (cond) { ok++; console.log("ok   " + nome); } else { falhou++; console.log("FALHA " + nome + ": " + detalhe); } };
  // Corpo analisado com exatamente N bytes, em linhas "echo xx...", sem passar de L linhas.
  const corpoDe = (bytes, linhaTam) => { const l = "echo " + "x".repeat(linhaTam - 6) + "\n"; let c = l.repeat(Math.floor(bytes / l.length)); c += "#".repeat(bytes - c.length); return c; };
  const analisado = (corpo) => "bash <<'EOF'\n" + corpo + "\nEOF";
  const noTeto = corpoDe(TETO_ANALISADO_BYTES, 40);
  const t0 = tetoDoAnalisado(analisado(noTeto));
  teto("teto: corpo analisado exatamente no teto nao excede", t0.excede === false && t0.bytes === TETO_ANALISADO_BYTES && t0.linhas <= TETO_ANALISADO_LINHAS, JSON.stringify(t0));
  const t1 = tetoDoAnalisado(analisado(noTeto + "#"));
  teto("teto: um byte acima do teto excede", t1.excede === true && t1.bytes === TETO_ANALISADO_BYTES + 1, JSON.stringify(t1));
  const t2 = tetoDoAnalisado(analisado("true\n".repeat(TETO_ANALISADO_LINHAS).slice(0, -1) + "\ntrue"));
  teto("teto: uma linha acima do teto de linhas excede", t2.excede === true && t2.linhas === TETO_ANALISADO_LINHAS + 1, JSON.stringify(t2));
  const t3 = tetoDoAnalisado("cat > n.md <<'EOF'\n" + "texto\n".repeat(200000) + "EOF");
  teto("teto: corpo inerte de 1 MB nao conta", t3.excede === false && t3.bytes === 0, JSON.stringify(t3));
  // Revisao 6: o teto de contagem (TETO_HEREDOCS) coincide com o orcamento da lib; acima dele
  // barra antes de classificar, entao o caminho "fora do orcamento" nao chega a somar bytes.
  let fora = ""; for (let i = 0; i < TETO_HEREDOCS; i++) fora += "bash <<'E" + i + "'\n" + "y".repeat(2000) + "\nE" + i + "\n";
  const t4 = tetoDoAnalisado(fora + "ls");
  teto("teto: " + TETO_HEREDOCS + " heredocs analisados somam todos", t4.bytes === TETO_HEREDOCS * 2000 && t4.excede === false && t4.heredocs === TETO_HEREDOCS, JSON.stringify(t4));
  const t6 = tetoDoAnalisado("bash <<'E'\nE\n".repeat(TETO_HEREDOCS + 1) + "ls");
  teto("teto: " + (TETO_HEREDOCS + 1) + " heredocs vazios excedem pela contagem", t6.excede === true && t6.heredocs === TETO_HEREDOCS + 1, JSON.stringify(t6));
  const t7 = tetoDoAnalisado("cat > n.md <<'E'\nE\n".repeat(TETO_HEREDOCS + 1) + "ls");
  teto("teto: " + (TETO_HEREDOCS + 1) + " heredocs inertes tambem contam", t7.excede === true, JSON.stringify(t7));
  // Revisao 7: heredoc dentro de `${...}` conta pela contagem bruta; `<<` no corpo de dado nao.
  const t8 = tetoDoAnalisado("x=${y:-$(cat <<'E'\nE\n)}\n".repeat(TETO_HEREDOCS + 1) + "ls");
  teto("teto: " + (TETO_HEREDOCS + 1) + " heredocs dentro de ${...} excedem", t8.excede === true && t8.heredocs > TETO_HEREDOCS, JSON.stringify(t8));
  const t9 = tetoDoAnalisado("cat > x.cpp <<'EOF'\n" + "cout << a << b;\n".repeat(20) + "EOF");
  teto("teto: 40 << de C++ num corpo de dado nao contam", t9.excede === false, JSON.stringify(t9));
  const t5 = tetoDoAnalisado("git status && ls");
  teto("teto: comando sem heredoc da zero", t5.excede === false && t5.bytes === 0 && t5.linhas === 0, JSON.stringify(t5));
}

console.log(`== resultado: ${ok} ok, ${falhou} falha(s) ==`);
process.exit(falhou > 0 ? 1 : 0);
