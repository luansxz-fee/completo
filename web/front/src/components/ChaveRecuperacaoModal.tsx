import React, { useState } from 'react';
import Modal from './Modal';
import { useAuth } from '../context/AuthContext';
import { useAcessibilidade } from '../context/AcessibilidadeContext';

/** Mostra a chave de recuperação UMA vez e só fecha depois de a pessoa confirmar que guardou. */
export default function ChaveRecuperacaoModal() {
  const { chavePendente, limparChavePendente } = useAuth();
  const { avisar } = useAcessibilidade();
  const [guardei, setGuardei] = useState(false);
  if (!chavePendente) return null;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(chavePendente);
      avisar('Chave copiada. Cole em um lugar seguro.', 'sucesso');
    } catch {
      avisar('Não foi possível copiar. Anote a chave manualmente.', 'erro');
    }
  };

  const baixar = () => {
    const blob = new Blob([`MedSync - chave de recuperação de senha\n\n${chavePendente}\n\nGuarde em local seguro. Quem tiver esta chave e o seu e-mail consegue trocar a sua senha.\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'medsync-chave-de-recuperacao.txt'; a.click();
    URL.revokeObjectURL(url);
  };

  const concluir = () => { setGuardei(false); limparChavePendente(); };

  return (
    <Modal
      titulo="Guarde sua chave de recuperação"
      subtitulo="Ela troca sua senha mesmo se o e-mail não chegar."
      icone={<div className="modal__header-icon" aria-hidden="true">🔑</div>}
      tamanho="sm"
      onClose={() => { if (guardei) concluir(); }}
      rodape={<button type="button" className="btn btn--primary" disabled={!guardei} onClick={concluir}>Continuar</button>}
    >
      <div className="chave-recuperacao" aria-label={`Chave de recuperação: ${chavePendente.replace(/-/g, ' ')}`}>{chavePendente}</div>
      <div className="convite__acoes" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => void copiar()}><span aria-hidden="true">📋</span> Copiar</button>
        <button type="button" className="btn btn--outline btn--sm" onClick={baixar}><span aria-hidden="true">⬇️</span> Baixar arquivo</button>
      </div>
      <p className="form-hint" style={{ marginTop: 12 }}>
        Aparece <strong>só desta vez</strong>. Guarde no gerenciador de senhas, em uma foto ou anote no papel. Em Perfil você pode gerar outra quando quiser (a antiga deixa de valer).
      </p>
      <label className="a11y-linha" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={guardei} onChange={(e) => setGuardei(e.target.checked)} />
        <span>Já guardei a minha chave em um lugar seguro.</span>
      </label>
    </Modal>
  );
}
