<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { on, send, type ChatLine, type ConnectionState } from "../shared/events";
  import { BUILT_IN_CLIENT_TOKEN, DEFAULT_PROXY_URL, HOSTED_PROXY_URL, HOTKEYS, loadSettings, normalizeProxyUrl, saveSettings, type Settings } from "../shared/settings";
  import { applyTheme } from "../shared/theme";
  import { MOBILE } from "../shared/platform";
  import { MOOD_LABEL, type MoodName } from "../shared/mood";

  let lines = $state<ChatLine[]>([]);
  let status = $state<ConnectionState>("connecting");
  let statusDetail = $state<string | undefined>();
  let speaking = $state(false);
  let listening = $state(false);
  let handsFree = $state(false);
  let micHeld = false;
  let draft = $state("");
  let tokenDraft = $state("");
  let tokenError = $state<string | null>(null);
  let showSettings = $state(false);
  let settings = $state<Settings>(loadSettings());
  /** Empty while the built-in server is in use. */
  let proxyDraft = $state(loadSettings().proxyUrl === DEFAULT_PROXY_URL ? "" : loadSettings().proxyUrl);
  let proxyError = $state<string | null>(null);
  let autostart = $state(false);
  let settingsNote = $state<string | null>(null);
  /** Phones have no tray menu, so hands-free is switched on here. */
  let handsFreeOn = $state(false);
  let mood = $state<{ name: MoodName; intensity: number }>({ name: "calm", intensity: 0 });
  const device = MOBILE ? "phone" : "PC";
  applyTheme(loadSettings().theme); // before first paint, to avoid a light flash
  let list: HTMLElement | undefined = $state();

  const busy = $derived(speaking || lines.some((l) => l.status === "streaming"));
  const needsToken = $derived(status === "needs-token");

  onMount(() => {
    const unlisten = [
      on("session:status", (s) => {
        status = s.state;
        statusDetail = s.detail;
      }),
      on("session:transcript", (t) => {
        lines = t.lines;
        void scrollDown();
      }),
      on("session:line", (line) => {
        const i = lines.findIndex((l) => l.turnId === line.turnId && l.role === line.role);
        if (i >= 0) lines[i] = line;
        else lines.push(line);
        void scrollDown();
      }),
      on("session:speaking", (s) => (speaking = s.speaking)),
      on("session:mood", (m) => (mood = m)),
      on("session:listening", (s) => {
        listening = s.listening;
        handsFree = s.handsFree;
      }),
    ];
    void send("chat:sync", null); // the overlay may have started first
    if (!MOBILE) invoke<boolean>("get_autostart").then((v) => (autostart = v)).catch(() => {});
    return () => unlisten.forEach((u) => void u.then((f) => f()));
  });

  async function scrollDown() {
    await tick();
    list?.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    void send("chat:send", { text });
    draft = "";
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      (e.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
    } else if (e.key === "Escape" && busy) {
      void send("chat:stop", null);
    }
  }

  function micDown(e: PointerEvent) {
    if (status !== "ready") return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    micHeld = true;
    void send("chat:ptt", true);
  }

  function micUp() {
    if (!micHeld) return;
    micHeld = false;
    void send("chat:ptt", false);
  }

  function applySettings(patch: Partial<Settings>) {
    settings = saveSettings({ ...settings, ...patch });
    applyTheme(settings.theme);
    void send("settings:changed", settings);
  }

  function saveProxy(e: SubmitEvent) {
    e.preventDefault();
    // An empty field means "use the built-in server".
    const url = proxyDraft.trim() ? normalizeProxyUrl(proxyDraft) : DEFAULT_PROXY_URL;
    if (!url) {
      proxyError = "Enter a ws:// or wss:// address (or just the host name).";
      return;
    }
    proxyError = null;
    proxyDraft = url === DEFAULT_PROXY_URL ? "" : url;
    applySettings({ proxyUrl: url });
    settingsNote = "Connecting to the new server…";
  }

  function toggleHandsFree(e: Event) {
    handsFreeOn = (e.currentTarget as HTMLInputElement).checked;
    void send("tray:handsfree", handsFreeOn);
  }

  async function toggleAutostart(e: Event) {
    const enabled = (e.currentTarget as HTMLInputElement).checked;
    try {
      await invoke("set_autostart", { enabled });
      autostart = enabled;
    } catch (err) {
      settingsNote = `Couldn't change start-up setting: ${String(err)}`;
      autostart = !enabled;
    }
  }

  async function saveToken(e: SubmitEvent) {
    e.preventDefault();
    tokenError = null;
    try {
      await invoke("set_client_token", { token: tokenDraft });
      tokenDraft = "";
      showSettings = false;
      await send("chat:token-changed", null);
    } catch (err) {
      tokenError = String(err);
    }
  }

  const statusLabel: Record<ConnectionState, string> = {
    connecting: "Connecting…",
    ready: "Here with you",
    offline: "Offline",
    "needs-token": "Needs setting up",
  };
