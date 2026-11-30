const UsuarioModel = require('../models/UserModel');
const VinculoModel = require('../models/VinculoModel');
const MedicamentoModel = require('../models/MedicationModel');
const RegistroDoseModel = require('../models/LogModel');

async function nomesPorId(ids) {
  const unicos = [...new Set(ids.filter(Boolean).map(String))];
  const usuarios = await Promise.all(unicos.map((id) => UsuarioModel.buscarPorId(id)));
  const mapa = {};
  for (const u of usuarios) if (u) mapa[u._id.toString()] = UsuarioModel.formatarPublico(u);
  return mapa;
}

const primeiroNome = (n) => String(n || '').trim().split(/\s+/)[0] || 'Alguém';

const CuidadorController = {
  /** Pessoas que ajudam EU (sou o paciente) + convites ainda não aceitos. */
  async meusCuidadores(req, res, next) {
    try {
      const vinculos = await VinculoModel.listarDoPaciente(req.usuarioId);
      const nomes = await nomesPorId(vinculos.map((v) => v.cuidador_id));
      return res.json({
        sucesso: true,
        dados: vinculos.map((v) => VinculoModel.formatar(v, { cuidador: v.cuidador_id ? nomes[v.cuidador_id.toString()] : undefined })),
      });
    } catch (erro) {
      next(erro);
    }
  },

  /** Gera um convite (código + link). Nada é enviado: o paciente compartilha como preferir. */
  async criarConvite(req, res, next) {
    try {
      const r = await VinculoModel.criarConvite(req.usuarioId, req.body.permissao || 'visualizar', req.body.apelido);
      if (r.limite) {
        return res.status(409).json({ sucesso: false, mensagem: 'Você já tem muitos convites aguardando. Cancele algum antes de criar outro.' });
      }
      return res.status(201).json({
        sucesso: true,
        mensagem: 'Convite criado. Compartilhe o código ou o link com quem vai ajudar você.',
        dados: VinculoModel.formatar(r.vinculo),
      });
    } catch (erro) {
      next(erro);
    }
  },

  /** Pública: quem recebeu o link vê quem o convidou ANTES de entrar na conta. */
  async previaConvite(req, res, next) {
    try {
      const convite = await VinculoModel.buscarConviteValido(req.params.codigo);
      if (!convite) {
        return res.status(404).json({ sucesso: false, mensagem: 'Este convite não existe, já foi usado ou expirou. Peça um novo.' });
      }
      const paciente = await UsuarioModel.buscarPorId(convite.paciente_id);
      return res.json({
        sucesso: true,
        dados: { pacienteNome: primeiroNome(paciente?.nome), permissao: convite.permissao, expiraEm: convite.expira_em },
      });
    } catch (erro) {
      next(erro);
    }
  },

  /** O convidado, já logado na PRÓPRIA conta, entra com o código. */
  async entrar(req, res, next) {
    try {
      const convite = await VinculoModel.buscarConviteValido(req.body.codigo);
      if (!convite) {
        return res.status(404).json({ sucesso: false, mensagem: 'Código inválido, já usado ou expirado. Peça um novo a quem convidou você.' });
      }
      if (convite.paciente_id.toString() === req.usuarioId) {
        return res.status(400).json({ sucesso: false, mensagem: 'Este convite é seu. Compartilhe com a pessoa que vai ajudar você.' });
      }
      const r = await VinculoModel.aceitarConvite(convite, req.usuarioId);
      const paciente = await UsuarioModel.buscarPorId(r.vinculo.paciente_id);
      return res.json({
        sucesso: true,
        mensagem: r.jaAtivo ? 'Você já acompanha esta pessoa.' : `Pronto! Você já pode acompanhar ${primeiroNome(paciente?.nome)}.`,
        dados: VinculoModel.formatar(r.vinculo, { paciente: paciente ? UsuarioModel.formatarPublico(paciente) : undefined }),
      });
    } catch (erro) {
      next(erro);
    }
  },

  async atualizar(req, res, next) {
    try {
      const vinculo = await VinculoModel.buscarPorId(req.params.id);
      if (!vinculo || vinculo.paciente_id.toString() !== req.usuarioId) {
        return res.status(404).json({ sucesso: false, mensagem: 'Vínculo não encontrado' });
      }
      if (req.body.permissao) vinculo.permissao = req.body.permissao;
      if (req.body.apelido !== undefined) vinculo.apelido = req.body.apelido || null;
      await vinculo.save();
      return res.json({ sucesso: true, dados: VinculoModel.formatar(vinculo) });
    } catch (erro) {
      next(erro);
    }
  },

  /** O paciente cancela o convite/remove o cuidador OU o cuidador deixa de ajudar. */
  async revogar(req, res, next) {
    try {
      const vinculo = await VinculoModel.buscarPorId(req.params.id);
      const souPaciente = vinculo && vinculo.paciente_id.toString() === req.usuarioId;
      const souCuidador = vinculo && vinculo.cuidador_id?.toString() === req.usuarioId;
      if (!vinculo || (!souPaciente && !souCuidador)) {
        return res.status(404).json({ sucesso: false, mensagem: 'Vínculo não encontrado' });
      }
      vinculo.status = 'revogado';
      vinculo.codigo = undefined;
      vinculo.expira_em = null;
      await vinculo.save();
      return res.json({ sucesso: true, mensagem: 'Vínculo encerrado.' });
    } catch (erro) {
      next(erro);
    }
  },

  /** Pessoas que EU ajudo (sou o cuidador). */
  async meusPacientes(req, res, next) {
    try {
      const vinculos = await VinculoModel.pacientesDoCuidador(req.usuarioId);
      const nomes = await nomesPorId(vinculos.map((v) => v.paciente_id));
      return res.json({
        sucesso: true,
        dados: vinculos.map((v) => VinculoModel.formatar(v, { paciente: nomes[v.paciente_id.toString()] })),
      });
    } catch (erro) {
      next(erro);
    }
  },

  /** Resumo rápido de um paciente (cartão do painel do cuidador). */
  async resumoPaciente(req, res, next) {
    try {
      const { pacienteId } = req.params;
      const vinculo = await VinculoModel.buscarAtivo(pacienteId, req.usuarioId);
      if (!vinculo) return res.status(403).json({ sucesso: false, mensagem: 'Você não tem acesso a este paciente.' });

      const paciente = await UsuarioModel.buscarPorId(pacienteId);
      if (!paciente) return res.status(404).json({ sucesso: false, mensagem: 'Paciente não encontrado' });

      const fuso = paciente.fuso_horario;
      const [meds, hoje, dias7, dias30] = await Promise.all([
        MedicamentoModel.listarPorUsuario(pacienteId),
        RegistroDoseModel.listarHoje(pacienteId, fuso),
        RegistroDoseModel.taxaAdesao(pacienteId, 7, fuso),
        RegistroDoseModel.taxaAdesao(pacienteId, 30, fuso),
      ]);
      const ativos = meds.filter((m) => m.ativo);

      return res.json({
        sucesso: true,
        dados: {
          paciente: UsuarioModel.formatarPublico(paciente),
          permissao: vinculo.permissao,
          medicamentosAtivos: ativos.length,
          estoqueBaixo: ativos.filter((m) => m.estoqueAtual <= 5).length,
          dosesHoje: {
            tomadas: hoje.filter((l) => l.situacao === 'tomada').length,
            perdidas: hoje.filter((l) => l.situacao === 'perdida').length,
            puladas: hoje.filter((l) => l.situacao === 'pulada').length,
          },
          adesao: { dias7, dias30 },
        },
      });
    } catch (erro) {
      next(erro);
    }
  },
};

module.exports = CuidadorController;
