#!/usr/bin/env node
// #900: nenhuma grafia do valor de uma opção do pwsh pode esconder o `-Command` que vem depois. Em vez de casos
// escolhidos à mão, combina pedaços (aspas, contrabarra, variável) de 1 a 3, nos dois modos do tokenizador.
const { tokensComAspas, textoAPartir, desempacotarWrapperDeString, internosDoWrapper } = require("./lib/tokens-comando.cjs");

const CB = String.fromCharCode(92);
const PEDACOS = ["a", "/s", CB + " ", CB + "'", CB + '"', CB + CB, '"b c"', "'d e'", '"$D"', "$X", '""', `"x'y"`, `'x"y'`,
  '"p' + CB + '"q"', "${X}", '"${D}"', "-c", "{", "=", "'$'"];
const le = (linha, contrabarra, ferramenta = "Bash") =>
  desempacotarWrapperDeString(textoAPartir(tokensComAspas(linha, { contrabarra }), 0), { ferramenta });

let ok = 0, falhou = 0;
const confere = (nome, certo, detalhe) => {
  if (certo) { ok += 1; console.log(`  ok    ${nome}`); } else { falhou += 1; console.log(`  FALHA ${nome}: ${detalhe}`); }
};

const valores = [];
for (const a of PEDACOS) {
  valores.push(a);
  for (const b of PEDACOS) { valores.push(a + b); for (const c of PEDACOS) valores.push(a + b + c); }
}
for (const contrabarra of [false, true]) for (const opcao of ["-WorkingDirectory", "-wd", "-ep"]) {
  const perdidos = [];
  for (const v of valores) for (const cmd of ['"git add -A"', "'git add -A'"]) {
    const linha = `pwsh ${opcao} ${v} -Command ${cmd}`;
    const r = le(linha, contrabarra);
    if (!r.ilegivel && (r.interno || "").trim() !== "git add -A") perdidos.push(linha);
  }
  confere(`${opcao}, contrabarra=${contrabarra}: ${valores.length * 2} linhas, -Command sempre lido ou ilegivel`,
    perdidos.length === 0, `${perdidos.length} perdidas, ex.: ${perdidos.slice(0, 3).join(" | ")}`);
}

// A grafia do nome da opção e a do próprio -Command também não escondem o comando.
{
  const nomes = ["-wd", "-'w'd", '"-wd"', '-w"d"', "-WorkingDirectory", "'-Working'Directory", CB + "-wd", "-" + CB + "wd", '-"ep"'];
  const comandos = ["-Command", "-c", '"-Command"', "-'Comm'and", '-Comm"and"', "'-'c", "-" + CB + "c", CB + "-Command"];
  for (const contrabarra of [false, true]) {
    const perdidos = [];
    for (const n of nomes) for (const c of comandos) for (const v of PEDACOS) for (const antes of ["", "-NoProfile ", "-No'Profile' "]) {
      const linha = `pwsh ${antes}${n} ${v} ${c} "git add -A"`;
      const r = le(linha, contrabarra);
      if (!r.ilegivel && (r.interno || "").trim() !== "git add -A") perdidos.push(linha);
    }
    confere(`grafia do nome da opcao, contrabarra=${contrabarra}`, perdidos.length === 0, `${perdidos.length} perdidas, ex.: ${perdidos.slice(0, 3).join(" | ")}`);
  }
}

// Quem não barra por ilegibilidade (matar por nome, instalar) recebe o comando mesmo quando a opção não se lê.
for (const contrabarra of [false, true]) {
  const perdidos = [];
  for (const v of valores) for (const cmd of ['-Command "git add -A"', "-comm 'git add -A'"]) {
    const linha = `pwsh -wd ${v} ${cmd}`;
    const toks = tokensComAspas(linha, { contrabarra });
    if (!internosDoWrapper(toks, 0, linha).some((t) => /^git add -A/.test(t.trim()))) perdidos.push(linha);
  }
  confere(`internosDoWrapper sempre traz o comando, contrabarra=${contrabarra}`, perdidos.length === 0, `${perdidos.length} perdidas, ex.: ${perdidos.slice(0, 3).join(" | ")}`);
}

// Aninhado, o número de leituras tem teto: sem ele, 200 níveis levavam 12 s e o hook estourava o tempo.
{
  let chamadas = 0;
  const desce = (texto, nivel) => {
    chamadas += 1;
    if (nivel < 60) for (const t of internosDoWrapper(tokensComAspas(texto), 0, texto)) desce(t, nivel + 1);
  };
  desce(`pwsh -wd a${CB}'b -com `.repeat(60) + "ls", 0);
  confere("aninhado: leituras com teto", chamadas < 500, `${chamadas} chamadas`);
}

