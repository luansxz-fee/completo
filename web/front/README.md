# MedSync: Site (React + Vite + TypeScript)

## Requisitos
* **Node.js 18 ou superior** (recomendado 22).
* A **API** rodando (veja `../back/README.md`) ou o endereço da API já publicada no Render.

## Passo a passo
```bash
cd web/front
copy .env.example .env      # Mac/Linux: cp .env.example .env
npm install
npm run dev
```
Abra http://localhost:5173.

No `.env` há uma única variável:

| Variável | Valor |
|---|---|
| `VITE_API_URL` | Local: `http://localhost:3001` · Produção: `https://SEU-SERVIDOR.onrender.com`. Com ou sem `/api` no final, o site completa sozinho. |

> `VITE_API_URL` é lida **na hora do build**. Na Vercel, depois de mudá-la, faça **Redeploy**.

## Comandos
| Comando | Para quê |
|---|---|
| `npm run dev` | Servidor de desenvolvimento. |
| `npm run build` | Verifica os tipos (`tsc`) e gera a pasta `dist/`. |
| `npm run preview` | Abre o build de produção localmente. |

## Publicar na Vercel
1. Vercel → **Add New → Project** → importe o repositório.
2. **Root Directory** `front` · framework **Vite** (o `vercel.json` já configura rotas, cache e cabeçalhos).
3. **Environment Variables**: `VITE_API_URL=https://SEU-SERVIDOR.onrender.com`.
4. Deploy. Copie o endereço final e coloque em `FRONTEND_URL` no Render.

## Recursos para saber
* **Cadastro direto**, sem código por e-mail. Na tela de cadastro, e-mail com erro de digitação (`gmial.com`) mostra um botão para corrigir.
* **Chave de recuperação**: aparece uma vez após criar a conta. Em *Esqueci a senha → Usar a chave* ela redefine a senha sem e-mail.
* **Cuidadores**: *Cuidadores → Quem me ajuda → Gerar convite* cria código e link (`https://SEU-SITE/#convite=CODIGO`). Quem abre o link vê quem convidou, entra ou cria a conta e aceita em *Quem eu ajudo*.
* **Notificações**: *Perfil → Lembretes e notificações → Ativar*. No iPhone é preciso instalar o site (*Compartilhar → Adicionar à Tela de Início*); o site mostra o passo a passo.
* **Acessibilidade** (botão ♿ ou `Alt+Shift+0`): visão, daltonismo e leitor de tela/voz/Braille, cada um com graus. Veja `../../docs/ACESSIBILIDADE.md`.
* Instalável como app (PWA) e abre sem internet (`public/sw.js`, `public/manifest.webmanifest`).

## Problemas comuns
| Sintoma | Causa e solução |
|---|---|
| Erro 404 em todas as chamadas | `VITE_API_URL` errada. Use o endereço do **servidor** (Render). |
| Erro de CORS no console | No Render, `FRONTEND_URL` precisa ser o endereço **deste site** (Vercel). |
| Mudei `VITE_API_URL` e nada mudou | Variável lida no build: Redeploy na Vercel (ou reinicie `npm run dev`). |
| Primeiro login demora ~1 min | O Render gratuito estava dormindo. |
| Notificações indisponíveis no iPhone | Só funcionam com o site instalado na Tela de Início. |
