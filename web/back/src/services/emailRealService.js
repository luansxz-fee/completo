/**
 * Verifica se um e-mail "parece real" SEM enviar nada e sem pedir código:
 *   1. formato (RFC simplificado)
 *   2. domínio descartável / de exemplo  → recusa
 *   3. erro de digitação comum (gmial.com, hotmial.com…) → recusa e sugere o certo
 *   4. o domínio existe e recebe e-mail (consulta DNS: registro MX, ou A/AAAA como alternativa)
 *
 * Limite honesto: não existe como saber se a CAIXA existe (asdkjh@gmail.com) sem enviar
 * uma mensagem. Se o DNS estiver fora do ar (erro de rede), a verificação é ignorada
 * para não impedir cadastros por falha nossa.
 */
const dns = require('dns').promises;

const DESCARTAVEIS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'sharklasers.com', '10minutemail.com',
  '10minutemail.net', 'tempmail.com', 'temp-mail.org', 'temp-mail.io', 'tempmail.net', 'yopmail.com', 'yopmail.fr',
  'trashmail.com', 'getnada.com', 'throwawaymail.com', 'maildrop.cc', 'dispostable.com', 'fakeinbox.com', 'mintemail.com',
  'mohmal.com', 'emailondeck.com', 'tempail.com', 'burnermail.io', 'discard.email', 'spamgourmet.com', 'mailnesia.com',
  'tempr.email', 'moakt.com', 'inboxkitten.com', 'mail.tm', 'tmpmail.org', 'tmpmail.net', 'fakemail.net', 'emailfake.com',
  'generator.email', 'mytemp.email', 'spam4.me', 'grr.la', 'byom.de', 'tempinbox.com', 'minuteinbox.com', 'cs.email',
  'example.com', 'example.org', 'example.net', 'teste.teste', 'localhost', 'invalid',
]);

const ERROS_COMUNS = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmail.con': 'gmail.com', 'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.com.br': 'gmail.com', 'gmeil.com': 'gmail.com',
  'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'hotmal.com': 'hotmail.com',
  'hotmail.com.com': 'hotmail.com', 'outlok.com': 'outlook.com', 'outloook.com': 'outlook.com', 'outlook.con': 'outlook.com',
  'yaho.com': 'yahoo.com', 'yahho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'yahoo.com.com': 'yahoo.com',
  'iclod.com': 'icloud.com', 'icloud.con': 'icloud.com', 'icoud.com': 'icloud.com', 'uol.com': 'uol.com.br',
  'bol.com': 'bol.com.br', 'terra.com': 'terra.com.br',
};

// Provedores muito conhecidos: dispensam consulta ao DNS (e nunca são barrados por falha de rede).
const CONHECIDOS = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com', 'yahoo.com', 'yahoo.com.br',
  'icloud.com', 'me.com', 'uol.com.br', 'bol.com.br', 'terra.com.br', 'globo.com', 'ig.com.br', 'r7.com',
  'protonmail.com', 'proton.me', 'zoho.com', 'aol.com', 'gmx.com', 'hotmail.com.br', 'outlook.com.br', 'live.com.br',
]);
const DOMINIO_CONTROLE = 'gmail.com'; // usado para saber se o DNS do servidor está funcionando

const REGEX_LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/;
const REGEX_DOMINIO = /^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;

let resolvedor = {
  mx: (d) => dns.resolveMx(d),
  a: (d) => dns.resolve4(d),
  aaaa: (d) => dns.resolve6(d),
};
const cache = new Map(); // domínio → { ok, em }
const VALIDADE_CACHE_MS = 60 * 60 * 1000;

function definirResolvedor(r) {
  resolvedor = r;
  cache.clear();
  ultimoControle = { ok: false, em: 0 };
}

const comTempo = (promessa, ms = 3000) =>
  Promise.race([promessa, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), ms))]);

/**
 * O DNS deste servidor está funcionando? Só confiamos em "domínio não existe" se um domínio
 * que SABEMOS que existe for resolvido agora. Senão o problema é a rede, não o endereço digitado.
 */
