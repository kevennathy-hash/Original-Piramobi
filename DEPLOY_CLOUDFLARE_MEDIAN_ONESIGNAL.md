# PiraMobi Beta — Guia de Publicação (Cloudflare Pages + Firebase + OneSignal + Median.co)

## 1. Cloudflare Pages (Hospedagem Web + Backend Edge `/api/onesignal/send`)
1. Conecte o repositório GitHub no painel **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Configure o build:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Em **Settings → Environment Variables (Production e Preview)**, adicione:
   - `VITE_ONESIGNAL_APP_ID`: App ID público do OneSignal.
   - `ONESIGNAL_APP_ID`: mesmo App ID do OneSignal (usado pela Edge Function `functions/api/onesignal/send.ts`).
   - `ONESIGNAL_REST_API_KEY` *(Encrypt / Secret)*: REST API Key privada do OneSignal.
4. SPA fallback (`public/_redirects`) e headers de segurança (`public/_headers`) são aplicados automaticamente no deploy.
5. Para domínio personalizado, configure em **Custom domains** (HTTPS automático via Cloudflare).

## 2. Firebase (Autenticação + Firestore)
- Projeto ativo: `round-inkwell-p83d0` (banco `ai-studio-ebcc70b1-8300-4bd9-bf3d-bd1f1f47d524`).
- **Obrigatório após publicar no Cloudflare Pages:** adicione o domínio publicado (ex.: `piramobi-beta.pages.dev` e seu domínio próprio) em **Firebase Console → Authentication → Settings → Authorized domains**, para que login com Google/E-mail funcione sem bloqueio.
- As regras de segurança (`firestore.rules`) protegem PII por usuário, isolam o perfil administrador e garantem aceite atômico de corrida via transação.

## 3. OneSignal (Notificações Push Nativas Android + Web)
1. Crie um app no painel **OneSignal** (`PiraMobi Beta`).
2. Em **Platforms → Google Android (FCM)**, envie o JSON da chave de conta de serviço do Firebase (`piramobi-push-firebase-adminsdk-...json`).
3. Copie o **App ID** e a **REST API Key** e cadastre no Cloudflare Pages (seção 1).
4. O PiraMobi associa automaticamente o usuário autenticado via `external_id` (`uid` do Firebase) e tags (`role: passenger | driver | admin`, `city: pirapemas-ma`) quando aberto no app Android do Median.co.

## 4. Median.co (Geração do APK Android)
1. Crie um novo app em https://median.co apontando para a URL do Cloudflare Pages (ex.: `https://piramobi-beta.pages.dev`).
2. **Branding & Identidade:**
   - Nome do App: `PiraMobi Beta`
   - Package Name Android: `com.piramobi.beta`
   - Ícone e Splash Screen: utilize `public/pwa-512x512.png` com fundo `#0A0D14`.
3. **Permissions:**
   - Ative **Location Services (GPS)** e **Camera / File Upload** (caso use envio de fotos no futuro).
4. **Native Plugins → OneSignal:**
   - Ative o plugin nativo **OneSignal** e informe o **OneSignal App ID**.
   - Ative **Auto-Register** para solicitar permissão de notificação no Android 13+.
5. **Link Handling:**
   - Configure `maps.google.com`, `www.google.com/maps`, `waze.com` e `wa.me` como **External App** (além da chamada direta `median.window.open({ mode: 'external' })` já integrada).
6. **Limitação importante sobre GPS em segundo plano:**
   - No Android WebView padrão do Median.co, `navigator.geolocation.watchPosition` funciona em **primeiro plano** (com tela ligada — o app ativa `keepScreenOn` quando o motorista está online). Rastreamento contínuo com o app minimizado/tela bloqueada exige o plugin nativo pago **Background Location** do Median.co e testes em aparelho físico Android.
