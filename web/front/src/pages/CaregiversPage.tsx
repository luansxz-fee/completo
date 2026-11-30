import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useAcessibilidade } from '../context/AcessibilidadeContext';
import { usePaciente } from '../context/PacienteContext';
import { Page } from '../components/AppRouter';
import Modal from '../components/Modal';
import { Permissao, ResumoPaciente, Vinculo } from '../types';
import { formatarCodigo, lerConvite, limparConvite, mensagemConvite, montarLink, normalizarCodigo } from '../utils/convite';

interface Props { navigate: (p: Page) => void }

const PERMISSOES: { valor: Permissao; icone: string; titulo: string; texto: string }[] = [
  { valor: 'visualizar', icone: '👀', titulo: 'Só acompanhar', texto: 'Vê os remédios, as doses e a adesão e recebe aviso quando você atrasar.' },
  { valor: 'gerenciar', icone: '🤝', titulo: 'Acompanhar e ajudar', texto: 'Além de acompanhar, pode registrar doses e editar os medicamentos por você.' },
];
const ROTULO: Record<Permissao, string> = { visualizar: 'Só acompanha', gerenciar: 'Acompanha e ajuda' };

const diasRestantes = (iso?: string) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)) : 0);
const inicial = (n?: string) => (n || '?').trim().charAt(0).toUpperCase();

async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    try {
      const t = document.createElement('textarea');
      t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(t);
      return ok;
    } catch { return false; }
  }
}

/* ---------------------------------------------------------------- Convite (código + link) */
function ConviteCartao({ v, meuNome, destaque, onCancelar }: { v: Vinculo; meuNome: string; destaque?: boolean; onCancelar: (v: Vinculo) => void }) {
  const { avisar } = useAcessibilidade();
  const codigo = v.codigo || '';
  const texto = mensagemConvite(codigo, meuNome.split(' ')[0]);
  const podeCompartilhar = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function';

  const aoCopiar = async (conteudo: string, aviso: string) => {
    const ok = await copiar(conteudo);
    avisar(ok ? aviso : 'Não foi possível copiar. Selecione e copie manualmente.', ok ? 'sucesso' : 'erro');
  };
  const compartilhar = async () => {
    try { await (navigator as any).share({ title: 'Convite MedSync', text: texto }); } catch { /* cancelado */ }
  };

  return (
    <article className={`convite ${destaque ? 'convite--destaque' : ''}`} aria-label={`Convite ${v.apelido || ''} código ${codigo.split('').join(' ')}`}>
      <header className="convite__topo">
        <span className="convite__selo">{destaque ? '✨ Convite criado' : '⏳ Aguardando aceitar'}</span>
        <span className="convite__validade">vale por mais {diasRestantes(v.expiraEm)} dia(s) · {ROTULO[v.permissao]}</span>
      </header>
      {v.apelido && <p className="convite__para">Para: <strong>{v.apelido}</strong></p>}

      <div className="convite__codigo" aria-hidden="true">{formatarCodigo(codigo)}</div>
      <p className="convite__dica">Envie o código ou o link. A pessoa entra com a conta dela e aceita. Nada é enviado por e-mail.</p>

      <div className="convite__acoes">
        {podeCompartilhar && <button type="button" className="btn btn--primary btn--sm" onClick={() => void compartilhar()}><span aria-hidden="true">📤</span> Compartilhar</button>}
        <a className="btn btn--success btn--sm" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"><span aria-hidden="true">💬</span> WhatsApp</a>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => void aoCopiar(montarLink(codigo), 'Link copiado!')}><span aria-hidden="true">🔗</span> Copiar link</button>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => void aoCopiar(formatarCodigo(codigo), 'Código copiado!')}><span aria-hidden="true">📋</span> Copiar código</button>
        <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => onCancelar(v)}>Cancelar convite</button>
      </div>
    </article>
  );
}

