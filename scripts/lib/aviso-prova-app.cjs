'use strict';
// Aviso do verificar sem prova no app (plano 2026-12-21, tarefa 2).
//
// POR QUE EXISTE. Quando o projeto tem skill `verificar-<app>`, o verificar tem de
// dirigir o app de verdade e citar a prova no --json (`prova_app`). Sem o campo, o
// fechamento passa e ninguém vê. Aqui vira um aviso no stderr do `marcar`, com o
// nome da skill. É aviso, não trava: nunca muda exit code nem impede a gravação.
//
// Só fs, path e o conferidor de pasta (skill-de-app.cjs). Sem git e sem rede.

const fs = require('fs');
const path = require('path');
const { detectar } = require('./skill-de-app.cjs');

// Devolve o texto do aviso, sem o prefixo `aviso:`, ou null quando não há o que avisar.
function avisoProvaApp({ raiz, extra }) {
  const skills = detectar(raiz);
  if (skills.length === 0) return null;
  const lista = skills.join(', ');
  const p = extra ? extra.prova_app : undefined;
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    return `o projeto tem skill de verificação (${lista}) e o --json veio sem "prova_app": dirija o app e cite {"skill","funcionalidade","evidencia"}, ou declare {"nao_se_aplica":"<motivo>"}`;
  }
  if (typeof p.nao_se_aplica === 'string' && p.nao_se_aplica.trim() !== '') return null;

  const falta = [];
  const skill = typeof p.skill === 'string' ? p.skill.trim().replace(/\\/g, '/') : '';
  const nomes = skills.map((s) => path.posix.basename(s));
  if (!skill || !(skills.includes(skill) || nomes.includes(skill))) {
    falta.push(`"skill" não é uma das detectadas (${lista})`);
  }
  if (typeof p.funcionalidade !== 'string' || p.funcionalidade.trim() === '') {
    falta.push('"funcionalidade" vazia');
  }
  const ev = typeof p.evidencia === 'string' ? p.evidencia.trim() : '';
  if (!ev || !fs.existsSync(path.resolve(raiz, ev))) {
    falta.push('"evidencia" não aponta para arquivo ou pasta que existe');
  }
  if (falta.length === 0) return null;
  return `prova_app incompleto: ${falta.join('; ')}`;
}

module.exports = { avisoProvaApp };
