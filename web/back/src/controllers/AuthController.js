const jwt = require('jsonwebtoken');

const UsuarioModel = require('../models/UserModel');
const CodigoModel = require('../models/CodigoModel');
const MedicamentoModel = require('../models/MedicationModel');
const RegistroDoseModel = require('../models/LogModel');
const VinculoModel = require('../models/VinculoModel');
const InscricaoPushModel = require('../models/InscricaoPushModel');
const email = require('../services/emailService');
const { validarEmailReal } = require('../services/emailRealService');
const chaves = require('../services/chaveRecuperacao');
const { env } = require('../config/env');

const senhaForte = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const MSG_SENHA =
  'A senha deve ter no mínimo 8 caracteres, com maiúscula, minúscula, número e caractere especial.';

function gerarToken(usuario) {
  return jwt.sign({ id: usuario._id.toString(), email: usuario.email }, env.jwtSecret, {
    expiresIn: env.jwtExpira,
  });
}

/** Só devolve o código na resposta em desenvolvimento explícito. Nunca em produção. */
const exporCodigoDev = () =>
  process.env.NODE_ENV === 'development' && process.env.EXPOR_CODIGO_DEV === 'true';

function avatarValido(avatar) {
  if (avatar === null || avatar === '') return true;
  if (typeof avatar !== 'string') return false;
  if (/^https:\/\/[^\s]+$/i.test(avatar) && avatar.length <= 500) return true;
  return /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(avatar) && avatar.length <= 400_000;
}

