const router = require('express').Router();
const { body } = require('express-validator');
const ctrl = require('../controllers/CuidadorController.js');
const autenticar = require('../middleware/auth.js');
const validar = require('../middleware/validate.js');
const limites = require('../middleware/limites.js');

const permissao = body('permissao').optional().isIn(['visualizar', 'gerenciar']).withMessage('Permissão inválida');

// Pública: mostra quem convidou antes de a pessoa entrar/criar conta
router.get('/convite/:codigo', limites.convites, ctrl.previaConvite);

router.use(autenticar);

// Eu como PACIENTE
router.get('/meus', ctrl.meusCuidadores);
router.post(
  '/convites',
  limites.convites,
  [permissao, body('apelido').optional({ nullable: true }).isString().isLength({ max: 60 })],
  validar,
  ctrl.criarConvite
);
router.patch('/:id', [permissao, body('apelido').optional({ nullable: true }).isString().isLength({ max: 60 })], validar, ctrl.atualizar);
router.delete('/:id', ctrl.revogar);

// Eu como CUIDADOR
router.post('/entrar', limites.convites, [body('codigo').isString().isLength({ min: 6, max: 20 }).withMessage('Digite o código do convite')], validar, ctrl.entrar);
router.get('/pacientes', ctrl.meusPacientes);
router.get('/pacientes/:pacienteId/resumo', ctrl.resumoPaciente);

module.exports = router;
