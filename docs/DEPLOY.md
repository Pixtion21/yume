# Deploying the Yume proxy to Render (free)

The proxy holds your Groq and ElevenLabs keys. Hosted in the cloud, the desktop
app keeps no provider keys at all: only a client token, in Windows Credential Manager.

## What you need

- A GitHub account (Render deploys from a GitHub repository).
- A Render account (free plan, sign in with GitHub): https://render.com
- Your keys from `apps/proxy/.env`: `GROQ_API_KEY`, `ELEVENLABS_API_KEY`,
  `ELEVENLABS_VOICE_ID`, and one client token for `DEV_CLIENT_TOKENS`.
  Use a **new** long random token for the cloud, not your local one.

## Steps

1. **Push this project to a private GitHub repository.**
   `.gitignore` already excludes `.env` and `node_modules`. Check `git status` before
   your first commit: no `.env` file may appear in it.
2. **Create the service.** In Render: *New* → *Blueprint* → pick the repository.
   Render reads `render.yaml` and creates the `yume-proxy` web service (Docker, free plan).
3. **Enter the secrets** when Render asks: `GROQ_API_KEY`, `ELEVENLABS_API_KEY`,
   `ELEVENLABS_VOICE_ID`, `DEV_CLIENT_TOKENS`. Type them into Render's form only.
4. **Wait for the first deploy**, then open `https://<your-service>.onrender.com/healthz`.
   It should show `{"ok":true,"pipeline":"live"}`.
5. **Point the app at it.** Release builds use `yume-proxy.onrender.com` automatically
   (`HOSTED_PROXY_URL` in `apps/desktop/src/shared/settings.ts`). If your service has a
   different host, change that constant before building, or enter the host in Yume's
   *Settings* → *Server address* → *Use*. Then paste the cloud client token into
   *Client token*, or build one in (next section).

## Built-in client token (no setup for users)

Release builds can carry a client token, so the installed app works with
`yume-proxy.onrender.com` straight away.

1. Put a dedicated token (16+ characters) in `apps/desktop/.env.production.local`:
   `VITE_CLIENT_TOKEN=...`. Git ignores this file; never commit it.
2. In Render → *Environment*, add the same value to `DEV_CLIENT_TOKENS`, after your own
   token and a comma: `your-token,the-app-token`. The service restarts with it.
3. Build the installer: `npm run build -w apps/desktop`.

The app uses the built-in token only with the hosted server, and only when no token is
saved in Settings. **Anyone with the installer can extract it**, so treat it as public:
everyone using it shares one rate limit (`TURNS_PER_MINUTE`), and if it's abused, remove it
from `DEV_CLIENT_TOKENS` (your own token keeps working) and build with a new one.

## Good to know

- **Free instances sleep** after ~15 minutes without traffic. The first connection after
  that takes up to a minute; the app shows "Waking the server up…" and retries on its own.
- **Limits:** 12 turns per minute and 4 connections per IP by default
  (`TURNS_PER_MINUTE`, `MAX_CONNECTIONS_PER_IP`).
- **Logs** (Render dashboard → *Logs*) contain timings and counts only, never what you say,
  and provider keys are redacted even inside error messages.
- **Rotating a key:** change it in Render → *Environment*; the service restarts with it.
- **Local development still works:** dev builds use `ws://localhost:8787/v1/session`
  automatically (the cloud proxy only accepts the installed app); run the proxy from a
  terminal as before.

## Building the image yourself (optional)

```
docker build -f apps/proxy/Dockerfile -t yume-proxy .
docker run --env-file apps/proxy/.env -e PORT=8787 -p 8787:8787 yume-proxy
```
