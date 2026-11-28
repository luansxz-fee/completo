const jwt = require('jsonwebtoken');
const UsuarioModel = require('../models/UserModel');
const { env } = require('../config/env');

async function autenticar(req, res, next) {
  try {
    const cabecalho = req.headers.authorization;
    if (!cabecalho || !cabecalho.startsWith('Bearer ')) {
      return res.status(401).json({ sucesso: false, mensagem: 'Token não fornecido' });
    }
    const token = cabecalho.substring(7).trim();
    if (!token) {
      return res.status(401).json({ sucesso: false, mensagem: 'Token não fornecido' });
    }

    const decodificado = jwt.verify(token, env.jwtSecret);
    if (!decodificado?.id) {
      return res.status(401).json({ sucesso: false, mensagem: 'Token inválido' });
    }

    const usuario = await UsuarioModel.buscarPorId(decodificado.id);
    if (!usuario) {
      return res.status(401).json({ sucesso: false, mensagem: 'Usuário não encontrado' });
    }

    // Contas antigas que ainda constavam como "não confirmadas": nada a exigir.
    if (!usuario.email_verificado) {
      await UsuarioModel.marcarEmailVerificado(usuario._id);
      usuario.email_verificado = true;
    }

    req.usuarioId = usuario._id.toString();
    req.usuarioDoc = usuario;
    req.usuario = UsuarioModel.formatar(usuario);
    next();
  } catch (erro) {
    if (erro.name === 'TokenExpiredError') {
      return res.status(401).json({ sucesso: false, mensagem: 'Sessão expirada, faça login novamente' });
    }
    return res.status(401).json({ sucesso: false, mensagem: 'Token inválido' });
  }
}

module.exports = autenticar;
