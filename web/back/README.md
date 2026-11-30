# MedSync: API (Node.js + Express + MongoDB)

## Requisitos
* **Node.js 18 ou superior** (recomendado 22): https://nodejs.org
* **MongoDB**: escolha um
  * **Atlas (grátis, na nuvem)**: crie um cluster em https://www.mongodb.com/atlas, crie um usuário de banco, copie a "connection string" e em *Network Access* libere `0.0.0.0/0`.
  * **Local**: instale o MongoDB Community, ou rode `docker run -d -p 27017:27017 --name mongo mongo:7` e use `mongodb://127.0.0.1:27017/medsync`.

## Passo a passo
```bash
cd web/back
copy .env.example .env      # Mac/Linux: cp .env.example .env
npm install
npm run dev                 # reinicia sozinho ao salvar
```
Abra http://localhost:3001/api/health. Deve aparecer `"banco":"conectado"`.

No `.env` só **duas** variáveis são obrigatórias:

| Variável | O que colocar |
|---|---|
| `MONGODB_URI` | A connection string do MongoDB. |
| `JWT_SECRET` | Texto aleatório com 32+ caracteres. Gere com `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. |

Todas as outras variáveis estão explicadas, uma a uma, dentro do `.env.example`.

## Comandos
| Comando | Para quê |
|---|---|
| `npm run dev` | Desenvolvimento (nodemon). |
| `npm start` | Produção (é o que o Render roda). |
| `npm test` | 19 testes de integração. Precisam de um MongoDB em `127.0.0.1:27017` (ou defina `MONGODB_URI_TEST`). Usam o banco `medsync_test`, que é **apagado** a cada execução. |
| `npm run setup-db` | Cria índices e consolida doses duplicadas antigas (o servidor já faz isso ao iniciar). |

## E-mail: para quê e como configurar
O e-mail é usado **só** em: "Esqueci minha senha" (código), lembretes de dose por e-mail e alertas a cuidadores. **Cadastro e convite de cuidador não enviam e-mail.**

Para o e-mail chegar a **qualquer** endereço (e não só ao seu), configure o Brevo:
1. https://www.brevo.com → **SMTP & API → API Keys → Generate a new API key**. A chave **começa com `xkeysib-`** e é longa. Um texto curto como `abc12345` **não é** uma chave.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender** e **confirme** o e-mail que o Brevo enviar.
3. No `.env` (ou no Render): `BREVO_API_KEY=xkeysib-...` e `EMAIL_REMETENTE=MedSync <esse-email@gmail.com>`.
4. Teste: `http://localhost:3001/api/interno/diagnostico?segredo=SEU_CRON_SECRET&enviarPara=qualquer@email.com`. A resposta diz o provedor ativo, avisos e se o envio deu certo.

Se o e-mail não chegar: veja o **spam**; confira se o remetente foi confirmado no Brevo; rode o diagnóstico acima. Sem provedor configurado, "Esqueci minha senha" em produção avisa que está indisponível, e a **chave de recuperação** continua funcionando.

## Notificações no navegador
Nada a configurar: na primeira inicialização o servidor gera as chaves (VAPID) e as guarda no banco. Se você preencher `VAPID_*` no `.env` com valores inválidos, eles são ignorados e um aviso aparece no log (apague essas variáveis).

## Lembretes
Um agendador interno roda a cada minuto. O plano gratuito do Render "dorme" depois de ~15 min sem acesso; para os lembretes saírem no horário, crie um job em https://cron-job.org chamando `GET https://SEU-SERVIDOR/api/interno/lembretes?segredo=SEU_CRON_SECRET` **a cada 1 minuto**.

## Publicar no Render
1. Repositório no GitHub com as pastas `back` e `front`.
2. Render → **New → Web Service** → escolha o repositório.
3. **Root Directory** `back` · **Build** `npm install` · **Start** `npm start`.
4. Em **Environment** cadastre: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL` (**endereço do site na Vercel**), `BREVO_API_KEY`, `EMAIL_REMETENTE`, `CRON_SECRET`.
5. Confira `https://SEU-SERVIDOR.onrender.com/api/health`.

## Problemas comuns
| Sintoma | Causa e solução |
|---|---|
| `MONGODB_URI não definida` / `ECONNREFUSED` | `.env` ausente/incorreto, ou o MongoDB não está rodando. No Atlas, libere `0.0.0.0/0`. |
| `JWT_SECRET precisa ter pelo menos 32 caracteres` | Gere uma chave maior (comando acima). |
| O site mostra erro de CORS | `FRONTEND_URL` deve ser o endereço do **site** (Vercel), não o do Render. |
| E-mail não chega | Veja a seção "E-mail" acima (chave `xkeysib-`, remetente confirmado, spam). |
| `VAPID ... inválidas` no log | Apague `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` do ambiente. |
| Primeira chamada demora ~1 min no Render | O plano gratuito estava "dormindo". Use o cron-job.org (acima). |

## Rotas principais
`/api/auth/*` (registrar, login, esqueci/redefinir senha, redefinir com chave, perfil) · `/api/medicamentos` · `/api/registros` · `/api/cuidadores/*` (convites por código, entrar, pacientes) · `/api/notificacoes/*` · `/api/interno/*` (lembretes e diagnóstico, protegidos por `CRON_SECRET`).