// Valor com separador é lido também como comando: o `powershell` que não conhece a opção o executa.
for (const exe of ["powershell", "pwsh"]) for (const v of ["'x; git add -A'", '"x;git add -A"', "'x | git add -A'", "'(git add -A)'"]) {
  for (const fim of ["", ' -Command "ls"', " -Command \"echo it's\"", " -File a.ps1", " -ec ZQBjAGgAbwA="]) {
    const r = le(`${exe} -wd ${v}${fim}`, false);
    confere(`${exe} -wd ${v}${fim} traz o valor`, (r.interno || "").includes("git add -A"), JSON.stringify(r));
  }
}
// As aspas de dentro do valor ficam: sem elas, `user.name='a b'` virava duas palavras e o `add -A` deixava de ser o subcomando.
for (const [v, espera] of [[`"x; git -c user.name='a b' add -A"`, "git -c user.name='a b' add -A"], [`'x; git -c user.name="a b" add -A'`, 'git -c user.name="a b" add -A']]) {
  for (const fim of ["", ' -Command "ls"', " -File a.ps1", " -ec ZQBjAGgAbwA="]) for (const contrabarra of [false, true]) {
    const r = le(`powershell -wd ${v}${fim}`, contrabarra);
    confere(`aspas de dentro: ${v}${fim}, contrabarra=${contrabarra}`, (r.interno || "").includes(espera), JSON.stringify(r));
  }
}
// O valor não altera a leitura do comando de verdade: ele sai inteiro e em primeiro lugar.
for (const v of ['"x;#"', "'x;('", "'(#'", "'x;<<E'", "'x|'", "'x&&'", "'x;{'", "'x; echo `'"]) {
  const r = le(`pwsh -WorkingDirectory ${v} -Command "git add -A"`, false);
  confere(`valor ${v} nao esconde o comando`, r.ilegivel || (r.interno || "").split("\n")[0].trim() === "git add -A", JSON.stringify(r));
}
for (const v of ['"C:/Program Files (x86)/a"', "'C:/Program Files (x86)'"]) {
  const r = le(`powershell -WorkingDirectory ${v} -Command "ls"`, false, "PowerShell");
  confere(`(x86) no caminho nao e separador: ${v}`, !r.ilegivel && r.interno.trim() === "ls", JSON.stringify(r));
}
{
  const r = le('powershell -WorkingDirectory "C:/R&D" -File ./a.ps1', false, "PowerShell");
  confere("pasta R&D com -File continua legivel, e o script segue", !r.ilegivel && r.interno === 'powershell -File "./a.ps1"\nC:/R&D', JSON.stringify(r));
}

// Depois do -Command, o que parece opção do pwsh é do comando interno e sai como veio.
for (const c of ['-Command env -S "git add -A"', '-c env -w "git add -A"', '-NoProfile -Command x -v "git add -A" -o "git push"']) {
  for (const contrabarra of [false, true]) {
    const r = le(`pwsh ${c}`, contrabarra);
    confere(`comando interno intacto: ${c}, contrabarra=${contrabarra}`, (r.interno || "").includes("git add -A"), JSON.stringify(r));
  }
}

// O outro lado: valor comum continua legível.
for (const v of [".", "C:/a/b", `C:${CB}a${CB}b`, '"C:/a b"', "'C:/a b'", '"$D"', '"${D}/x y"', '"$D"/sub', "'./a'/sub", `"it's"`]) {
  for (const contrabarra of [false, true]) {
    const r = le(`pwsh -WorkingDirectory ${v} -Command "ls"`, contrabarra);
    confere(`valor comum ${v}, contrabarra=${contrabarra}`, !r.ilegivel && r.interno.trim() === "ls", JSON.stringify(r));
  }
}
for (const v of [`C:${CB}a${CB}`, `"C:${CB}a${CB}"`]) {
  const r = le(`powershell -WorkingDirectory ${v} -Command "ls"`, false, "PowerShell");
  confere(`PowerShell, pasta com contrabarra final ${v}`, !r.ilegivel && r.interno.trim() === "ls", JSON.stringify(r));
}

console.log(`== resultado: ${ok} ok, ${falhou} falha(s) ==`);
process.exit(falhou ? 1 : 0);
