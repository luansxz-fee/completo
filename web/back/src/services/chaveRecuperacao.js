/**
 * Chave de recuperação: plano B para "esqueci minha senha" que NÃO depende de e-mail.
 * Mostrada UMA vez (no cadastro ou em Perfil); no banco fica só o HMAC dela.
 */
const crypto = require('crypto');
const { env } = require('../config/env');

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I

/** "ABCD-EFGH-JKLM-NPQR" (16 caracteres, ~80 bits) */
function gerar() {
  const c = Array.from({ length: 16 }, () => ALFABETO[crypto.randomInt(0, ALFABETO.length)]).join('');
  return c.match(/.{4}/g).join('-');
}

const normalizar = (chave) => String(chave || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function hash(chave) {
  return crypto.createHmac('sha256', env.jwtSecret || 'dev').update(`chave:${normalizar(chave)}`).digest('hex');
}

function confere(chave, hashGuardado) {
  const a = Buffer.from(hash(chave));
  const b = Buffer.from(String(hashGuardado || '0'.repeat(64)));
  return a.length === b.length && crypto.timingSafeEqual(a, b) && !!hashGuardado;
}

module.exports = { gerar, hash, confere, normalizar };