const AuthController = {
  /**
   * Cadastro SEM código por e-mail. Só confere se o endereço é real (formato, domínio que
   * recebe e-mail, não-descartável, sem erro de digitação) e já devolve a sessão.
   */
  async registrar(req, res, next) {
    try {
      const { nome, email: emailBruto, senha, fusoHorario } = req.body;

      if (typeof senha !== 'string' || !senhaForte.test(senha)) {
        return res.status(400).json({ sucesso: false, mensagem: MSG_SENHA });
      }

      const checagem = await validarEmailReal(emailBruto);
      if (!checagem.ok) {
        return res.status(422).json({
          sucesso: false,
          codigo: 'EMAIL_INVALIDO',
          motivo: checagem.motivo,
          mensagem: checagem.mensagem,
          sugestao: checagem.sugestao,
        });
      }

      let usuario = await UsuarioModel.buscarPorEmail(checagem.email);

      if (usuario && usuario.email_verificado !== false) {
        return res.status(409).json({ sucesso: false, mensagem: 'Este e-mail já está cadastrado. Tente entrar.' });
      }

      if (usuario) {
        // Cadastro antigo que nunca chegou a entrar (exigia código): permite recomeçar.
        await UsuarioModel.redefinirSenhaNaoVerificado(usuario._id, nome, senha);
        usuario = await UsuarioModel.marcarEmailVerificado(usuario._id);
      } else {
        usuario = await UsuarioModel.criar({ nome, email: checagem.email, senha, fusoHorario });
      }

      const chaveRecuperacao = await UsuarioModel.definirChaveRecuperacao(usuario._id);
      usuario = await UsuarioModel.buscarPorId(usuario._id);

      return res.status(201).json({
        sucesso: true,
        mensagem: 'Conta criada com sucesso!',
        token: gerarToken(usuario),
        usuario: UsuarioModel.formatar(usuario),
        chaveRecuperacao, // mostrada uma única vez: o site pede para a pessoa guardar
      });
    } catch (erro) {
      next(erro);
    }
  },

  async login(req, res, next) {
    try {
      const { email: emailBruto, senha, fusoHorario } = req.body;
      let usuario = await UsuarioModel.buscarPorEmail(emailBruto);

      if (!usuario || !(await UsuarioModel.verificarSenha(senha, usuario.senha))) {
        return res.status(401).json({ sucesso: false, mensagem: 'E-mail ou senha incorretos' });
      }

      // Contas criadas quando ainda havia código: quem sabe a senha entra, sem etapa extra.
      if (!usuario.email_verificado) usuario = await UsuarioModel.marcarEmailVerificado(usuario._id);

      if (fusoHorario && fusoHorario !== usuario.fuso_horario) {
        usuario = (await UsuarioModel.atualizar(usuario._id, { fusoHorario })) || usuario;
      }

      return res.json({
        sucesso: true,
        mensagem: 'Login realizado com sucesso',
        token: gerarToken(usuario),
        usuario: UsuarioModel.formatar(usuario),
      });
    } catch (erro) {
      next(erro);
    }
  },

  async meusDados(req, res) {
    return res.json({ sucesso: true, usuario: req.usuario });
  },

  async atualizarMeusDados(req, res, next) {
    try {
      const { nome, avatar, fusoHorario, notificacoes, acessibilidade } = req.body;
      const dados = {};

      if (nome !== undefined) {
        if (typeof nome !== 'string' || nome.trim().length < 2 || nome.trim().length > 100) {
          return res.status(400).json({ sucesso: false, mensagem: 'Nome inválido' });
        }
        dados.nome = nome.trim();
      }
      if (avatar !== undefined) {
        if (!avatarValido(avatar)) {
          return res.status(400).json({ sucesso: false, mensagem: 'Imagem inválida (use PNG, JPG ou WebP até ~300 KB).' });
        }
        dados.avatar = avatar || null;
      }
      if (fusoHorario !== undefined) dados.fusoHorario = fusoHorario;
      if (notificacoes !== undefined) {
        dados.notificacoes = {
          push: notificacoes?.push,
          email_lembretes: notificacoes?.emailLembretes,
          email_cuidador: notificacoes?.emailCuidador,
        };
      }
      if (acessibilidade !== undefined) dados.acessibilidade = acessibilidade;

      if (Object.keys(dados).length === 0) {
        return res.status(400).json({ sucesso: false, mensagem: 'Nenhum dado para atualizar' });
      }

      const atualizado = await UsuarioModel.atualizar(req.usuarioId, dados);
      if (!atualizado) return res.status(404).json({ sucesso: false, mensagem: 'Usuário não encontrado' });

      return res.json({
        sucesso: true,
        mensagem: 'Perfil atualizado com sucesso',
        usuario: UsuarioModel.formatar(atualizado),
      });
    } catch (erro) {
      next(erro);
    }
  },

  async alterarSenha(req, res, next) {
    try {
      const { senhaAtual, novaSenha } = req.body;
      if (!senhaForte.test(novaSenha)) return res.status(400).json({ sucesso: false, mensagem: MSG_SENHA });

      if (!(await UsuarioModel.verificarSenha(senhaAtual, req.usuarioDoc.senha))) {
        return res.status(401).json({ sucesso: false, mensagem: 'A senha atual está incorreta.' });
      }
      await UsuarioModel.alterarSenha(req.usuarioId, novaSenha);
      return res.json({ sucesso: true, mensagem: 'Senha alterada com sucesso' });
    } catch (erro) {
      next(erro);
    }
  },

  /** Direito de exclusão (LGPD): apaga a conta e TODOS os dados associados. */
  async excluirConta(req, res, next) {
    try {
      if (!(await UsuarioModel.verificarSenha(req.body.senha, req.usuarioDoc.senha))) {
        return res.status(401).json({ sucesso: false, mensagem: 'Senha incorreta.' });
      }
      const id = req.usuarioId;
      await Promise.all([
        MedicamentoModel.excluirPorUsuario(id),
        RegistroDoseModel.excluirPorUsuario(id),
        VinculoModel.excluirDoUsuario(id),
        InscricaoPushModel.removerDoUsuario(id),
        CodigoModel.apagarDoUsuario(id),
      ]);
      await UsuarioModel.excluir(id);
      return res.json({ sucesso: true, mensagem: 'Conta e dados excluídos.' });
    } catch (erro) {
      next(erro);
    }
  },

  async esqueciSenha(req, res, next) {
    try {
      const usuario = await UsuarioModel.buscarPorEmail(req.body.email);
      const generica = {
        sucesso: true,
        mensagem: 'Se o e-mail estiver cadastrado, você receberá o código em instantes.',
      };

      if (!usuario) return res.json(generica);

      if (!email.podeEnviar() && process.env.NODE_ENV === 'production') {
        console.error('[AUTH] recuperação de senha pedida, mas o e-mail não está configurado corretamente:', email.diagnostico().avisos.join(' | '));
        return res.status(503).json({
          sucesso: false,
          mensagem: 'A recuperação de senha por e-mail está indisponível no momento. Fale com quem administra o MedSync.',
        });
      }

      const id = usuario._id.toString();
      const espera = await CodigoModel.esperaParaReenvio(id, 'recuperacao_senha', 60);
      if (espera > 0) return res.json({ ...generica, espera });

      const codigo = await CodigoModel.criar(id, 'recuperacao_senha');
      try {
        await email.enviarEmailRecuperacao(usuario.email, usuario.nome, codigo);
      } catch (erroEmail) {
        console.error('[AUTH] falha ao enviar e-mail de recuperação:', erroEmail.message);
        return res.status(503).json({
          sucesso: false,
          mensagem: 'Não foi possível enviar o e-mail agora. Tente novamente em alguns minutos.',
        });
      }

      return res.json({ ...generica, espera: 60, ...(exporCodigoDev() ? { codigoDesenvolvimento: codigo } : {}) });
    } catch (erro) {
      next(erro);
    }
  },

  /** Gera uma nova chave de recuperação (a anterior deixa de valer). Exige a senha. */
  async gerarChaveRecuperacao(req, res, next) {
    try {
      if (!(await UsuarioModel.verificarSenha(req.body.senha, req.usuarioDoc.senha))) {
        return res.status(401).json({ sucesso: false, mensagem: 'Senha incorreta.' });
      }
      const chaveRecuperacao = await UsuarioModel.definirChaveRecuperacao(req.usuarioId);
      return res.json({ sucesso: true, chaveRecuperacao });
    } catch (erro) {
      next(erro);
    }
  },

  /** Redefine a senha com a chave de recuperação, sem e-mail. Devolve uma chave NOVA (a usada deixa de valer). */
  async redefinirComChave(req, res, next) {
    try {
      const { email: emailBruto, chave, novaSenha } = req.body;
      if (typeof novaSenha !== 'string' || !senhaForte.test(novaSenha)) {
        return res.status(400).json({ sucesso: false, mensagem: MSG_SENHA });
      }
      const usuario = await UsuarioModel.buscarPorEmail(emailBruto);
      // mesma resposta (e mesmo trabalho) para e-mail inexistente ou chave errada
      const confere = chaves.confere(chave, usuario?.chave_recuperacao_hash);
      if (!usuario || !confere) {
        return res.status(400).json({ sucesso: false, mensagem: 'E-mail ou chave de recuperação incorretos.' });
      }
      await UsuarioModel.alterarSenha(usuario._id, novaSenha);
      const novaChave = await UsuarioModel.definirChaveRecuperacao(usuario._id);
      return res.json({ sucesso: true, mensagem: 'Senha redefinida com sucesso', novaChave });
    } catch (erro) {
      next(erro);
    }
  },

  async redefinirSenha(req, res, next) {
    try {
      const { token, novaSenha } = req.body;
      if (typeof novaSenha !== 'string' || !senhaForte.test(novaSenha)) {
        return res.status(400).json({ sucesso: false, mensagem: MSG_SENHA });
      }

      const registro = await CodigoModel.buscarRecuperacaoValida(token);
      if (!registro) {
        return res.status(400).json({ sucesso: false, mensagem: 'Código inválido ou expirado' });
      }

      const usuario = await UsuarioModel.buscarPorId(registro.usuario_id);
      if (!usuario) return res.status(404).json({ sucesso: false, mensagem: 'Usuário não encontrado' });

      await UsuarioModel.alterarSenha(usuario._id, novaSenha);
      // Quem recebeu o código no e-mail provou que é o dono: confirma o e-mail também.
      if (!usuario.email_verificado) await UsuarioModel.marcarEmailVerificado(usuario._id);
      await CodigoModel.consumir(registro);

      return res.json({ sucesso: true, mensagem: 'Senha redefinida com sucesso' });
    } catch (erro) {
      next(erro);
    }
  },
};

module.exports = AuthController;
