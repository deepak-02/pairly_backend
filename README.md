# Pairly · Node.js backend

Pairly is a dating demo for fictional adults. This Express and TypeScript API handles authentication, profiles, photos, discovery and mutual matches.

[Flutter repository](https://github.com/deepak-02/pairly_mobile) · [Backend repository](https://github.com/deepak-02/pairly_backend)

- **Live API documentation** [http://129.225.74.146:5001/docs/](http://129.225.74.146:5001/docs/)
- **Android APK** [https://github.com/deepak-02/pairly_mobile/blob/main/apk/app-release.apk](https://github.com/deepak-02/pairly_mobile/blob/main/apk/app-release.apk)
- **API base URL** `http://129.225.74.146:5001` · [Readiness check](http://129.225.74.146:5001/ready)

Sign in to GitHub with reviewer access to both private repositories. On the APK page, select **Download raw file** or use the [direct download](https://github.com/deepak-02/pairly_mobile/raw/refs/heads/main/apk/app-release.apk).

## Run locally

Use Node.js 22+, npm and a Firebase project with Email/Password sign-in and Cloud Firestore enabled.

```sh
git clone https://github.com/deepak-02/pairly_backend.git
cd pairly_backend
npm ci
```

1. Copy [.env.example](.env.example) to `.env`. Set `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY` and `GOOGLE_APPLICATION_CREDENTIALS`. The last value points to a private service account JSON file outside the repository.
2. For a fresh project, review the [rules](firebase/firestore.rules) and [indexes](firebase/firestore.indexes.json). With the Firebase CLI signed in, run `firebase deploy --only firestore:rules,firestore:indexes --project YOUR_PROJECT_ID`.
3. Run `npm run dev` and open [local Swagger](http://localhost:5000/docs/). Run `npm test` for automated checks. For compiled execution, run `npm run build` followed by `npm start`.

## Verify GET /matches in Postman

Use a test account with a completed profile. On the local API or a trusted HTTPS deployment, send `POST /auth/login` with `email` and `password` as JSON. Set **Bearer Token** to the returned `data.idToken`, then call `GET /matches`. Expect a JSON array of the caller’s matches, newest first, or `[]`. Missing or invalid tokens return `401`.

## Architecture decisions

- Express verifies the Firebase ID token and derives the caller’s UID. Public profiles exclude email and full birth date.
- [submitDecision](src/modules/decisions/decision.service.ts) uses one Firestore transaction and a stable ID derived from both UIDs. Two accepts create one match, even with simultaneous requests. A decline prevents matching.
- [listMatches](src/modules/matches/match.service.ts) filters by participant. Firestore rules restrict live match reads to the two participants.

## Limitations

The demo uses HTTP. Use fictional data and keep test credentials private. Uploaded photos need persistent storage in `UPLOAD_DIR`. Deploy [demo-photos](demo-photos/) beside `dist/`. A fresh database needs separate profile records. Individual unmatching is reserved for the live round.

## AI tools used

Google Antigravity assisted with the initial implementation. OpenAI Codex assisted with refactoring, debugging, tests and documentation. The fictional profiles use AI-generated portraits.
