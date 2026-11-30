/**
 * Testes de integração: sobem a API real contra um MongoDB (FerretDB/Mongo local)
 * e percorrem os fluxos principais. Execute com:  npm test
 * Requer MONGODB_URI_TEST (padrão: mongodb://127.0.0.1:27017/medsync_test).
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres';
process.env.EMAIL_PROVIDER = 'console';
process.env.VALIDAR_EMAIL_DNS = 'false'; // nos testes o DNS é simulado (veja os testes de e-mail real)
process.env.BCRYPT_ROUNDS = '4';
process.env.CRON_SECRET = 'cron-teste';
process.env.FRONTEND_URL = 'http://localhost:5173';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const { criarApp } = require('../src/app');
const email = require('../src/services/emailService');
const push = require('../src/services/pushService');
const emailReal = require('../src/services/emailRealService');
const lembretes = require('../src/services/lembreteService');
const { dataLocal, somarDias } = require('../src/utils/tempo');

const URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/medsync_test';
let servidor, base;

async function req(metodo, caminho, corpo, { token, paciente } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(paciente ? { 'X-Paciente-Id': paciente } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

const ultimoCodigo = (para) => {
  const m = [...email.ultimosEmails].reverse().find((e) => e.para === para);
  return m?.texto.match(/: ([A-Z2-9]{8})\b/)?.[1];
};

async function criarUsuario(nome, endereco) {
  const senha = 'Senha@123';
  const r = await req('POST', '/api/auth/registrar', { nome, email: endereco, senha });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.ok(r.json.token, 'o cadastro já devolve a sessão (sem código)');
  return { token: r.json.token, id: r.json.usuario.id, email: endereco, senha };
}

test.before(async () => {
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  // FerretDB (emulador usado nos testes) não suporta índices TTL; o MongoDB real suporta.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => {})));
  const RegistroDoseModel = require('../src/models/LogModel');
  await RegistroDoseModel.sincronizarIndices();
  await push.iniciar(); // gera as chaves VAPID sozinho
  servidor = criarApp().listen(0);
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(async () => {
  lembretes.pararAgendador();
  servidor.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('recuperação de senha: código não vaza e funciona uma única vez', async () => {
  const u = await criarUsuario('Carlos Lima', 'carlos@teste.com');
  let r = await req('POST', '/api/auth/esqueci-senha', { email: u.email });
  assert.equal(r.status, 200);
  assert.equal(r.json.codigoDesenvolvimento, undefined);
  assert.equal(r.json.tokenDesenvolvimento, undefined);

  const cod = ultimoCodigo(u.email);
  r = await req('POST', '/api/auth/redefinir-senha', { token: cod, novaSenha: 'fraca' });
  assert.equal(r.status, 422);
  r = await req('POST', '/api/auth/redefinir-senha', { token: cod, novaSenha: 'Nova@12345' });
  assert.equal(r.status, 200);
  r = await req('POST', '/api/auth/redefinir-senha', { token: cod, novaSenha: 'Outra@12345' });
  assert.equal(r.status, 400, 'código já usado');
  r = await req('POST', '/api/auth/login', { email: u.email, senha: 'Nova@12345' });
  assert.equal(r.status, 200);

  // e-mail inexistente: resposta idêntica (sem enumeração)
  r = await req('POST', '/api/auth/esqueci-senha', { email: 'ninguem@teste.com' });
  assert.equal(r.status, 200);
});

test('GET /auth/eu repetido não é bloqueado pelo rate limit de login', async () => {
  const u = await criarUsuario('Dora Reis', 'dora@teste.com');
  for (let i = 0; i < 30; i++) {
    const r = await req('GET', '/api/auth/eu', null, { token: u.token });
    assert.equal(r.status, 200);
  }
});

test('medicamento + dose: status em qualquer grafia, estoque atômico, adesão', async () => {
  const u = await criarUsuario('Eva Dias', 'eva@teste.com');
  const hoje = dataLocal('America/Sao_Paulo');
  let r = await req('POST', '/api/medicamentos', {
    nome: 'Losartana', dosagem: '50', unidade: 'mg', frequencia: 'Diário',
    horarios: ['08:00', '20:00'], dataInicio: hoje, estoqueAtual: 10, estoqueMaximo: 30,
  }, { token: u.token });
  assert.equal(r.status, 201);
  const med = r.json.dados;

  // termino antes do início → 422
  r = await req('POST', '/api/medicamentos', {
    nome: 'X', dosagem: '1', unidade: 'mg', frequencia: 'Diário', horarios: ['08:00'],
    dataInicio: hoje, dataTermino: somarDias(hoje, -1),
  }, { token: u.token });
  assert.equal(r.status, 422);

  // o front antigo enviava TOMADO: precisa funcionar
  r = await req('POST', '/api/registros', { medicamentoId: med.id, horarioAgendado: '08:00', situacao: 'TOMADO' }, { token: u.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.dados.situacao, 'tomada');
  assert.equal(r.json.medicamento.estoqueAtual, 9);

  // repetir não desconta duas vezes
  r = await req('POST', '/api/registros', { medicamentoId: med.id, horarioAgendado: '08:00', situacao: 'tomada' }, { token: u.token });
  assert.equal(r.json.medicamento.estoqueAtual, 9);

  // desfazer devolve o comprimido
  r = await req('POST', '/api/registros', { medicamentoId: med.id, horarioAgendado: '08:00', situacao: 'pulada' }, { token: u.token });
  assert.equal(r.json.medicamento.estoqueAtual, 10);

  // horário que não existe no esquema
  r = await req('POST', '/api/registros', { medicamentoId: med.id, horarioAgendado: '09:30', situacao: 'tomada' }, { token: u.token });
  assert.equal(r.status, 422);

  r = await req('POST', '/api/registros', { medicamentoId: med.id, horarioAgendado: '20:00', situacao: 'tomada' }, { token: u.token });
  r = await req('GET', '/api/registros/adesao', null, { token: u.token });
  assert.equal(r.json.dados.dias7, 50); // 1 tomada, 1 pulada

  r = await req('GET', '/api/registros/hoje', null, { token: u.token });
  assert.equal(r.json.dados.length, 2);

  const outro = await criarUsuario('Fabio Nunes', 'fabio@teste.com');
  r = await req('GET', `/api/medicamentos/${med.id}`, null, { token: outro.token });
  assert.equal(r.status, 404, 'isolamento entre usuários');
  r = await req('GET', `/api/usuarios/${u.id}`, null, { token: outro.token });
  assert.equal(r.status, 403, 'não pode ler dados de outro usuário');
});

test('cuidador: convite, aceite, leitura, escrita conforme permissão e revogação', async () => {
  const paciente = await criarUsuario('Gil Paciente', 'gil@teste.com');
  const cuidador = await criarUsuario('Helena Cuida', 'helena@teste.com');
  const intruso = await criarUsuario('Ivo Intruso', 'ivo@teste.com');
  const hoje = dataLocal('America/Sao_Paulo');

  let r = await req('POST', '/api/medicamentos', {
    nome: 'Metformina', dosagem: '850', unidade: 'mg', frequencia: 'Diário', horarios: ['07:00'], dataInicio: hoje,
  }, { token: paciente.token });
  const med = r.json.dados;

  const antesEmails = email.ultimosEmails.length;
  r = await req('POST', '/api/cuidadores/convites', { permissao: 'visualizar', apelido: 'Minha filha' }, { token: paciente.token });
  assert.equal(r.status, 201);
  const vinculoId = r.json.dados.id;
  const codigo = r.json.dados.codigo;
  assert.match(codigo, /^[A-Z2-9]{8}$/);
  assert.equal(email.ultimosEmails.length, antesEmails, 'convite NÃO envia e-mail');

  // pública: quem recebeu o link vê quem convidou (sem estar logado)
  r = await req('GET', `/api/cuidadores/convite/${codigo.slice(0, 4)}-${codigo.slice(4)}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.dados.pacienteNome, 'Gil');
  r = await req('GET', '/api/cuidadores/convite/ZZZZZZZZ');
  assert.equal(r.status, 404);

  // o próprio paciente não pode usar o convite; código errado não funciona; sem aceitar não há acesso
  r = await req('POST', '/api/cuidadores/entrar', { codigo }, { token: paciente.token });
  assert.equal(r.status, 400);
  r = await req('POST', '/api/cuidadores/entrar', { codigo: 'AAAAAAAA' }, { token: cuidador.token });
  assert.equal(r.status, 404);
  r = await req('GET', '/api/medicamentos', null, { token: cuidador.token, paciente: paciente.id });
  assert.equal(r.status, 403);

  // o convidado entra com a PRÓPRIA conta (aceita com ou sem hífen/minúsculas)
  r = await req('POST', '/api/cuidadores/entrar', { codigo: `${codigo.slice(0, 4)}-${codigo.slice(4)}`.toLowerCase() }, { token: cuidador.token });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.dados.status, 'ativo');
  // uso único: o mesmo código não serve para outra pessoa
  r = await req('POST', '/api/cuidadores/entrar', { codigo }, { token: intruso.token });
  assert.equal(r.status, 404);
  r = await req('GET', '/api/cuidadores/pacientes', null, { token: cuidador.token });
  assert.equal(r.json.dados.length, 1);

  // visualizar: lê, mas não escreve
  r = await req('GET', '/api/medicamentos', null, { token: cuidador.token, paciente: paciente.id });
  assert.equal(r.status, 200);
  assert.equal(r.json.dados.length, 1);
  r = await req('POST', '/api/registros', { medicamentoId: med.id, horarioAgendado: '07:00', situacao: 'tomada' }, { token: cuidador.token, paciente: paciente.id });
  assert.equal(r.status, 403);

  // intruso continua sem acesso
  r = await req('GET', '/api/medicamentos', null, { token: intruso.token, paciente: paciente.id });
  assert.equal(r.status, 403);

  // promove para gerenciar
  r = await req('PATCH', `/api/cuidadores/${vinculoId}`, { permissao: 'gerenciar' }, { token: paciente.token });
  assert.equal(r.status, 200);
  r = await req('POST', '/api/registros', { medicamentoId: med.id, horarioAgendado: '07:00', situacao: 'tomada' }, { token: cuidador.token, paciente: paciente.id });
  assert.equal(r.status, 200);
  assert.equal(r.json.dados.registradoPor, cuidador.id);

  r = await req('GET', `/api/cuidadores/pacientes/${paciente.id}/resumo`, null, { token: cuidador.token });
  assert.equal(r.json.dados.dosesHoje.tomadas, 1);

  // revoga
  r = await req('DELETE', `/api/cuidadores/${vinculoId}`, null, { token: paciente.token });
  assert.equal(r.status, 200);
  r = await req('GET', '/api/medicamentos', null, { token: cuidador.token, paciente: paciente.id });
  assert.equal(r.status, 403);
});

test('lembretes: avisa na hora, não repete, alerta cuidador e marca perdida', async () => {
  const entregas = [];
  push.definirEnviador(async (alvo, payload) => entregas.push({ alvo, payload }));

  const paciente = await criarUsuario('Jana Paciente', 'jana@teste.com');
  const cuidador = await criarUsuario('Kleber Cuida', 'kleber@teste.com');
  const ativo = async (u) => {
    const Insc = require('../src/models/InscricaoPushModel');
    await Insc.salvar(u.id, { endpoint: `https://push.exemplo/${u.id}`, keys: { p256dh: 'a', auth: 'b' } }, 'teste');
  };
  await ativo(paciente);
  await ativo(cuidador);

  const hoje = dataLocal('America/Sao_Paulo');
  let r = await req('POST', '/api/cuidadores/convites', { permissao: 'visualizar' }, { token: paciente.token });
  await req('POST', '/api/cuidadores/entrar', { codigo: r.json.dados.codigo }, { token: cuidador.token });

  r = await req('POST', '/api/medicamentos', {
    nome: 'Sinvastatina', dosagem: '20', unidade: 'mg', frequencia: 'Diário', horarios: ['10:00'], dataInicio: somarDias(hoje, -3),
  }, { token: paciente.token });
  const med = r.json.dados;

  // medicamento cadastrado "agora": dose de 10:00 só conta se 10:00 for DEPOIS do cadastro.
  // Simulamos o relógio num dia futuro para ter um horário claramente posterior ao cadastro.
  const dia = somarDias(hoje, 1);
  const instante = (hhmm) => new Date(`${dia}T${hhmm}:00-03:00`); // America/Sao_Paulo = UTC-3

  await lembretes.processar({ agora: instante('09:59') });
  assert.equal(entregas.filter((e) => e.alvo.endpoint.endsWith(paciente.id)).length, 0, 'antes da hora: nada');

  const a = await lembretes.processar({ agora: instante('10:01') });
  assert.ok(a.lembretes >= 1);
  const paraPaciente = entregas.filter((e) => e.alvo.endpoint.endsWith(paciente.id));
  assert.equal(paraPaciente.length, 1);
  assert.match(paraPaciente[0].payload.corpo, /Sinvastatina/);

  await lembretes.processar({ agora: instante('10:02') });
  assert.equal(entregas.filter((e) => e.alvo.endpoint.endsWith(paciente.id)).length, 1);

  await lembretes.processar({ agora: instante('10:16') });
  assert.equal(entregas.filter((e) => e.alvo.endpoint.endsWith(paciente.id)).length, 2, 'repetição após 15 min');

  await lembretes.processar({ agora: instante('10:31') });
  assert.equal(entregas.filter((e) => e.alvo.endpoint.endsWith(cuidador.id)).length, 1);
  await lembretes.processar({ agora: instante('10:32') });
  assert.equal(entregas.filter((e) => e.alvo.endpoint.endsWith(cuidador.id)).length, 1, 'cuidador é avisado uma vez só');

  // Se o usuário registra a dose, nada mais é enviado nem marcado como perdido
  const Log = require('../src/models/LogModel');
  await Log.salvar(paciente.id, med.id, '10:00', 'tomada', null, { dataDose: dia });
  await lembretes.processar({ agora: instante('12:05') });
  const logsJana = await Log.RegistroDose.find({ usuario_id: paciente.id, data_dose: dia }).lean();
  assert.equal(logsJana.length, 1);
  assert.equal(logsJana[0].situacao, 'tomada', 'dose registrada pelo usuário não é sobrescrita como perdida');

  push.definirEnviador(null);
});

test('dose esquecida vira "perdida" no servidor após a tolerância', async () => {
  const u = await criarUsuario('Lia Esquece', 'lia@teste.com');
  const hoje = dataLocal('America/Sao_Paulo');
  const r = await req('POST', '/api/medicamentos', {
    nome: 'Vitamina D', dosagem: '1', unidade: 'comprimido(s)', frequencia: 'Diário', horarios: ['06:00'], dataInicio: hoje, lembreteAtivo: false,
  }, { token: u.token });
  assert.equal(r.status, 201);
  const dia = somarDias(hoje, 1);
  const res = await lembretes.processar({ agora: new Date(`${dia}T08:30:00-03:00`) });
  assert.ok(res.perdidas >= 1);
  const Log = require('../src/models/LogModel');
  const docs = await Log.RegistroDose.find({ usuario_id: u.id, data_dose: dia }).lean();
  assert.equal(docs.length, 1);
  assert.equal(docs[0].situacao, 'perdida');
  assert.equal(docs[0].automatico, true);
  assert.equal(docs[0].data_dose, dia);
});

test('fuso horário: às 22h de Brasília o "hoje" ainda é hoje', () => {
  const t = new Date('2026-11-26T01:30:00Z'); // 22:30 do dia 25 em Brasília
  assert.equal(dataLocal('America/Sao_Paulo', t), '2026-11-25');
  assert.equal(t.toISOString().split('T')[0], '2026-11-26'); // o bug antigo
});

test('endpoint de cron exige segredo', async () => {
  let r = await req('POST', '/api/interno/lembretes');
  assert.equal(r.status, 401);
  r = await req('GET', '/api/interno/lembretes?segredo=cron-teste');
  assert.equal(r.status, 200);
});

test('exclusão de conta apaga tudo', async () => {
  const u = await criarUsuario('Mara Sai', 'mara@teste.com');
  let r = await req('DELETE', '/api/auth/eu', { senha: 'errada' }, { token: u.token });
  assert.equal(r.status, 401);
  r = await req('DELETE', '/api/auth/eu', { senha: u.senha }, { token: u.token });
  assert.equal(r.status, 200);
  r = await req('POST', '/api/auth/login', { email: u.email, senha: u.senha });
  assert.equal(r.status, 401);
});

test('push: chaves VAPID são geradas sozinhas, guardadas no banco e estáveis', async () => {
  const antes = push.chavePublica();
  assert.ok(antes && antes.length > 40, 'deve existir chave pública sem nenhuma configuração manual');
  const origem = await push.iniciar();
  assert.equal(origem, 'banco');
  assert.equal(push.chavePublica(), antes, 'reiniciar o servidor não pode trocar a chave');
  const r = await req('GET', '/api/notificacoes/chave-publica');
  assert.equal(r.json.habilitado, true);
  assert.equal(r.json.chave, antes);
});

test('diagnóstico do servidor exige o segredo e testa o envio para qualquer endereço', async () => {
  let r = await req('GET', '/api/interno/diagnostico');
  assert.equal(r.status, 401);
  r = await req('GET', '/api/interno/diagnostico?segredo=cron-teste&enviarPara=alguem@exemplo.com');
  assert.equal(r.status, 200);
  assert.equal(r.json.testeEmail.ok, true);
  assert.equal(r.json.push.ativo, true);
  assert.ok(Array.isArray(r.json.email.avisos));
  assert.equal(r.json.email.verificacaoEmail, undefined);
});

test('cadastro entra direto: sem código e sem enviar nenhum e-mail', async () => {
  const antes = email.ultimosEmails.length;
  const e = 'direto@teste.com';
  let r = await req('POST', '/api/auth/registrar', { nome: 'Pessoa Direta', email: e, senha: 'Senha@123' });
  assert.equal(r.status, 201);
  assert.ok(r.json.token);
  assert.equal(r.json.requerVerificacao, undefined);
  assert.equal(email.ultimosEmails.length, antes, 'cadastrar não pode disparar e-mail');
  r = await req('GET', '/api/auth/eu', null, { token: r.json.token });
  assert.equal(r.status, 200);
  r = await req('POST', '/api/auth/login', { email: e, senha: 'Senha@123' });
  assert.equal(r.status, 200);
  // repetir o mesmo e-mail
  r = await req('POST', '/api/auth/registrar', { nome: 'Outra Pessoa', email: e.toUpperCase(), senha: 'Senha@123' });
  assert.equal(r.status, 409);
});

test('e-mail falso é recusado no cadastro (formato, descartável, digitação, domínio inexistente)', async () => {
  process.env.VALIDAR_EMAIL_DNS = 'true';
  emailReal.definirResolvedor({
    mx: async (d) => { if (d === 'real.com.br' || d === 'gmail.com') return [{ exchange: 'mx.real.com.br', priority: 10 }]; const e = new Error('nx'); e.code = 'ENOTFOUND'; throw e; },
    a: async (d) => { if (d === 'so-a.com') return ['1.2.3.4']; const e = new Error('nx'); e.code = 'ENOTFOUND'; throw e; },
    aaaa: async () => { const e = new Error('nx'); e.code = 'ENODATA'; throw e; },
  });
  try {
    const tenta = (e) => req('POST', '/api/auth/registrar', { nome: 'Teste Falso', email: e, senha: 'Senha@123' });

    let r = await tenta('semarroba');
    assert.equal(r.status, 422);
    r = await tenta('a..b@real.com.br');
    assert.equal(r.status, 422);
    r = await tenta('fulano@mailinator.com');
    assert.equal(r.status, 422);
    assert.equal(r.json.motivo, 'descartavel');
    r = await tenta('maria@gmial.com');
    assert.equal(r.status, 422);
    assert.equal(r.json.sugestao, 'maria@gmail.com', 'sugere o endereço corrigido');
    r = await tenta('pessoa@dominio-que-nao-existe-xyz.com');
    assert.equal(r.status, 422);
    assert.equal(r.json.motivo, 'dominio');

    r = await tenta('pessoa@real.com.br');          // tem MX
    assert.equal(r.status, 201);
    r = await tenta('outra@so-a.com');               // sem MX, mas o domínio responde (A)
    assert.equal(r.status, 201);

    // DNS fora do ar NÃO pode impedir ninguém de se cadastrar
    emailReal.definirResolvedor({
      mx: async () => { const e = new Error('servfail'); e.code = 'ESERVFAIL'; throw e; },
      a: async () => { const e = new Error('servfail'); e.code = 'ESERVFAIL'; throw e; },
      aaaa: async () => { const e = new Error('servfail'); e.code = 'ESERVFAIL'; throw e; },
    });
    r = await tenta('qualquer@dominio-sem-dns.com');
    assert.equal(r.status, 201);

    // DNS "quebrado" que responde NÃO ENCONTRADO para tudo (inclusive gmail.com): nunca barrar por isso
    const nada = async () => { const e = new Error('nx'); e.code = 'ENOTFOUND'; throw e; };
    emailReal.definirResolvedor({ mx: nada, a: nada, aaaa: nada });
    r = await tenta('gente@um-dominio-qualquer.com.br');
    assert.equal(r.status, 201, 'se até o domínio de controle falha, o problema é a rede: aceita');
    // e provedores conhecidos passam sempre, sem consultar o DNS
    r = await tenta('alguem@gmail.com');
    assert.equal(r.status, 201);
  } finally {
    process.env.VALIDAR_EMAIL_DNS = 'false';
  }
});

test('o código de recuperação vai para o e-mail digitado por cada pessoa (nunca para uma conta fixa)', async () => {
  for (const e of ['um@teste.com', 'dois@outro.org', 'tres@qualquer.com.br']) {
    await criarUsuario('Pessoa Teste', e);
    await req('POST', '/api/auth/esqueci-senha', { email: e });
    assert.match(ultimoCodigo(e) || '', /^[A-Z2-9]{8}$/, `deveria ter enviado o código para ${e}`);
  }
});

test('conta criada na época do código (marcada como não confirmada) entra normalmente', async () => {
  const UsuarioModel = require('../src/models/UserModel');
  const u = await UsuarioModel.criar({ nome: 'Conta Antiga', email: 'antiga2@teste.com', senha: 'Senha@123' });
  await UsuarioModel.Usuario.updateOne({ _id: u._id }, { $set: { email_verificado: false } });
  const r = await req('POST', '/api/auth/login', { email: 'antiga2@teste.com', senha: 'Senha@123' });
  assert.equal(r.status, 200);
});

test('recuperação de senha em produção sem provedor de e-mail avisa, em vez de fingir que enviou', async () => {
  const antes = process.env.NODE_ENV;
  await criarUsuario('Sem Provedor', 'semprov@teste.com');
  process.env.NODE_ENV = 'production';
  try {
    const r = await req('POST', '/api/auth/esqueci-senha', { email: 'semprov@teste.com' });
    assert.equal(r.status, 503);
  } finally {
    process.env.NODE_ENV = antes;
  }
});

test('convite vencido ou cancelado não funciona; lista mostra convites pendentes com o código', async () => {
  const dono = await criarUsuario('Dona Convite', 'dona@teste.com');
  const amigo = await criarUsuario('Amigo Convidado', 'amigo@teste.com');
  let r = await req('POST', '/api/cuidadores/convites', { permissao: 'gerenciar' }, { token: dono.token });
  const { id, codigo } = r.json.dados;
  r = await req('GET', '/api/cuidadores/meus', null, { token: dono.token });
  const pendente = r.json.dados.find((v) => v.id === id);
  assert.equal(pendente.status, 'pendente');
  assert.equal(pendente.codigo, codigo, 'o paciente consegue rever o código para reenviar');

  // cancelar
  r = await req('DELETE', `/api/cuidadores/${id}`, null, { token: dono.token });
  assert.equal(r.status, 200);
  r = await req('POST', '/api/cuidadores/entrar', { codigo }, { token: amigo.token });
  assert.equal(r.status, 404);

  // vencido
  r = await req('POST', '/api/cuidadores/convites', { permissao: 'visualizar' }, { token: dono.token });
  const VinculoModel = require('../src/models/VinculoModel');
  await VinculoModel.Vinculo.updateOne({ _id: r.json.dados.id }, { $set: { expira_em: new Date(Date.now() - 1000) } });
  const codigoVelho = r.json.dados.codigo;
  r = await req('POST', '/api/cuidadores/entrar', { codigo: codigoVelho }, { token: amigo.token });
  assert.equal(r.status, 404);
  r = await req('GET', `/api/cuidadores/convite/${codigoVelho}`);
  assert.equal(r.status, 404);
});

test('chave de recuperação: vem no cadastro e redefine a senha SEM e-mail', async () => {
  const e = 'sememail@teste.com';
  let r = await req('POST', '/api/auth/registrar', { nome: 'Pessoa Chave', email: e, senha: 'Senha@123' });
  assert.equal(r.status, 201);
  const chave = r.json.chaveRecuperacao;
  assert.match(chave, /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
  const token = r.json.token;
  const antes = email.ultimosEmails.length;

  r = await req('POST', '/api/auth/redefinir-com-chave', { email: e, chave: 'AAAA-BBBB-CCCC-DDDD', novaSenha: 'Nova@12345' });
  assert.equal(r.status, 400, 'chave errada');
  r = await req('POST', '/api/auth/redefinir-com-chave', { email: 'ninguem@teste.com', chave, novaSenha: 'Nova@12345' });
  assert.equal(r.status, 400, 'mesma resposta para e-mail inexistente');
  r = await req('POST', '/api/auth/redefinir-com-chave', { email: e, chave: chave.toLowerCase().replace(/-/g, ' '), novaSenha: 'fraca' });
  assert.equal(r.status, 422, 'senha fraca recusada');

  r = await req('POST', '/api/auth/redefinir-com-chave', { email: e, chave: chave.toLowerCase().replace(/-/g, ' '), novaSenha: 'Nova@12345' });
  assert.equal(r.status, 200);
  assert.ok(r.json.novaChave && r.json.novaChave !== chave, 'a chave usada é trocada por uma nova');
  assert.equal(email.ultimosEmails.length, antes, 'nenhum e-mail necessário');

  r = await req('POST', '/api/auth/login', { email: e, senha: 'Nova@12345' });
  assert.equal(r.status, 200);
  r = await req('POST', '/api/auth/redefinir-com-chave', { email: e, chave, novaSenha: 'Outra@12345' });
  assert.equal(r.status, 400, 'a chave antiga não vale mais');

  // gerar nova chave exige a senha
  r = await req('POST', '/api/auth/chave-recuperacao', { senha: 'errada' }, { token });
  assert.equal(r.status, 401);
  r = await req('POST', '/api/auth/chave-recuperacao', { senha: 'Nova@12345' }, { token });
  assert.equal(r.status, 200);
  assert.match(r.json.chaveRecuperacao, /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
});

test('chaves de exemplo (texto curto) no ambiente são ignoradas em vez de quebrar o push/e-mail', async () => {
  assert.equal(push.chaveVapidValida('abcdefgh', 'abcdefgh'), false);
  const par = require('web-push').generateVAPIDKeys();
  assert.equal(push.chaveVapidValida(par.publicKey, par.privateKey), true);

  const guardado = { p: process.env.EMAIL_PROVIDER, b: process.env.BREVO_API_KEY };
  process.env.EMAIL_PROVIDER = 'brevo';
  process.env.BREVO_API_KEY = 'abcdefgh';
  try {
    assert.equal(email.podeEnviar(), false);
    await assert.rejects(email.enviar({ para: 'a@b.com', assunto: 'x', texto: 'x', html: 'x' }), /xkeysib-/);
    assert.ok(email.diagnostico().avisos.some((a) => /exemplo|xkeysib/.test(a)));
  } finally {
    process.env.EMAIL_PROVIDER = guardado.p;
    if (guardado.b === undefined) delete process.env.BREVO_API_KEY; else process.env.BREVO_API_KEY = guardado.b;
  }
});