/* ---------------------------------------------------------------- Página */
export default function CaregiversPage({ navigate }: Props) {
  const { avisar } = useAcessibilidade();
  const { usuario } = useAuth();
  const { focar } = usePaciente();
  const [aba, setAba] = useState<'ajudam' | 'ajudo'>(() => (lerConvite() ? 'ajudo' : 'ajudam'));
  const [meus, setMeus] = useState<Vinculo[]>([]);
  const [pacientes, setPacientes] = useState<Vinculo[]>([]);
  const [resumos, setResumos] = useState<Record<string, ResumoPaciente>>({});
  const [carregando, setCarregando] = useState(true);

  const [permissao, setPermissao] = useState<Permissao>('visualizar');
  const [apelido, setApelido] = useState('');
  const [criando, setCriando] = useState(false);
  const [recemCriado, setRecemCriado] = useState<string | null>(null);

  const [codigoDigitado, setCodigoDigitado] = useState(lerConvite());
  const [previa, setPrevia] = useState<{ pacienteNome: string; permissao: string } | null>(null);
  const [erroCodigo, setErroCodigo] = useState('');
  const [entrando, setEntrando] = useState(false);
  const [remover, setRemover] = useState<{ v: Vinculo; deixar: boolean } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [m, p] = await Promise.all([api.cuidadores.meus(), api.cuidadores.pacientes()]);
      setMeus(m.dados);
      setPacientes(p.dados);
      const r = await Promise.all(p.dados.map((v: Vinculo) => api.cuidadores.resumo(v.pacienteId).then((x) => x.dados).catch(() => null)));
      const mapa: Record<string, ResumoPaciente> = {};
      r.forEach((x) => { if (x) mapa[x.paciente.id] = x; });
      setResumos(mapa);
    } catch (e: any) {
      avisar(e?.message || 'Não foi possível carregar os cuidadores.', 'erro');
    } finally {
      setCarregando(false);
    }
  }, [avisar]);

  useEffect(() => { void carregar(); }, [carregar]);

  // Código que veio de um link (ou digitado): mostra quem convidou antes de aceitar.
  useEffect(() => {
    const c = normalizarCodigo(codigoDigitado);
    setPrevia(null);
    setErroCodigo('');
    if (c.length !== 8) return;
    let vivo = true;
    api.cuidadores.previaConvite(c)
      .then((r) => { if (vivo) setPrevia(r.dados); })
      .catch((e) => { if (vivo) setErroCodigo(e?.message || 'Convite inválido.'); });
    return () => { vivo = false; };
  }, [codigoDigitado]);

  const convites = useMemo(() => meus.filter((v) => v.status === 'pendente'), [meus]);
  const ativos = useMemo(() => meus.filter((v) => v.status === 'ativo'), [meus]);

  const gerarConvite = async () => {
    setCriando(true);
    try {
      const r = await api.cuidadores.criarConvite(permissao, apelido.trim() || undefined);
      setRecemCriado(r.dados.id);
      setApelido('');
      avisar('Convite criado! Agora é só compartilhar.', 'sucesso');
      await carregar();
    } catch (e: any) {
      avisar(e?.message || 'Não foi possível criar o convite.', 'erro');
    } finally { setCriando(false); }
  };

  const aceitar = async () => {
    setEntrando(true);
    setErroCodigo('');
    try {
      const r = await api.cuidadores.entrar(normalizarCodigo(codigoDigitado));
      limparConvite();
      setCodigoDigitado('');
      avisar(r.mensagem || 'Convite aceito!', 'sucesso');
      await carregar();
    } catch (e: any) {
      setErroCodigo(e?.message || 'Não foi possível entrar com este código.');
    } finally { setEntrando(false); }
  };

  const descartarConvite = () => { limparConvite(); setCodigoDigitado(''); };

  const confirmarRemocao = async () => {
    if (!remover) return;
    try {
      await api.cuidadores.revogar(remover.v.id);
      avisar(remover.deixar ? 'Você deixou de acompanhar esta pessoa.' : remover.v.status === 'pendente' ? 'Convite cancelado.' : 'Cuidador removido.', 'sucesso');
      if (remover.v.id === recemCriado) setRecemCriado(null);
      await carregar();
    } catch (e: any) { avisar(e?.message || 'Não foi possível remover.', 'erro'); }
    setRemover(null);
  };

  const mudarPermissao = async (v: Vinculo, nova: Permissao) => {
    try {
      await api.cuidadores.atualizar(v.id, { permissao: nova });
      avisar('Permissão atualizada.', 'sucesso');
      await carregar();
    } catch (e: any) { avisar(e?.message || 'Não foi possível atualizar.', 'erro'); }
  };

  const abrirPainel = (v: Vinculo) => {
    if (!v.paciente) return;
    focar({ id: v.pacienteId, nome: v.paciente.nome, permissao: v.permissao });
    navigate('dashboard');
  };

  const tabela = (
    <div className="cuid-abas" role="tablist" aria-label="Cuidadores">
      <button type="button" role="tab" id="aba-ajudam" aria-selected={aba === 'ajudam'} aria-controls="painel-ajudam" className={`cuid-aba ${aba === 'ajudam' ? 'cuid-aba--ativa' : ''}`} onClick={() => setAba('ajudam')}>
        <span aria-hidden="true">🛟</span> Quem me ajuda <span className="cuid-aba__n">{ativos.length}</span>
      </button>
      <button type="button" role="tab" id="aba-ajudo" aria-selected={aba === 'ajudo'} aria-controls="painel-ajudo" className={`cuid-aba ${aba === 'ajudo' ? 'cuid-aba--ativa' : ''}`} onClick={() => setAba('ajudo')}>
        <span aria-hidden="true">💙</span> Quem eu ajudo <span className="cuid-aba__n">{pacientes.length}</span>
        {lerConvite() && <span className="cuid-aba__ponto" aria-label="Há um convite esperando você" />}
      </button>
    </div>
  );

  return (
    <div className="caregivers-page">
      <div className="cuid-hero">
        <div className="cuid-hero__icone" aria-hidden="true">🤝</div>
        <div>
          <h2 className="cuid-hero__titulo">Cuidadores</h2>
          <p className="cuid-hero__texto">Alguém de confiança acompanha seus remédios e é avisado se uma dose atrasar. Ou você ajuda quem precisa.</p>
        </div>
      </div>

      {tabela}
      {carregando && <p className="text-muted" role="status">Carregando…</p>}

      {aba === 'ajudam' && (
        <div id="painel-ajudam" role="tabpanel" aria-labelledby="aba-ajudam" className="cuid-coluna">
          <section className="card cuid-card" aria-labelledby="h-convidar">
            <h3 id="h-convidar" className="cuid-card__titulo">Convidar uma pessoa</h3>
            <p className="form-hint">Você gera um <strong>código e um link</strong> e envia pelo WhatsApp, SMS ou pessoalmente. Não precisa de e-mail.</p>

            <div className="perm-opcoes" role="radiogroup" aria-label="O que a pessoa poderá fazer">
              {PERMISSOES.map((o) => (
                <label key={o.valor} className={`perm-opcao ${permissao === o.valor ? 'perm-opcao--ativa' : ''}`}>
                  <input type="radio" name="permissao" className="perm-opcao__radio" checked={permissao === o.valor} onChange={() => setPermissao(o.valor)} />
                  <span className="perm-opcao__icone" aria-hidden="true">{o.icone}</span>
                  <span className="perm-opcao__texto"><strong>{o.titulo}</strong><small>{o.texto}</small></span>
                  <span className="perm-opcao__marca" aria-hidden="true">{permissao === o.valor ? '●' : '○'}</span>
                </label>
              ))}
            </div>

            <div className="form-group">
              <label htmlFor="cuid-apelido">Para quem é? (opcional)</label>
              <input id="cuid-apelido" type="text" value={apelido} onChange={(e) => setApelido(e.target.value)} placeholder="Ex.: Minha filha Ana" maxLength={60} />
            </div>
            <button type="button" className={`btn btn--primary btn--block ${criando ? 'btn--loading' : ''}`} onClick={() => void gerarConvite()} disabled={criando}>
              {criando ? 'Gerando…' : 'Gerar convite'}
            </button>
          </section>

          {convites.length > 0 && (
            <section aria-labelledby="h-pendentes" className="cuid-secao">
              <h3 id="h-pendentes" className="cuid-secao__titulo">Convites aguardando ({convites.length})</h3>
              <div className="cuid-pilha">
                {convites.map((v) => (
                  <ConviteCartao key={v.id} v={v} meuNome={usuario?.nome || ''} destaque={v.id === recemCriado} onCancelar={(x) => setRemover({ v: x, deixar: false })} />
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="h-ativos" className="cuid-secao">
            <h3 id="h-ativos" className="cuid-secao__titulo">Meus cuidadores ({ativos.length})</h3>
            {ativos.length === 0 ? (
              <div className="cuid-vazio"><span aria-hidden="true">🫶</span><p>Ninguém acompanha você ainda. Gere um convite acima.</p></div>
            ) : (
              <ul className="cuid-lista">
                {ativos.map((v) => (
                  <li key={v.id} className="cuid-pessoa">
                    <div className="cuid-pessoa__avatar" aria-hidden="true">{inicial(v.apelido || v.cuidador?.nome)}</div>
                    <div className="cuid-pessoa__info">
                      <strong>{v.apelido || v.cuidador?.nome || 'Cuidador'}</strong>
                      {v.apelido && v.cuidador?.nome && <span className="text-muted">{v.cuidador.nome}</span>}
                      <span className="badge badge--success"><span aria-hidden="true">✓</span> Ativo</span>
                    </div>
                    <div className="cuid-pessoa__acoes">
                      <label className="sr-only" htmlFor={`perm-${v.id}`}>Permissão de {v.apelido || v.cuidador?.nome}</label>
                      <select id={`perm-${v.id}`} value={v.permissao} onChange={(e) => void mudarPermissao(v, e.target.value as Permissao)}>
                        <option value="visualizar">{ROTULO.visualizar}</option>
                        <option value="gerenciar">{ROTULO.gerenciar}</option>
                      </select>
                      <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => setRemover({ v, deixar: false })} aria-label={`Remover ${v.apelido || v.cuidador?.nome}`}>Remover</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {aba === 'ajudo' && (
        <div id="painel-ajudo" role="tabpanel" aria-labelledby="aba-ajudo" className="cuid-coluna">
          <section className={`card cuid-card ${previa ? 'cuid-card--destaque' : ''}`} aria-labelledby="h-entrar">
            <h3 id="h-entrar" className="cuid-card__titulo">Recebeu um convite?</h3>
            <p className="form-hint">Digite o código que a pessoa enviou. Se você abriu o link, o código já aparece aqui.</p>
            <div className="entrar-linha">
              <label className="sr-only" htmlFor="codigo-convite">Código do convite</label>
              <input id="codigo-convite" type="text" className="input--codigo" value={codigoDigitado} onChange={(e) => setCodigoDigitado(e.target.value.toUpperCase())} placeholder="ABCD-2345" maxLength={12} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
              <button type="button" className={`btn btn--primary ${entrando ? 'btn--loading' : ''}`} onClick={() => void aceitar()} disabled={entrando || normalizarCodigo(codigoDigitado).length !== 8}>
                {entrando ? 'Entrando…' : 'Aceitar convite'}
              </button>
            </div>
            {previa && (
              <p className="entrar-previa" role="status">
                <span aria-hidden="true">💙</span> <strong>{previa.pacienteNome}</strong> convidou você para {previa.permissao === 'gerenciar' ? 'acompanhar e ajudar' : 'acompanhar'} os medicamentos.
              </p>
            )}
            {erroCodigo && <p className="form-error" role="alert">{erroCodigo}{lerConvite() && <> <button type="button" className="link-btn" onClick={descartarConvite}>Limpar</button></>}</p>}
          </section>

          <section aria-labelledby="h-pacientes" className="cuid-secao">
            <h3 id="h-pacientes" className="cuid-secao__titulo">Pessoas que eu ajudo ({pacientes.length})</h3>
            {pacientes.length === 0 ? (
              <div className="cuid-vazio"><span aria-hidden="true">🌱</span><p>Você ainda não acompanha ninguém. Quando alguém enviar um convite, use o código acima.</p></div>
            ) : (
              <ul className="cuid-grid">
                {pacientes.map((v) => {
                  const r = resumos[v.pacienteId];
                  const a7 = r?.adesao.dias7;
                  return (
                    <li key={v.id} className="cuid-paciente">
                      <div className="cuid-paciente__topo">
                        <div className="cuid-pessoa__avatar" aria-hidden="true">{inicial(v.paciente?.nome)}</div>
                        <div className="cuid-pessoa__info">
                          <strong>{v.paciente?.nome}</strong>
                          <span className="badge badge--neutral">{ROTULO[v.permissao]}</span>
                        </div>
                        <div className="cuid-anel" role="img" aria-label={`Adesão de 7 dias: ${a7 == null ? 'sem dados' : a7 + '%'}`}>
                          <strong>{a7 == null ? '—' : `${a7}%`}</strong><small>7 dias</small>
                        </div>
                      </div>
                      {r ? (
                        <dl className="cuid-resumo">
                          <div><dt>Hoje</dt><dd>✓ {r.dosesHoje.tomadas} · ✕ {r.dosesHoje.perdidas} · — {r.dosesHoje.puladas}</dd></div>
                          <div><dt>Medicamentos</dt><dd>{r.medicamentosAtivos} ativos{r.estoqueBaixo > 0 ? ` · ⚠ ${r.estoqueBaixo} com estoque baixo` : ''}</dd></div>
                        </dl>
                      ) : <p className="text-muted">Carregando resumo…</p>}
                      <div className="cuid-pessoa__acoes">
                        <button type="button" className="btn btn--primary btn--sm" onClick={() => abrirPainel(v)}>Abrir painel</button>
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setRemover({ v, deixar: true })}>Deixar de ajudar</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {remover && (
        <Modal
          titulo={remover.deixar ? 'Deixar de ajudar?' : remover.v.status === 'pendente' ? 'Cancelar convite?' : 'Remover cuidador?'}
          tamanho="sm"
          onClose={() => setRemover(null)}
          rodape={<><button type="button" className="btn btn--ghost" onClick={() => setRemover(null)}>Voltar</button><button type="button" className="btn btn--danger" onClick={() => void confirmarRemocao()}>{remover.deixar ? 'Deixar de ajudar' : remover.v.status === 'pendente' ? 'Cancelar convite' : 'Remover'}</button></>}
        >
          <p>
            {remover.deixar
              ? `Você deixará de ver os medicamentos de ${remover.v.paciente?.nome} e de receber os alertas dessa pessoa.`
              : remover.v.status === 'pendente'
              ? 'O código e o link deste convite deixarão de funcionar.'
              : `${remover.v.apelido || remover.v.cuidador?.nome || 'Esta pessoa'} perderá o acesso aos seus medicamentos e não receberá mais alertas.`}
          </p>
        </Modal>
      )}
    </div>
  );
}
