/**
 * Convite de cuidador por código/link (sem e-mail).
 * O link tem a forma  https://SEU-SITE/#convite=ABCD2345  e o código fica guardado
 * até a pessoa entrar (ou criar conta) e confirmar.
 */
const CHAVE = 'medsync_convite';

export const normalizarCodigo = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** "ABCD2345" → "ABCD-2345" */
export const formatarCodigo = (c: string) => {
  const n = normalizarCodigo(c);
  return n.length === 8 ? `${n.slice(0, 4)}-${n.slice(4)}` : n;
};

export const montarLink = (codigo: string) => `${window.location.origin}/#convite=${normalizarCodigo(codigo)}`;

export const mensagemConvite = (codigo: string, nomePaciente?: string) =>
  `${nomePaciente ? `${nomePaciente} convidou você` : 'Convite'} para ajudar a acompanhar os medicamentos no MedSync.\n` +
  `Abra o link, entre (ou crie sua conta) e aceite:\n${montarLink(codigo)}\n\nOu use o código ${formatarCodigo(codigo)} em Cuidadores → Quem eu ajudo.`;

export const lerConvite = (): string => localStorage.getItem(CHAVE) || '';
export const guardarConvite = (codigo: string) => localStorage.setItem(CHAVE, normalizarCodigo(codigo));
export const limparConvite = () => localStorage.removeItem(CHAVE);

/** Chamar uma vez ao abrir o site: se a URL traz #convite=CODIGO, guarda e limpa o endereço. */
export function capturarConviteDaUrl(): boolean {
  const m = window.location.hash.match(/^#convite=([A-Za-z0-9-]{6,20})/);
  if (!m) return false;
  guardarConvite(m[1]);
  window.history.replaceState(null, '', '#login');
  return true;
}
