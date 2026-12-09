import {
  decodeAudioFrame,
  encodeAudioFrame,
  FRAME_MIC,
  type ClientMessageInput,
  type HistoryMessage,
  type MoodInput,
  type ServerMessage,
} from "@whisper/protocol";

export interface SessionHandlers {
  onState(state: "connecting" | "ready" | "offline" | "needs-token", detail?: string): void;
  onMessage(msg: ServerMessage): void;
  onAudio(turnId: number, seq: number, pcm: Uint8Array): void;
}

const CLIENT_VERSION = "yume-desktop/0.1.0";
const UNAUTHORIZED = 4003;

/**
 * WebSocket client for the proxy: hello/auth handshake, reconnect with backoff,
 * and binary audio frame decoding. Turn ids increase for the lifetime of the app.
 */
export class ProxySession {
  private ws: WebSocket | null = null;
  private ready = false;
  private retryMs = 1_000;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private nextTurnId = 1;
  private stopped = false;
  private everReady = false;

  constructor(
    private url: string,
    private readonly getToken: () => Promise<string | null>,
    private readonly h: SessionHandlers,
  ) {}

  /** Point at a different proxy; reconnects if the URL changed. */
  setUrl(url: string): void {
    if (url === this.url) return;
    this.url = url;
    this.retryMs = 1_000;
    void this.connect();
  }

  get isReady(): boolean {
    return this.ready;
  }

  async connect(): Promise<void> {
    clearTimeout(this.retryTimer);
    this.stopped = false;
    this.ws?.close(1000);
    this.ready = false;

    if (!this.url) {
      this.h.onState("needs-token", "Add your server address and client token in Settings.");
      return;
    }
    const token = await this.getToken();
    if (!token) {
      this.h.onState("needs-token");
      return;
    }

    this.h.onState("connecting");
    const ws = new WebSocket(this.url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    ws.onopen = () => this.sendRaw({ type: "hello", token, clientVersion: CLIENT_VERSION });

    ws.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) {
        try {
          const f = decodeAudioFrame(new Uint8Array(e.data));
          this.h.onAudio(f.turnId, f.seq, f.pcm);
        } catch {
          /* ignore malformed frame */
        }
        return;
      }
      let msg: ServerMessage;
      try {
        msg = JSON.parse(e.data as string) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === "ready") {
        this.ready = true;
        this.everReady = true;
        this.retryMs = 1_000;
        this.h.onState("ready");
      }
      this.h.onMessage(msg);
    };

    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ready = false;
      this.ws = null;
      if (e.code === UNAUTHORIZED) {
        this.h.onState("needs-token", "The proxy rejected this token.");
        return;
      }
      if (this.stopped) return;
      // Free cloud hosts sleep when idle; the first connection can take ~30-60 s to wake them.
      this.h.onState("offline", this.everReady ? `Reconnecting in ${Math.round(this.retryMs / 1000)}s…` : "Waking the server up… (can take up to a minute)");
      this.retryTimer = setTimeout(() => void this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 15_000);
    };
  }

  /** Returns the new turn id, or null when not connected. */
  say(text: string, history: HistoryMessage[], mood?: MoodInput): number | null {
    if (!this.ready) return null;
    const turnId = this.nextTurnId++;
    this.sendRaw({ type: "user_message", turnId, text, history, mood });
    return turnId;
  }

  /** Reserve a turn id for a spoken message; mic frames and voice_end use it. */
  startVoice(): number | null {
    if (!this.ready) return null;
    return this.nextTurnId++;
  }

  sendMic(turnId: number, seq: number, pcm16: Uint8Array): void {
    if (this.ready && this.ws?.readyState === WebSocket.OPEN) this.ws.send(encodeAudioFrame(turnId, seq, pcm16, FRAME_MIC));
  }

  voiceEnd(turnId: number, history: HistoryMessage[], mood?: MoodInput): void {
    if (this.ready) this.sendRaw({ type: "voice_end", turnId, history, mood });
  }

  cancel(turnId: number): void {
    if (this.ready) this.sendRaw({ type: "cancel", turnId });
  }

  close(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.ws?.close(1000);
  }

  private sendRaw(msg: ClientMessageInput): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
