'use strict';
// Escrita atômica: temporário no mesmo diretório e renomeação por cima, para o arquivo nunca ficar
// pela metade. Não serve para credencial: para ela, `gravarAtomico` de `conta-mover.cjs` (modo 0600).
const fs = require('fs');
const path = require('path');

function gravarTexto(arq, texto) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  const tmp = `${arq}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, texto, 'utf8');
    fs.renameSync(tmp, arq);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

const gravarJson = (arq, obj) => gravarTexto(arq, `${JSON.stringify(obj, null, 2)}\n`);

module.exports = { gravarTexto, gravarJson };