let ultimoControle = { ok: false, em: 0 };
async function dnsSaudavel() {
  const idade = Date.now() - ultimoControle.em;
  if (ultimoControle.ok && idade < 5 * 60 * 1000) return true;
  if (!ultimoControle.ok && idade < 20 * 1000) return false;
  let ok = false;
  try {
    const mx = await comTempo(resolvedor.mx(DOMINIO_CONTROLE));
    ok = Array.isArray(mx) && mx.length > 0;
  } catch {
    ok = false;
  }
  ultimoControle = { ok, em: Date.now() };
  return ok;
}

/** true = o domínio recebe e-mail · false = não existe / não recebe · null = DNS indisponível (não sabemos) */
async function dominioRecebeEmail(dominio) {
  const guardado = cache.get(dominio);
  if (guardado && Date.now() - guardado.em < VALIDADE_CACHE_MS) return guardado.ok;

  let resultado;
  try {
    const mx = await comTempo(resolvedor.mx(dominio));
    if (Array.isArray(mx) && mx.length > 0) {
      // "MX 0 ." (RFC 7505) declara que o domínio NÃO recebe e-mail
      resultado = mx.some((r) => r.exchange && r.exchange !== '.');
    }
  } catch (erro) {
    if (!['ENODATA', 'ENOTFOUND', 'ENOTIMP'].includes(erro.code)) {
      return null; // timeout / servidor DNS fora: não bloqueia ninguém
    }
  }

  if (resultado === undefined) {
    // sem MX: por RFC o próprio domínio (registro A/AAAA) recebe e-mail
    try {
      const a = await comTempo(resolvedor.a(dominio));
      resultado = Array.isArray(a) && a.length > 0;
    } catch (e1) {
      try {
        const aaaa = await comTempo(resolvedor.aaaa(dominio));
        resultado = Array.isArray(aaaa) && aaaa.length > 0;
      } catch (e2) {
        if (['ENODATA', 'ENOTFOUND'].includes(e1.code) && ['ENODATA', 'ENOTFOUND'].includes(e2.code)) resultado = false;
        else return null;
      }
    }
  }

  if (resultado === false && !(await dnsSaudavel())) return null; // DNS quebrado: não culpe o usuário
  cache.set(dominio, { ok: resultado, em: Date.now() });
  return resultado;
}

/**
 * @returns {Promise<{ok:true, email:string} | {ok:false, motivo:string, mensagem:string, sugestao?:string}>}
 */
async function validarEmailReal(bruto, { verificarDns = process.env.VALIDAR_EMAIL_DNS !== 'false' } = {}) {
  const email = String(bruto || '').trim().toLowerCase();
  const invalido = (motivo, mensagem, extra = {}) => ({ ok: false, motivo, mensagem, ...extra });

  const partes = email.split('@');
  if (partes.length !== 2 || email.length > 254) return invalido('formato', 'Digite um e-mail válido.');
  const [local, dominio] = partes;

  if (!local || local.length > 64 || !REGEX_LOCAL.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return invalido('formato', 'Digite um e-mail válido.');
  }
  if (!REGEX_DOMINIO.test(dominio) || dominio.includes('..')) return invalido('formato', 'Digite um e-mail válido.');

  if (DESCARTAVEIS.has(dominio)) {
    return invalido('descartavel', 'E-mails temporários ou de exemplo não são aceitos. Use o seu e-mail pessoal.');
  }

  const correto = ERROS_COMUNS[dominio];
  if (correto) {
    const sugestao = `${local}@${correto}`;
    return invalido('digitacao', `Parece haver um erro de digitação. Você quis dizer ${sugestao}?`, { sugestao });
  }

  if (verificarDns && !CONHECIDOS.has(dominio)) {
    const recebe = await dominioRecebeEmail(dominio);
    if (recebe === false) {
      return invalido('dominio', `Não encontramos o domínio “${dominio}”. Confira se o e-mail está escrito corretamente.`);
    }
  }
  return { ok: true, email };
}

module.exports = { validarEmailReal, definirResolvedor, dominioRecebeEmail };
