# Kickstart

A daily activation tool. Each morning: write down what you are avoiding, place each task on one matrix (how much you dread it by how much it matters), say who could do it, and get a plan where every task ends in a ready first action: a drafted message, a prompt to paste into an AI, or a 5 minute timer.

**Live at [kickstart.day](https://kickstart.day/).**

The full design and the reasons behind it are in [plan.md](plan.md). Read that before changing anything.

## Try it right now (no setup)

```
npm install
npm run dev
```

Firebase is configured, so the app asks for Google sign in. To try things without touching your real data, open `http://localhost:5173/?local`: that forces **local mode** (no sign in, data stays in that browser).

## Setup for real use (about 15 minutes)

### 1. Firebase

1. Go to the [Firebase console](https://console.firebase.google.com) and create a project (Analytics is not needed).
2. **Authentication**: open Build, Authentication, Get started. Under Sign in method, enable **Google**.
3. **Firestore**: open Build, Firestore Database, Create database. Pick production mode and any region.
4. **Rules**: in Firestore, open the Rules tab, paste the contents of [`firestore.rules`](firestore.rules), and publish. For a hard lock to your account only, use the commented variant in that file with your email.
5. **Web app config**: open Project settings (gear icon), scroll to Your apps, add a Web app. Copy the `firebaseConfig` values into [`src/firebase-config.ts`](src/firebase-config.ts). These values are not secrets; the rules are what protect your data.
6. **Authorized domain**: in Authentication, Settings, Authorized domains, add `kickstart.day` (localhost is already there for development).

### 2. GitHub Pages

1. In the repo on GitHub: Settings, Pages, set Source to **GitHub Actions**.
2. Push to `main`. The workflow in `.github/workflows/deploy.yml` runs the tests, builds, and deploys.
3. The app is served at `https://kickstart.day/`. The old `azizj1.github.io/kickstart` address redirects there.

### 3. Claude

1. Create an API key in the Claude Console (the developer console for the Claude API).
2. Open the app, sign in, go to Settings, and paste the key. It is stored in your own Firestore document, so it follows you to your other laptop.
3. While you are there, fill in About me, the roster, and the notes on your Work AI and Personal AI. Draft quality depends on these far more than on the model.

## How the days connect

* Unfinished cards do not carry over. On your next open they sit in the **Expiring tray** for that one session, then they are archived.
* To keep a task that is yours, you rewrite it smaller.
* A task you handed to someone or an AI can be kept as is, or followed up on a date you pick.
* The Archive page holds everything that left the board, and any card can be restored.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npx playwright install chromium` | One time per machine: downloads the headless Chromium the layout tests run in |
| `npm test` | Unit tests in Node, plus layout tests in headless Chromium |
| `npm run build` | Typecheck and production build into `dist/` |

## Notes

* Claude is called directly from the browser with your own key. Nothing is sent anywhere else, and Claude never sends messages for you: everything is copy and paste.
* The key is visible to anyone who can read your Firestore user document, which the rules restrict to your signed in account. Set a spend limit on the key in the Claude Console as a backstop.
