# Yume Privacy Policy

_Effective December 6, 2026_

Yume is a desktop companion app for Windows. This policy explains what information the app
handles, where it goes, and what is kept. In short: Yume only sends what you say to it, only
to the server you choose, and does not keep your conversations.

## Who runs what

Yume has no central server run by its authors. The app talks to a **Yume server** (also
called the proxy) that someone runs with their own Groq and ElevenLabs accounts: you, or a
person who gave you a server address and client token. Whoever runs that server is
responsible for it. This policy describes how the software behaves when used as shipped.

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
   server** set in Settings, over an encrypted connection (wss://) when the address uses it.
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

- **On your PC:** your settings (server address, volume, hotkey, theme and similar) in the
  app's local storage, and the client token in Windows Credential Manager. Conversations are
  held in memory only and are gone when you quit Yume.
- **On the Yume server:** nothing about the content of your conversations. Its logs record
  events such as connection times, how long speech recognition took and how much audio was
  processed, and error messages. API keys are removed from logs. The server also keeps your
  IP address in memory to limit how many connections one address can open. The company
  hosting the server (for example Render) may keep its own access logs.
- **At Groq, ElevenLabs and Anthropic:** as described in their policies linked above.

## Your choices

- Use typing only, and leave push-to-talk and hands-free mode off, if you don't want to
  send your voice.
- Quit Yume to erase the conversation from memory.
- Delete the client token in Windows Credential Manager (Windows Credentials, entry
  `dev.whisper.yume`). Settings are kept in `%LOCALAPPDATA%\dev.whisper.yume`; deleting that
  folder resets them.
- Ask whoever runs your Yume server about any data its hosting provider keeps.

## Children

Yume is not intended for children under 13, and it does not knowingly collect information
from them.

## Security

The app never holds Groq, ElevenLabs or Anthropic API keys; they stay on the server. The
client token is kept in Windows Credential Manager rather than in a file. No method of
sending data over the internet is completely secure, so avoid telling Yume anything you
would not want a third-party service to process.

## If you run a Yume server for other people

You are responsible for their data under the laws that apply to you. Share this policy with
them, and add your own contact details and anything your hosting setup changes.

## Changes

If this policy changes, the new version will be published with the app's source code, with
a new effective date at the top.

## Contact

For questions about the app, contact the project maintainer through the project's
repository. For questions about a particular Yume server, contact the person who runs it.
