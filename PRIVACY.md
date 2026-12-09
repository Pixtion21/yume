# Yume Privacy Policy

_Effective December 8, 2026_

Yume is a companion app for Windows and Android. This policy explains what information the app
handles, where it goes, and what is kept. In short: Yume only sends what you say to it, only
to Yume's server (or your own, if you choose one), and does not keep your conversations.

## Who runs what

The app talks to a **Yume server** (also called the proxy), which holds the Groq and
ElevenLabs accounts that power Yume's replies and voice:

- **By default**, Yume's own server at `yume-proxy.onrender.com`, run by Yume's developer
  and hosted on [Render](https://render.com).
- **Optionally**, a server you run yourself (see [docs/DEPLOY.md](docs/DEPLOY.md)) and enter
  in Settings. Whoever runs that server is responsible for it.

Both run the same software, so this policy describes either one.

## What the app collects

- **Messages you type** to Yume.
- **Your voice,** recorded through your microphone only while you hold the push-to-talk key,
  or in hands-free mode after the app detects that you are speaking. Listening for speech in
  hands-free mode happens on your PC; silence and background sound are not sent.
- **Recent conversation history** (up to the last 20 messages), so replies make sense in context.
- **Technical details** needed to connect: the app version and a client token that lets the
  server know you are allowed to use it.

Yume does not collect your name, email address, contacts, files, location, or advertising
identifiers. It contains no analytics, tracking or advertising.

## Where it goes and why

1. The app sends your messages, voice recordings and recent conversation to the **Yume
   server**, over an encrypted connection (wss://). Yume's own server always uses one; a
   server you set yourself uses one if its address starts with wss://.
2. The server sends:
   - your voice recordings to **Groq** to turn them into text (Whisper speech recognition);
   - your messages and recent conversation to **Groq** to write Yume's reply (or to
     **Anthropic**, if the server is set up to use Claude instead);
   - Yume's reply text to **ElevenLabs** to turn it into her voice. ElevenLabs receives
     Yume's words only, never your voice.
3. The server streams the reply text and voice back to the app.

These providers process the data under their own privacy policies and terms:

- Groq: https://groq.com/privacy-policy
- ElevenLabs: https://elevenlabs.io/privacy-policy
- Anthropic (only if used): https://www.anthropic.com/legal/privacy

Your information is used only to hold the conversation. It is not sold, and it is not used
for advertising.

## What is kept, and for how long

- **On your device:** your settings (server address, volume, hotkey, theme and similar) in the
  app's local storage, and any client token you enter: in Windows Credential Manager on a PC,
  or in the app's private storage on Android (other apps can't read it). Conversations are
  held in memory only and are gone when you quit Yume.
- **On the Yume server:** nothing about the content of your conversations. Its logs record
  events such as connection times, how long speech recognition took and how much audio was
  processed, and error messages. API keys are removed from logs. The server also keeps your
  IP address in memory to limit how many connections one address can open. The company
  hosting the server (Render, for Yume's own server) may keep its own access logs.
- **At Groq, ElevenLabs and Anthropic:** as described in their policies linked above.

## Your choices

- Use typing only, and leave push-to-talk and hands-free mode off, if you don't want to
  send your voice.
- Quit Yume to erase the conversation from memory.
- Delete the client token in Windows Credential Manager (Windows Credentials, entry
  `dev.whisper.yume`). Settings are kept in `%LOCALAPPDATA%\dev.whisper.yume`; deleting that
  folder resets them. On Android, **Settings → Apps → Yume → Storage → Clear storage** removes
  both the token and the settings, and uninstalling Yume removes everything it stored.
- Ask Yume's developer (or whoever runs your own server) about data its host keeps.

## Children

Yume is not intended for children under 13, and it does not knowingly collect information
from them.

## Security

The app never holds Groq, ElevenLabs or Anthropic API keys; they stay on the server. A
client token you enter is kept in Windows Credential Manager (or Android's private app
storage) rather than in a shared file; release
builds also carry a shared token that only works with Yume's own server. No method of
sending data over the internet is completely secure, so avoid telling Yume anything you
would not want a third-party service to process.

## If you run a Yume server for other people

You are responsible for their data under the laws that apply to you. Share this policy with
them, and add your own contact details and anything your hosting setup changes.

## Changes

If this policy changes, the new version will be published with the app's source code, with
a new effective date at the top.

## Contact

For questions about the app or Yume's own server, contact Yume's developer through the
project's repository. For a server someone else runs, contact the person who runs it.