</script>

<main>
  <header>
    <div class="who">
      <span class="dot {status}"></span>
      <div>
        <h1>
          Yume
          {#if mood.name !== "calm"}
            <span
              class="mood {mood.name}"
              style:opacity={0.55 + mood.intensity * 0.45}
              title="Yume's mood. It fades back to calm over time."
            ><span class="mood-dot" aria-hidden="true"></span>{MOOD_LABEL[mood.name]}</span>
          {/if}
        </h1>
        <p>{listening ? "Listening…" : speaking ? "Speaking…" : handsFree && status === "ready" ? "Listening for your voice" : statusLabel[status]}{statusDetail && status !== "ready" ? ` · ${statusDetail}` : ""}</p>
      </div>
    </div>
    <button class="ghost" onclick={() => (showSettings = !showSettings)} aria-expanded={showSettings}>
      {showSettings ? "Close" : "Settings"}
    </button>
  </header>

  {#if needsToken || showSettings}
    <form class="card" onsubmit={saveToken}>
      <label for="token">Client token</label>
      <p class="hint">
        {#if BUILT_IN_CLIENT_TOKEN && settings.proxyUrl === HOSTED_PROXY_URL && !needsToken}
          Optional: Yume's server already works without one. Paste a token only if you were given
          your own.
        {:else}
          Paste one of the <code>DEV_CLIENT_TOKENS</code> set on your server.
        {/if}
        {MOBILE ? "It's kept in Yume's private storage on this phone." : "It's stored in Windows Credential Manager, not in a file."}
      </p>
      <div class="row">
        <input id="token" type="password" bind:value={tokenDraft} autocomplete="off" placeholder="Token" />
        <button type="submit" disabled={tokenDraft.trim().length < 16}>Save</button>
      </div>
      {#if tokenError}<p class="err">{tokenError}</p>{/if}
    </form>
  {/if}

  {#if showSettings || needsToken}
    <div class="card settings">
      <form onsubmit={saveProxy}>
        <label for="proxy">Server address</label>
        <div class="row">
          <input id="proxy" bind:value={proxyDraft} autocomplete="off" spellcheck="false" placeholder="Built-in server" />
          <button type="submit" disabled={(proxyDraft.trim() || DEFAULT_PROXY_URL) === settings.proxyUrl}>Use</button>
        </div>
        {#if settings.proxyUrl !== DEFAULT_PROXY_URL}
          <p class="hint">Using your own server. Clear the field and press Use to go back to Yume's server.</p>
        {/if}
        {#if proxyError}<p class="err">{proxyError}</p>{/if}
      </form>

      <label for="vol">Voice volume <span class="val">{Math.round(settings.volume * 100)}%</span></label>
      <input id="vol" type="range" min="0" max="1" step="0.05" value={settings.volume}
        oninput={(e) => applySettings({ volume: Number((e.currentTarget as HTMLInputElement).value) })} />

      <div class="grid" class:single={MOBILE}>
        {#if !MOBILE}
          <div>
            <label for="hotkey">Push-to-talk key</label>
            <select id="hotkey" value={settings.hotkey}
              onchange={(e) => applySettings({ hotkey: (e.currentTarget as HTMLSelectElement).value })}>
              {#each HOTKEYS as k (k)}<option value={k}>{k}</option>{/each}
            </select>
          </div>
        {/if}
        <div>
          <label for="sens">Hands-free sensitivity</label>
          <select id="sens" value={settings.sensitivity}
            onchange={(e) => applySettings({ sensitivity: (e.currentTarget as HTMLSelectElement).value as Settings["sensitivity"] })}>
            <option value="low">Low (noisy room)</option>
            <option value="medium">Medium</option>
            <option value="high">High (quiet room)</option>
          </select>
        </div>
      </div>

      <div>
        <label for="theme">Theme</label>
        <select id="theme" value={settings.theme}
          onchange={(e) => applySettings({ theme: (e.currentTarget as HTMLSelectElement).value as Settings["theme"] })}>
          <option value="system">{MOBILE ? "Match phone" : "Match Windows"}</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </div>

      {#if MOBILE}
        <label class="check"><input type="checkbox" checked={handsFreeOn} onchange={toggleHandsFree} /> Hands-free: listen for my voice while the app is open</label>
      {:else}
        <label class="check"><input type="checkbox" checked={autostart} onchange={toggleAutostart} /> Start Yume when I sign in to Windows</label>
      {/if}
      {#if settingsNote}<p class="hint">{settingsNote}</p>{/if}
      <p class="credits">
        Avatar: original Yume artwork.<br />
        Voice: generated by ElevenLabs (elevenlabs.io), Eleven Flash v2.5 text-to-speech model.<br />
        Replies &amp; speech recognition: Groq (gpt-oss-120b and Whisper large-v3-turbo).
      </p>
      <details class="privacy">
        <summary>Privacy policy</summary>
        <p>
          <strong>What leaves this {device}.</strong> Your typed messages, your voice (only while
          push-to-talk is held, or after hands-free mode hears you speak) and the recent
          conversation go to Yume's server (run by Yume's developer and hosted on Render), or to
          your own server if you set one above.
        </p>
        <p>
          <strong>Who processes it.</strong> The server sends your words to Groq to understand
          your speech and write a reply, and sends Yume's reply text to ElevenLabs to turn it into
          her voice. Their privacy policies apply: groq.com/privacy-policy and
          elevenlabs.io/privacy-policy.
        </p>
        <p>
          <strong>What is kept.</strong> On this {device}: your settings, and the client token
          {MOBILE ? "in Yume's private app storage" : "in Windows Credential Manager"}. Conversations stay in memory and are gone when you quit. The server
          logs timings and sizes, never what was said.
        </p>
        <p>
          Yume is not for children under 13. The full policy is in PRIVACY.md, which comes with
          the app's source code.
        </p>
      </details>
    </div>
  {/if}

  <section bind:this={list} class="log" aria-live="polite">
    {#if lines.length === 0}
      <p class="empty">Say hello whenever you're ready.</p>
    {/if}
    {#each lines as line (`${line.turnId}-${line.role}`)}
      <div class="msg {line.role} {line.status ?? ''}">
        <p>{line.text || (line.status === "listening" ? "🎙 listening…" : line.status === "transcribing" ? "🎙 …" : line.status === "streaming" ? "…" : "")}</p>
        {#if line.role === "assistant" && line.status && line.status !== "streaming"}
          <small>
            {#if line.status === "cancelled"}stopped{:else if line.status === "error"}error{/if}
            {#if line.ttfaMs !== undefined}voice in {line.ttfaMs} ms{/if}
          </small>
        {/if}
      </div>
    {/each}
  </section>

  <form class="composer" onsubmit={submit}>
    <textarea
      bind:value={draft}
      onkeydown={onKey}
      rows="2"
      placeholder={status !== "ready" ? statusLabel[status] : MOBILE ? "Talk to Yume…  (hold 🎙 to speak)" : `Talk to Yume…  (Enter to send · hold ${settings.hotkey} to speak)`}
      disabled={status !== "ready"}
    ></textarea>
    <button
      type="button"
      class="mic"
      class:on={listening}
      title={MOBILE ? "Hold to talk" : `Hold to talk (or hold ${settings.hotkey} anywhere)`}
      aria-label="Hold to talk"
      disabled={status !== "ready"}
      onpointerdown={micDown}
      onpointerup={micUp}
      onpointercancel={micUp}
    >🎙</button>
    {#if busy}
      <button type="button" class="stop" onclick={() => void send("chat:stop", null)}>Stop</button>
    {:else}
      <button type="submit" disabled={status !== "ready" || !draft.trim()}>Send</button>
    {/if}
  </form>
</main>

<style>
  /* Theme: light by default; dark when <html data-theme="dark">. */
  :global(:root) {
    --bg: #f6f3fd;
    --surface: #ffffff;
    --surface-2: #fbfaff;
    --border: #e6e0f5;
    --input-border: #ddd5f0;
    --text: #2d2742;
    --muted: #7a7290;
    --faint: #9a93ad;
    --accent: #7c66c9;
    --accent-strong: #7f6ad8;
    --accent-soft: #efeaff;
    --accent-soft-text: #5b4a99;
    --ghost-text: #6a5aa6;
    --disabled: #cfc6ea;
    --focus: #b6a6ec;
    --err: #c0392b;
    --err-soft: #a0546b;
    --streaming: #5d5577;
    color-scheme: light;
  }
  :global(:root[data-theme="dark"]) {
    --bg: #15131d;
    --surface: #1e1b29;
    --surface-2: #232031;
    --border: #312c44;
    --input-border: #3a3452;
    --text: #e9e5f5;
    --muted: #a49cbd;
    --faint: #7d7596;
    --accent: #8f7ae0;
    --accent-strong: #9a86ea;
    --accent-soft: #2c2642;
    --accent-soft-text: #cbbffa;
    --ghost-text: #b9aaf2;
    --disabled: #3d3757;
    --focus: #7f6ad8;
    --err: #ff8a80;
    --err-soft: #e5a0b5;
    --streaming: #b6aed0;
    color-scheme: dark;
  }

  .settings { display: grid; gap: 8px; overflow-y: auto; min-height: 0; flex-shrink: 1; }
  .settings .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .settings .grid.single { grid-template-columns: 1fr; }
  .settings select,
  .settings input[type="range"] { width: 100%; }
  .settings .check { display: flex; align-items: center; gap: 8px; font-weight: normal; }
  .settings .val { float: right; font-weight: normal; color: var(--muted); }
  select {
    border: 1px solid var(--input-border); border-radius: 8px; padding: 6px 8px; font: inherit;
    background: var(--surface-2); color: var(--text);
  }
  .mic { font-size: 18px; padding: 0 12px; background: var(--accent-soft); color: var(--accent-soft-text); touch-action: none; }
  .mic.on { background: var(--accent-strong); color: #fff; animation: pulse 1.2s ease-in-out infinite; }
  @keyframes pulse {
    50% { box-shadow: 0 0 0 6px rgba(127, 106, 216, 0.25); }
  }
  :global(html, body) {
    margin: 0;
    height: 100%;
    font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    background: var(--bg);
    color: var(--text);
  }
  :global(#app) { height: 100%; }
  main { display: flex; flex-direction: column; height: 100%; }
  header {
    display: flex; justify-content: space-between; align-items: center;
    padding: 14px 18px; border-bottom: 1px solid var(--border); background: var(--surface);
  }
  .who { display: flex; gap: 12px; align-items: center; }
  h1 { font-size: 16px; margin: 0; font-weight: 600; }
  header p { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
  h1 { display: flex; align-items: center; gap: 8px; }
  .mood {
    display: inline-flex; align-items: center; gap: 5px;
    font-size: 11px; font-weight: 600; line-height: 1;
    padding: 3px 8px 3px 6px; border-radius: 999px;
    background: color-mix(in srgb, var(--mood) 16%, transparent); color: var(--mood);
    transition: opacity 1s ease;
  }
  .mood-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--mood); }
  .mood.happy { --mood: #d98a1f; }
  .mood.excited { --mood: #d9558f; }
  .mood.sad { --mood: #4f7fc9; }
  .mood.sleepy { --mood: #7d74b8; }
  .mood.shy { --mood: #d1637a; }
  .mood.worried { --mood: #3f9a8f; }
  :global(:root[data-theme="dark"]) .mood.happy { --mood: #f2b75a; }
  :global(:root[data-theme="dark"]) .mood.excited { --mood: #f08ab6; }
  :global(:root[data-theme="dark"]) .mood.sad { --mood: #8fb3ee; }
  :global(:root[data-theme="dark"]) .mood.sleepy { --mood: #b2a9e6; }
  :global(:root[data-theme="dark"]) .mood.shy { --mood: #f09aab; }
  :global(:root[data-theme="dark"]) .mood.worried { --mood: #7fd0c4; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #f2b84b; }
  .dot.ready { background: #6cc890; }
  .dot.offline, .dot.needs-token { background: #e06c75; }
  .card { margin: 12px 16px 0; padding: 12px 14px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
  .card label { font-weight: 600; font-size: 13px; }
  .hint { font-size: 12px; color: var(--muted); margin: 4px 0 10px; }
  .row { display: flex; gap: 8px; }
  .row input { flex: 1; }
  .err { color: var(--err); font-size: 12px; margin: 6px 0 0; }
  .log { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
  .empty { color: var(--faint); text-align: center; margin-top: 40%; font-size: 14px; }
  .msg { max-width: 82%; padding: 9px 13px; border-radius: 16px; line-height: 1.45; font-size: 14px; }
  .msg p { margin: 0; white-space: pre-wrap; }
  .msg small { display: block; margin-top: 4px; font-size: 11px; color: var(--faint); }
  .user { align-self: flex-end; background: var(--accent); color: #fff; border-bottom-right-radius: 5px; }
  .assistant { align-self: flex-start; background: var(--surface); border: 1px solid var(--border); border-bottom-left-radius: 5px; }
  .assistant.error p { color: var(--err-soft); }
  .assistant.streaming p { color: var(--streaming); }
  .composer { display: flex; gap: 8px; padding: 12px 16px 16px; border-top: 1px solid var(--border); background: var(--surface); }
  textarea {
    flex: 1; resize: none; border: 1px solid var(--input-border); border-radius: 12px; padding: 9px 12px;
    font: inherit; font-size: 14px; background: var(--surface-2); color: inherit;
  }
  textarea::placeholder, input::placeholder { color: var(--faint); }
  textarea:focus, input:focus, select:focus { outline: 2px solid var(--focus); outline-offset: 0; }
  input { border: 1px solid var(--input-border); border-radius: 8px; padding: 7px 10px; font: inherit; background: var(--surface-2); color: var(--text); }
  input[type="range"], input[type="checkbox"] { accent-color: var(--accent); padding: 0; border: 0; background: none; }
  code { background: var(--accent-soft); color: var(--accent-soft-text); padding: 0 4px; border-radius: 4px; }
  button {
    border: 0; border-radius: 12px; padding: 0 18px; font: inherit; font-weight: 600;
    background: var(--accent); color: #fff; cursor: pointer;
  }
  button:disabled { background: var(--disabled); cursor: default; }
  button.stop { background: var(--accent-soft); color: var(--accent-soft-text); }
  button.ghost { background: transparent; color: var(--ghost-text); padding: 6px 10px; }
  .card button { padding: 7px 14px; border-radius: 8px; }
  .credits { font-size: 11px; color: var(--faint); margin: 6px 0 0; line-height: 1.4; }
  .privacy { font-size: 12px; color: var(--muted); margin-top: 8px; line-height: 1.45; }
  .privacy summary { cursor: pointer; color: var(--ghost-text); font-weight: 600; }
  .privacy p { margin: 6px 0; user-select: text; }
</style>
