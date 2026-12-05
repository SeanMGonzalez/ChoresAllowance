# ChoresAllowance

An app to help kids with their chores, so their parents can reward with a predictable allowance.

- **Kids** (on their Android tablets) see today's chores, tap **I did it!** (optionally with a photo), and watch their allowance fill up.
- **Parents** check submitted chores. Approve them, or tap **Not done**, snap a photo of the problem, and add a note.
- Every chore has a 🤖 button. For a kid it starts a spoken conversation with the built-in **Chore Helper** (Claude): it explains what "done" looks like, or why a chore was sent back (using the parent's note and photos) and exactly what to fix, then listens for questions. Kids can also type.
- Parents tap 🤖 to hear exactly what their kid hears, in the same voice.
- You only set **each kid's allowance** and **how much effort each chore takes** (1-10). Points are worked out automatically, so doing every chore earns the full allowance.
- Two parents can manage the same family. Allowance can be weekly or monthly.

It's an installable web app (PWA) on Firebase. It works on Android tablets, Android phones and iPhones.

## How points work

Each chore occurrence in the period is worth `effort × k` points. `k` is a whole number chosen so the period adds up to roughly 100 points, which keeps the proportions exact: an effort-5 chore is always worth exactly 5 times an effort-1 chore. Money earned = `approved points / total points × allowance`.

- Adding a chore mid-week makes every other chore worth a little less. The total payout stays capped at the allowance.
- **Excused** chores (sick day, away for the weekend) drop out of the total, so they neither help nor hurt.
- A chore added on Thursday only creates Thursday-onward occurrences, so kids aren't penalized for days they couldn't have done it.
- Each chore's value per kid shows up on the **Chores** tab and live in the chore editor.

## Setup (about 20 minutes, once)

You need Node 20+ and a Google account.

1. **Create a Firebase project** at <https://console.firebase.google.com>.
   - Switch it to the **Blaze (pay as you go)** plan. Cloud Functions and secrets need it. One family's usage stays well inside the free quotas. You can set a budget alert in Google Cloud Billing if you like.
2. In the Firebase console:
   - **Authentication → Sign-in method**: enable **Google** and **Email/Password**, and inside Email/Password also turn on **Email link (passwordless sign-in)**. Email/Password is how kids' name + PIN logins work (they never see an email); email links are how a partner invite signs your partner in.
   - **Project settings → General → Public-facing name**: set it to something like "Chores". Firebase's sign-in emails use it.
   - **Firestore Database**: create it in production mode.
   - **Storage**: get started (default bucket).
   - **Project settings → Your apps**: add a **Web app**, and copy its config values.
3. Configure this repo:
   ```bash
   npm install -g firebase-tools
   firebase login
   cp .firebaserc.example .firebaserc        # put your project id in it
   cp web/.env.example web/.env              # paste the web app config values
   npm install && npm --prefix functions install && npm --prefix web install
   ```
4. Give the Chore Helper an Anthropic API key. Get one at <https://console.anthropic.com> → API Keys. It's stored in Google Secret Manager, never on the tablets.
   ```bash
   firebase functions:secrets:set ANTHROPIC_API_KEY
   ```
5. Turn on the helper's natural voice: enable the **Cloud Text-to-Speech API** at `https://console.cloud.google.com/apis/library/texttospeech.googleapis.com?project=<project-id>`. Without it, the helper uses the tablet's built-in voice.
6. Deploy everything (rules, functions, the app):
   ```bash
   npm run deploy
   ```
   Your app is now at `https://<project-id>.web.app`.

### First run

1. Open the app on your phone → **I'm a parent** → sign in with Google → **Start a new family**.
2. **Settings → ✉️ Invite a kid** for each boy: type his Gmail address. That's all: Firebase emails him a sign-in link. On his tablet he taps it (or just opens the app, taps **I'm a kid**, and signs in with that Gmail). He shows up under Kids with the name on his Google account, the same allowance as his brother, and the chores his brother has. Change any of it by tapping him. Or he can ask: **I'm a kid** → sign in with Google → type your email; you tap **Approve**. (No Google account? Use **Add a kid with a PIN instead**.)
3. **Chores → Add common chores** gives you brush teeth, eat dinner, clear plate, clean room and so on, with sensible effort levels. Edit them, or add your own with **+ New chore**. Write a clear **"What does done look like?"**: the kids see it, and the helper uses it.
4. **Settings → ✉️ Invite your partner**: type their email (and, optionally, what the kids call them). Firebase emails them a sign-in link; when they tap it, they're in as a parent. They can also sign in with Google using that email, or make a password on the invite page (Safari / iCloud Keychain saves it; "Forgot password?" emails a reset link). On iPhone, if invite links open in Chrome or the Google app, set Gmail → Settings → Default apps → Open web links in: Default browser app.
5. On each tablet: Chrome menu (⋮) → **Add to Home screen / Install app**. The first time he taps 🎤, Chrome asks for microphone permission.

Kids only see chores they're assigned to, and a kid is never left with none: a new kid gets the chores the other kids share (or every chore). If the family has no chores yet, the common starter chores (brush teeth ×2, eat dinner, clear plate, clean room) are created for them. Change any of it on the **Chores** tab.

## Day to day

- Kids: open the app, tap a chore, tap **I did it!**. Rejected chores show up under **Needs fixing** with your note and photo, plus the Chore Helper.
- Parents: the **To check** tab has a badge count. ✓ approves, ✗ opens the camera and note. **Kids** shows each kid's whole week; tap any chore to approve, reject, excuse or reset it, or to read what the helper told them. **Money** shows earnings per period and lets you mark periods paid.

## Cost of the Chore Helper

Each question is one Claude API call, with the chore details and up to 4 photos. With Claude Opus 5.5 that's typically a couple of cents. Each chore is capped at 25 questions. Tapping 🤖 again on a chore that hasn't changed replays the last opener instead of calling Claude. Spoken replies use Google Cloud Text-to-Speech, a fraction of a cent each. To trade some quality for cost, change `MODEL` in [functions/src/ai.ts](functions/src/ai.ts), for example to `claude-haiku-5-5`.

## Project layout

```
shared/      Pure TypeScript used by both app and server: dates, schedules,
             points/allowance math, chore catalog. Unit tested (npm test).
functions/   Cloud Functions: family/partner/kid accounts, syncPeriod (creates
             each period's chores), askAboutChore (the Claude-powered helper).
web/         React + Vite PWA. src/kid = kid screens, src/parent = parent screens.
firestore.rules, storage.rules   Security: kids only see and submit their own
             chores, can't approve anything, and can't touch settings.
```

## Local development

The Firebase emulators need Java 21+.

```bash
npm --prefix functions run build
echo 'ANTHROPIC_API_KEY=sk-ant-...' > functions/.secret.local   # or a fake value to skip the AI
firebase emulators:start --project demo-chores
# in another terminal, with VITE_USE_EMULATORS=true and VITE_FIREBASE_PROJECT_ID=demo-chores in web/.env:
npm run dev
```

`npm test` runs the scheduling and points tests.
