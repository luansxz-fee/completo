import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { limparConvite, lerConvite } from '../utils/convite';

/**
 * Aparece em Entrar/Criar conta quando a pessoa chegou por um link de convite de cuidador:
 * mostra QUEM convidou antes de ela se cadastrar ou entrar.
 */
export default function BannerConvite({ modo }: { modo: 'login' | 'cadastro' }) {
  const [codigo, setCodigo] = useState(lerConvite());
  const [dados, setDados] = useState<{ pacienteNome: string; permissao: string } | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!codigo) return;
    let vivo = true;
    api.cuidadores.previaConvite(codigo).then((r) => vivo && setDados(r.dados)).catch((e) => vivo && setErro(e?.message || 'Convite inválido.'));
    return () => { vivo = false; };
  }, [codigo]);

  if (!codigo) return null;
  if (erro) {
    return (
      <div className="banner-convite banner-convite--erro" role="alert">
        <span aria-hidden="true">⚠️</span>
        <div>{erro} <button type="button" className="link-btn" onClick={() => { limparConvite(); setCodigo(''); }}>Dispensar</button></div>
      </div>
    );
  }
  if (!dados) return null;
  return (
    <div className="banner-convite" role="status">
      <span aria-hidden="true">💙</span>
      <div>
        <strong>{dados.pacienteNome}</strong> convidou você para {dados.permissao === 'gerenciar' ? 'acompanhar e ajudar com' : 'acompanhar'} os medicamentos.
        <br />
        {modo === 'login' ? 'Entre na sua conta' : 'Crie a sua conta'} e o convite será aceito na tela de Cuidadores.
      </div>
    </div>
  );
}
