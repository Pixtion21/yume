<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { on, send, type ChatLine, type ConnectionState } from "../shared/events";
  import { HOTKEYS, loadSettings, normalizeProxyUrl, saveSettings, type Settings } from "../shared/settings";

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
  let proxyDraft = $state(loadSettings().proxyUrl);
  let proxyError = $state<string | null>(null);
  let autostart = $state(false);
  let settingsNote = $state<string | null>(null);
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
      on("session:listening", (s) => {
        listening = s.listening;
        handsFree = s.handsFree;
      }),
    ];
    void send("chat:sync", null); // the overlay may have started first
    invoke<boolean>("get_autostart").then((v) => (autostart = v)).catch(() => {});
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
    void send("settings:changed", settings);
  }

  function saveProxy(e: SubmitEvent) {
    e.preventDefault();
    const url = normalizeProxyUrl(proxyDraft);
    if (!url) {
      proxyError = "Enter a ws:// or wss:// address (or just the host name).";
      return;
    }
    proxyError = null;
    proxyDraft = url;
    applySettings({ proxyUrl: url });
    settingsNote = "Connecting to the new server…";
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
    "needs-token": "Needs a client token",
  };
</script>

<main>
  <header>
    <div class="who">
      <span class="dot {status}"></span>
      <div>
        <h1>Yume</h1>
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
        Paste one of the <code>DEV_CLIENT_TOKENS</code> set on your server. It's stored in Windows
        Credential Manager, not in a file.
      </p>
      <div class="row">
        <input id="token" type="password" bind:value={tokenDraft} autocomplete="off" placeholder="Token" />
        <button type="submit" disabled={tokenDraft.trim().length < 16}>Save</button>
      </div>
      {#if tokenError}<p class="err">{tokenError}</p>{/if}
    </form>
  {/if}

  {#if showSettings}
    <div class="card settings">
      <form onsubmit={saveProxy}>
        <label for="proxy">Server address</label>
        <div class="row">
          <input id="proxy" bind:value={proxyDraft} autocomplete="off" spellcheck="false" placeholder="wss://your-proxy.onrender.com" />
          <button type="submit" disabled={proxyDraft.trim() === settings.proxyUrl}>Use</button>
        </div>
        {#if proxyError}<p class="err">{proxyError}</p>{/if}
      </form>

      <label for="vol">Voice volume <span class="val">{Math.round(settings.volume * 100)}%</span></label>
      <input id="vol" type="range" min="0" max="1" step="0.05" value={settings.volume}
        oninput={(e) => applySettings({ volume: Number((e.currentTarget as HTMLInputElement).value) })} />

      <div class="grid">
        <div>
          <label for="hotkey">Push-to-talk key</label>
          <select id="hotkey" value={settings.hotkey}
            onchange={(e) => applySettings({ hotkey: (e.currentTarget as HTMLSelectElement).value })}>
            {#each HOTKEYS as k (k)}<option value={k}>{k}</option>{/each}
          </select>
        </div>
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

      <label class="check"><input type="checkbox" checked={autostart} onchange={toggleAutostart} /> Start Yume when I sign in to Windows</label>
      {#if settingsNote}<p class="hint">{settingsNote}</p>{/if}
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
      placeholder={status === "ready" ? "Talk to Yume…  (Enter to send · hold Ctrl+Shift+Space to speak)" : statusLabel[status]}
      disabled={status !== "ready"}
    ></textarea>
    <button
      type="button"
      class="mic"
      class:on={listening}
      title="Hold to talk (or hold Ctrl+Shift+Space anywhere)"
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
  .settings {
    display: grid;
    gap: 8px;
  }
  .settings .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .settings select,
  .settings input[type="range"] {
    width: 100%;
  }
  .settings .check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: normal;
  }
  .settings .val {
    float: right;
    font-weight: normal;
    color: #7a7194;
  }
  .mic {
    font-size: 18px;
    padding: 0 12px;
    background: #efeaff;
    color: #5b4a99;
    touch-action: none;
  }
  .mic.on {
    background: #7f6ad8;
    color: #fff;
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse {
    50% { box-shadow: 0 0 0 6px rgba(127, 106, 216, 0.25); }
  }
  :global(html, body) {
    margin: 0;
    height: 100%;
    font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    background: #f6f3fd;
    color: #2d2742;
  }
  :global(#app) { height: 100%; }
  main { display: flex; flex-direction: column; height: 100%; }
  header {
    display: flex; justify-content: space-between; align-items: center;
    padding: 14px 18px; border-bottom: 1px solid #e6e0f5; background: #fff;
  }
  .who { display: flex; gap: 12px; align-items: center; }
  h1 { font-size: 16px; margin: 0; font-weight: 600; }
  header p { margin: 2px 0 0; font-size: 12px; color: #7a7290; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #f2b84b; }
  .dot.ready { background: #6cc890; }
  .dot.offline, .dot.needs-token { background: #e06c75; }
  .card { margin: 12px 16px 0; padding: 12px 14px; background: #fff; border: 1px solid #e6e0f5; border-radius: 12px; }
  .card label { font-weight: 600; font-size: 13px; }
  .hint { font-size: 12px; color: #7a7290; margin: 4px 0 10px; }
  .row { display: flex; gap: 8px; }
  .row input { flex: 1; }
  .err { color: #c0392b; font-size: 12px; margin: 6px 0 0; }
  .log { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
  .empty { color: #9a93ad; text-align: center; margin-top: 40%; font-size: 14px; }
  .msg { max-width: 82%; padding: 9px 13px; border-radius: 16px; line-height: 1.45; font-size: 14px; }
  .msg p { margin: 0; white-space: pre-wrap; }
  .msg small { display: block; margin-top: 4px; font-size: 11px; color: #9a93ad; }
  .user { align-self: flex-end; background: #7c66c9; color: #fff; border-bottom-right-radius: 5px; }
  .assistant { align-self: flex-start; background: #fff; border: 1px solid #e6e0f5; border-bottom-left-radius: 5px; }
  .assistant.error p { color: #a0546b; }
  .assistant.streaming p { color: #5d5577; }
  .composer { display: flex; gap: 8px; padding: 12px 16px 16px; border-top: 1px solid #e6e0f5; background: #fff; }
  textarea {
    flex: 1; resize: none; border: 1px solid #ddd5f0; border-radius: 12px; padding: 9px 12px;
    font: inherit; font-size: 14px; background: #fbfaff; color: inherit;
  }
  textarea:focus, input:focus { outline: 2px solid #b6a6ec; outline-offset: 0; }
  input { border: 1px solid #ddd5f0; border-radius: 8px; padding: 7px 10px; font: inherit; }
  button {
    border: 0; border-radius: 12px; padding: 0 18px; font: inherit; font-weight: 600;
    background: #7c66c9; color: #fff; cursor: pointer;
  }
  button:disabled { background: #cfc6ea; cursor: default; }
  button.stop { background: #e9e3f8; color: #5b4a99; }
  button.ghost { background: transparent; color: #6a5aa6; padding: 6px 10px; }
  .card button { padding: 7px 14px; border-radius: 8px; }
</style>
