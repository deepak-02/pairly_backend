# Pairly backend

Pairly's Express and TypeScript API handles sign-up, login, profiles, photos, discovery and matching. It uses Firebase Authentication and Firestore. A match is created only when both people accept each other.

## Run locally

Use Node.js 22 or newer and npm. From the `backend` folder, run these PowerShell commands.

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

1. Enable Email/Password authentication and Firestore in the same Firebase project as the Flutter app. For a new project, apply the [rules and indexes](../README.md#quick-start).
2. In `.env`, set `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY` and `GOOGLE_APPLICATION_CREDENTIALS`. Point the last setting to a private service account JSON file outside the repository.
3. Run `npm run dev`. Check [readiness](http://localhost:5000/ready) or open the [API docs](http://localhost:5000/docs).

For a physical phone on a trusted network, set `HOST=0.0.0.0` and set `APP_BASE_URL` to the computer's LAN URL, such as `http://192.168.1.2:5000`. Restart the server after editing `.env`.

[Flutter setup](../mobile/README.md) · [Full project guide](../README.md)
