# PiraMobi Beta — Mobilidade Urbana Particular

Aplicativo de transporte particular (sem caronas compartilhadas) com **Área do Passageiro**, **Área do Motorista**, **Painel Administrativo**, **Firebase Authentication**, **Firebase Firestore** com regras de segurança auditadas, **OpenStreetMap gratuito** e configuração **Expo / EAS Build** para Android.

## 1. Estrutura do Projeto
- `src/components/`: `OpenStreetMapView.tsx`, `AuthOnboarding.tsx`, `CompleteProfileModal.tsx`, `ErrorBoundary.tsx`
- `src/features/passenger/`: `PassengerWorkspace.tsx`
- `src/features/driver/`: `DriverWorkspace.tsx`
- `src/features/admin/`: `AdminWorkspace.tsx`
- `src/firebase/`: `config.ts` (inicialização Firebase SDK + validação de conexão + `handleFirestoreError`)
- `src/services/`: `firestoreService.ts` (produção em tempo real com `runTransaction`), `sandboxStore.ts` (dados de teste isolados)
- `src/utils/`: `rideEngine.ts` (máquina de estados, Haversine, tarifas em R$, links Google Maps/Waze, validadores) e `rideEngine.test.ts`
- `firebase-blueprint.json` e `firestore.rules`: esquema e regras de segurança implantadas
- `app.json` e `eas.json`: configuração Expo Android (`com.piramobi.app`) e perfil `preview` (APK)

## 2. Instalação Local
```bash
npm install
npm run dev
```

## 3. Testes Automatizados
```bash
npx --yes tsx --test src/utils/rideEngine.test.ts
npx eslint firestore.rules
```

## 4. Configuração do Firebase
1. O banco Firestore e o login com **Google** já foram provisionados automaticamente em `firebase-applet-config.json`.
2. **Para habilitar E-mail e Senha**: acesse o [Firebase Console](https://console.firebase.google.com/), vá em **Authentication → Sign-in method** e ative **Email/Password**.
3. **Administrador**: o e-mail proprietário configurado em `firestore.rules` possui acesso administrativo automático após login verificado. Nunca permita que usuários comuns alterem seu próprio campo `role`.
4. **Regras de Segurança**: sempre revise e revalide `firestore.rules` antes de abrir o aplicativo para o público amplo.

## 5. Notificações Push (Android / Expo Push Service / FCM)
Os tokens de dispositivo são armazenados na coleção `/pushTokens/{tokenId}`. Para envio confiável em segundo plano ou com app fechado no Android:
- Configure um endpoint seguro (Firebase Cloud Functions ou servidor Node.js) que observe eventos da coleção `rides` e envie via **Expo Push API** (`https://exp.host/--/api/v2/push/send`) ou **Firebase Cloud Messaging (FCM)**.
- Nunca coloque credenciais administrativas ou chaves privadas no código do cliente.

## 6. Gerar APK Android via Expo EAS Build
Os arquivos `app.json` e `eas.json` já estão prontos com `package: "com.piramobi.app"` e perfil `preview` (`buildType: "apk"`):
```bash
npm install -g eas-cli
eas login
eas build:configure
eas build --platform android --profile preview
```
Para gerar o AAB de produção para a Google Play Store:
```bash
eas build --platform android --profile production
```
