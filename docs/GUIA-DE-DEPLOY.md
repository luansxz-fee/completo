# Guia de deploy — passo a passo

Ordem recomendada. Tempo total: ~40 minutos.

## 0. ⚠️ FAÇA ISTO PRIMEIRO: troque as credenciais que vazaram
O arquivo `back/.env` (com a senha do MongoDB, a senha de app do Gmail e o `JWT_SECRET`) **estava versionado no GitHub** (`luansxz-fee/web`). Considere todas comprometidas, mesmo que o repositório seja privado hoje:

1. **MongoDB Atlas** → Database Access → edite o usuário e **gere nova senha**; atualize a `MONGODB_URI`.
2. **Gmail** → myaccount.google.com/apppasswords → **revogue** a senha de app antiga (não precisamos mais dela: o e-mail agora sai pelo Brevo).
3. **JWT_SECRET** → gere um novo (invalida as sessões antigas, o que é o desejado):
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
4. Tire os `.env` do Git (este pacote já traz o `.gitignore` e **sem** os `.env`):
   ```bash
   git rm --cached back/.env front/.env
   git add .gitignore && git commit -m "remove .env do versionamento"
   ```
   O histórico antigo ainda contém os segredos: por isso o passo 1–3 é obrigatório. (Opcional: limpar o histórico com `git filter-repo --path back/.env --invert-paths`.)
5. `NODE_ENV=development` no ambiente de produção fazia a recuperação de senha devolver o código na resposta (qualquer pessoa conseguiria tomar uma conta). **Isso foi corrigido no código**, e mesmo assim use `NODE_ENV=production` no Render.

## 1. Cadastro sem código + e-mail só para recuperar a senha e lembrar
**Cadastro:** a pessoa digita nome, e-mail e senha e **entra na hora**. Nada é enviado por e-mail. O servidor apenas confere se o endereço parece real:
* formato válido;
* o **domínio existe e recebe e-mail** (consulta DNS, como `gmail.com`, `empresa.com.br`);
* não é e-mail **temporário/descartável** (mailinator, yopmail…);
* não tem **erro de digitação comum** (`gmial.com`, `hotmial.com`…): o site avisa e oferece o botão "Usar maria@gmail.com";
* provedores conhecidos (Gmail, Outlook, Hotmail, Yahoo, iCloud, UOL…) passam direto; se o DNS do servidor estiver fora do ar, **ninguém é barrado** por isso.

> Limite honesto: sem enviar uma mensagem não há como saber se **a caixa** existe. `asdkjh@gmail.com` tem formato e domínio reais e passa.

**O código só aparece em "Esqueci minha senha"** (e os lembretes por e-mail). Isso precisa de um provedor de e-mail, configurado **uma vez** por você no Render, e vale para qualquer endereço:

| Provedor | Entrega para qualquer endereço? |
|---|---|
| **Brevo** (recomendado) | ✅ Sim. 300 e-mails/dia grátis; basta um remetente verificado (pode ser um Gmail), sem domínio próprio |
| Resend sem domínio verificado | ❌ Só entrega ao e-mail do dono da conta (modo de teste). O servidor detecta e avisa no log |
| Resend com domínio verificado | ✅ Sim |
| SMTP/Gmail no Render gratuito | ❌ Bloqueado pela plataforma |

**Configurar o Brevo (5 minutos):**
1. brevo.com → crie a conta → **SMTP & API → API Keys → Generate** → copie a chave.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: cadastre o e-mail remetente e confirme o e-mail que o Brevo enviar.
3. No Render defina `BREVO_API_KEY` e `EMAIL_REMETENTE="MedSync <esse-email@gmail.com>"` (e remova `RESEND_API_KEY`/`EMAIL_PROVIDER=resend`, se existirem).
4. Teste para qualquer endereço (use o seu `CRON_SECRET`):
   `https://SEU-BACKEND.onrender.com/api/interno/diagnostico?segredo=SEU_CRON_SECRET&enviarPara=qualquer@email.com`
   A resposta mostra o provedor ativo, avisos e se o envio de teste deu certo (`"ok": true`) ou o motivo da falha.

Sem provedor configurado, o cadastro e o login funcionam normalmente; só "Esqueci minha senha" avisa que está indisponível (em vez de fingir que enviou).
> Contas criadas na época em que havia código passam a entrar normalmente com a senha, sem etapa extra.

## 2. Notificações push: não há nada para configurar
O servidor **gera as chaves de push sozinho** na primeira inicialização e as guarda no banco. Cada pessoa só toca em **Ativar** (no banner da tela inicial ou em Perfil → Lembretes e notificações).
* Android e computador: funciona direto no navegador.
* iPhone/iPad: a Apple só permite notificações para sites **instalados na Tela de Início**. O site mostra o passo a passo ilustrado ("Como instalar"); enquanto isso os lembretes por e-mail funcionam.
* Ao sair da conta, o aparelho deixa de receber os avisos dela (importante em aparelho compartilhado).

## 3. Back-end no Render (variáveis de ambiente)
`MONGODB_URI`, `JWT_SECRET`, `NODE_ENV=production`, `FRONTEND_URL=https://SEU-SITE.vercel.app`, `BREVO_API_KEY`, `EMAIL_REMETENTE`, `CRON_SECRET` (qualquer texto longo). Modelo completo: `web/back/.env.example`.
Build: `npm install` · Start: `npm start`. Confira `https://SEU-BACKEND/api/health`.
Depois do primeiro deploy rode uma vez `npm run setup-db` (consolida doses duplicadas antigas e cria os índices; o servidor também faz isso ao iniciar).

> Contas já existentes ficam como "e-mail não confirmado": no próximo login recebem um código por e-mail. É o comportamento esperado da verificação real.

## 4. Lembretes pontuais mesmo com o Render "dormindo"
O plano gratuito suspende o serviço após ~15 min sem acesso; enquanto dorme, o agendador interno não roda. Solução gratuita: um "cron" externo chamando o servidor **a cada minuto** (isso também o mantém acordado):

1. cron-job.org → **Create cronjob**
2. URL: `https://SEU-BACKEND/api/interno/lembretes?segredo=SEU_CRON_SECRET` · intervalo: **a cada 1 minuto**.

O processamento é tolerante a atraso e nunca duplica avisos. (Em plano pago o agendador interno basta.)

## 5. Site na Vercel
Settings → Environment Variables: `VITE_API_URL=https://SEU-BACKEND/api`. O `vercel.json` já cuida do SPA, cache e cabeçalhos de segurança. Faça o redeploy.

## 6. App Android (APK para baixar)
O repositório do app traz `.github/workflows/build-apk.yml`.
1. Suba a pasta `app/` para um repositório no GitHub.
2. Aba **Actions** → *Gerar APK do MedSync* → **Run workflow** (ou faça um push).
3. Ao terminar (~10 min): **Releases → MedSync (build N) → MedSync.apk**. Esse é o link para compartilhar. No celular: abrir o arquivo e permitir "instalar apps desconhecidos".

**Assinatura própria (recomendado se for distribuir):** gere uma chave uma única vez e guarde-a com segurança
```bash
keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
base64 -w0 upload-keystore.jks     # copie a saída
```
Em *Settings → Secrets → Actions* cadastre: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Sem eles o APK sai com a chave de debug (instala, mas atualizações futuras só funcionam se vierem assinadas com a mesma chave).

Rodar localmente: `flutter pub get && flutter run` (ou `flutter build apk --release`).
Primeira abertura: **Perfil → Notificações e lembretes → Ativar lembretes** (permite notificações e alarmes) e use **Agendar em 15 s** com o app fechado para comprovar.
