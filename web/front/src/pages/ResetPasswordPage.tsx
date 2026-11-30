import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAcessibilidade } from '../context/AcessibilidadeContext';
import { Page } from '../components/AppRouter';
import AuthShell from '../components/AuthShell';
import ForcaSenha, { senhaForte } from '../components/ForcaSenha';

interface Props { navigate: (p: Page) => void; token: string }

/** Duas formas de recuperar a senha: código recebido por e-mail OU chave de recuperação (sem e-mail). */
export default function ResetPasswordPage({ navigate, token }: Props) {
  const { redefinirSenha, redefinirComChave } = useAuth();
  const { avisar } = useAcessibilidade();
  const [modo, setModo] = useState<'codigo' | 'chave'>(token === 'chave' ? 'chave' : 'codigo');
  const [email, setEmail] = useState('');
  const [codigo, setCodigo] = useState(token && token !== 'chave' ? token : '');
  const [chave, setChave] = useState('');
  const [senha, setSenha] = useState('');
  const [conf, setConf] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    if (modo === 'codigo' && codigo.trim().length < 8) return setErro('Digite o código de 8 caracteres do e-mail.');
    if (modo === 'chave') {
      if (!/^\S+@\S+\.\S+$/.test(email)) return setErro('Informe o e-mail da sua conta.');
      if (chave.replace(/[^A-Za-z0-9]/g, '').length < 16) return setErro('A chave de recuperação tem 16 letras e números (ex.: ABCD-EFGH-JKLM-NPQR).');
    }
    if (!senhaForte(senha)) return setErro('A senha ainda não atende a todos os requisitos.');
    if (senha !== conf) return setErro('As senhas não conferem.');

    setCarregando(true);
    const r = modo === 'codigo' ? await redefinirSenha(codigo, senha) : await redefinirComChave(email, chave, senha);
    setCarregando(false);
    if (!r.ok) return setErro(r.mensagem || (modo === 'codigo' ? 'Código inválido ou expirado.' : 'E-mail ou chave incorretos.'));
    avisar('Senha redefinida! Entre com a nova senha.', 'sucesso');
    navigate('login');
  };

  return (
    <AuthShell titulo="Criar nova senha" subtitulo={modo === 'codigo' ? 'Use o código que enviamos por e-mail' : 'Use a chave que você guardou no cadastro'} voltarPara="login" navigate={navigate}>
      <div className="seg-modo" role="group" aria-label="Como recuperar">
        <button type="button" aria-pressed={modo === 'codigo'} onClick={() => { setModo('codigo'); setErro(''); }}>✉️ Código do e-mail</button>
        <button type="button" aria-pressed={modo === 'chave'} onClick={() => { setModo('chave'); setErro(''); }}>🔑 Chave de recuperação</button>
      </div>

      <form className="auth-form" onSubmit={enviar} noValidate>
        {modo === 'codigo' ? (
          <div className="form-group">
            <label htmlFor="res-codigo">Código do e-mail</label>
            <input id="res-codigo" type="text" value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} maxLength={8} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} className="input--codigo" placeholder="ABCD2345" />
            <p className="form-hint">Não chegou? Veja o spam, ou use a aba “Chave de recuperação”.</p>
          </div>
        ) : (
          <>
            <div className="form-group">
              <label htmlFor="res-email">E-mail da conta</label>
              <input id="res-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" placeholder="seu@email.com" />
            </div>
            <div className="form-group">
              <label htmlFor="res-chave">Chave de recuperação</label>
              <input id="res-chave" type="text" value={chave} onChange={(e) => setChave(e.target.value.toUpperCase())} maxLength={24} autoCapitalize="characters" spellCheck={false} autoComplete="off" className="input--codigo" placeholder="ABCD-EFGH-JKLM-NPQR" />
              <p className="form-hint">Foi mostrada quando você criou a conta. Sem ela, use o código do e-mail.</p>
            </div>
          </>
        )}

        <div className="form-group">
          <label htmlFor="res-senha">Nova senha</label>
          <div className="input-wrap">
            <input id="res-senha" type={mostrar ? 'text' : 'password'} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" aria-describedby="res-regras" />
            <button type="button" className="input-eye" onClick={() => setMostrar(!mostrar)} aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={mostrar}>
              <span aria-hidden="true">{mostrar ? '🙈' : '👁️'}</span>
            </button>
          </div>
          <ForcaSenha senha={senha} id="res-regras" />
        </div>
        <div className="form-group">
          <label htmlFor="res-conf">Confirmar nova senha</label>
          <input id="res-conf" type={mostrar ? 'text' : 'password'} value={conf} onChange={(e) => setConf(e.target.value)} autoComplete="new-password" />
        </div>
        {erro && <div className="form-error" role="alert">{erro}</div>}
        <button type="submit" className={`btn btn--primary btn--block ${carregando ? 'btn--loading' : ''}`} disabled={carregando}>
          {carregando ? 'Salvando…' : 'Redefinir senha'}
        </button>
      </form>
    </AuthShell>
  );
}
