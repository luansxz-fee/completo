const crypto = require('crypto');
const mongoose = require('mongoose');

/**
 * Vínculo paciente ⇄ cuidador ("ajudante").
 *
 * Convite SEM e-mail: o paciente gera um CÓDIGO (e um link com ele) e compartilha como quiser
 * (WhatsApp, SMS, pessoalmente…). Quem recebe entra com a PRÓPRIA conta e informa o código.
 * O código vale 7 dias, é de uso único e some assim que é aceito.
 *
 * permissao:
 *  - 'visualizar': vê medicamentos, doses e adesão e recebe alertas
 *  - 'gerenciar' : além disso registra doses e edita medicamentos
 */
const vinculoSchema = new mongoose.Schema(
  {
    paciente_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true, index: true },
    cuidador_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', default: null, index: true },
    cuidador_email: { type: String, lowercase: true, trim: true, default: undefined }, // legado (convites antigos por e-mail)
    apelido: { type: String, default: null, trim: true, maxlength: 60 },
    status: { type: String, enum: ['pendente', 'ativo', 'recusado', 'revogado'], default: 'pendente' },
    permissao: { type: String, enum: ['visualizar', 'gerenciar'], default: 'visualizar' },
    codigo: { type: String, default: undefined, index: true },
    expira_em: { type: Date, default: null },
    aceito_em: { type: Date, default: null },
  },
  { timestamps: { createdAt: 'criado_em', updatedAt: 'atualizado_em' } }
);

const Vinculo = mongoose.model('Vinculo', vinculoSchema);

const ehId = (id) => mongoose.Types.ObjectId.isValid(id);
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I
const VALIDADE_DIAS = 7;
const MAX_PENDENTES = 10;

const gerarCodigo = () => Array.from({ length: 8 }, () => ALFABETO[crypto.randomInt(0, ALFABETO.length)]).join('');
/** Aceita "abcd-2345", "ABCD 2345", etc. */
const normalizarCodigo = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const VinculoModel = {
  Vinculo,
  normalizarCodigo,

  formatar(v, { paciente, cuidador } = {}) {
    const pendente = v.status === 'pendente' && v.codigo;
    return {
      id: v._id.toString(),
      pacienteId: v.paciente_id.toString(),
      cuidadorId: v.cuidador_id ? v.cuidador_id.toString() : null,
      apelido: v.apelido || null,
      status: v.status,
      permissao: v.permissao,
      criadoEm: v.criado_em,
      aceitoEm: v.aceito_em,
      codigo: pendente ? v.codigo : undefined,
      expiraEm: pendente ? v.expira_em : undefined,
      paciente: paciente || undefined,
      cuidador: cuidador || undefined,
    };
  },

  /** Remove o índice único antigo (paciente + e-mail), que impediria vários convites sem e-mail. */
  async removerIndiceAntigo() {
    try {
      await Vinculo.collection.dropIndex('paciente_id_1_cuidador_email_1');
    } catch {
      /* já não existe */
    }
  },

  async criarConvite(pacienteId, permissao, apelido) {
    // limpa convites vencidos e limita os pendentes
    await Vinculo.deleteMany({ paciente_id: pacienteId, status: 'pendente', expira_em: { $lt: new Date() } });
    const pendentes = await Vinculo.countDocuments({ paciente_id: pacienteId, status: 'pendente' });
    if (pendentes >= MAX_PENDENTES) return { limite: true };

    let codigo;
    do {
      codigo = gerarCodigo();
    } while (await Vinculo.exists({ codigo }));

    const vinculo = await Vinculo.create({
      paciente_id: pacienteId,
      permissao,
      apelido: apelido || null,
      codigo,
      expira_em: new Date(Date.now() + VALIDADE_DIAS * 86400000),
    });
    return { vinculo };
  },

  async buscarConviteValido(codigoBruto) {
    const codigo = normalizarCodigo(codigoBruto);
    if (codigo.length !== 8) return null;
    return Vinculo.findOne({ codigo, status: 'pendente', expira_em: { $gt: new Date() } });
  },

  /** Consome o convite: o cuidador passa a ter acesso e o código deixa de existir. */
  async aceitarConvite(convite, cuidadorId) {
    const jaAtivo = await Vinculo.findOne({
      paciente_id: convite.paciente_id,
      cuidador_id: cuidadorId,
      status: 'ativo',
    });
    if (jaAtivo) {
      await Vinculo.deleteOne({ _id: convite._id });
      return { jaAtivo: true, vinculo: jaAtivo };
    }
    convite.status = 'ativo';
    convite.cuidador_id = cuidadorId;
    convite.aceito_em = new Date();
    convite.codigo = undefined;
    convite.expira_em = null;
    await convite.save();
    return { vinculo: convite };
  },

  async listarDoPaciente(pacienteId) {
    return Vinculo.find({
      paciente_id: pacienteId,
      $or: [{ status: 'ativo' }, { status: 'pendente', expira_em: { $gt: new Date() } }],
    })
      .sort({ criado_em: -1 })
      .lean();
  },

  async pacientesDoCuidador(cuidadorId) {
    return Vinculo.find({ cuidador_id: cuidadorId, status: 'ativo' }).sort({ aceito_em: -1 }).lean();
  },

  async buscarAtivo(pacienteId, cuidadorId) {
    if (!ehId(pacienteId) || !ehId(cuidadorId)) return null;
    return Vinculo.findOne({ paciente_id: pacienteId, cuidador_id: cuidadorId, status: 'ativo' }).lean();
  },

  async cuidadoresAtivos(pacienteId) {
    return Vinculo.find({ paciente_id: pacienteId, status: 'ativo', cuidador_id: { $ne: null } }).lean();
  },

  async buscarPorId(id) {
    if (!ehId(id)) return null;
    return Vinculo.findById(id);
  },

  async excluirDoUsuario(usuarioId) {
    if (!ehId(usuarioId)) return;
    await Vinculo.deleteMany({ $or: [{ paciente_id: usuarioId }, { cuidador_id: usuarioId }] });
  },
};

module.exports = VinculoModel;
