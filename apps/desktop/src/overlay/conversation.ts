import { invoke } from "@tauri-apps/api/core";
import { AUDIO_SAMPLE_RATE, type HistoryMessage, type ServerMessage } from "@whisper/protocol";
import { VoicePlayer } from "../audio/engine";
import { ProxySession } from "../net/session";
import { on, send, type ChatLine, type ConnectionState } from "../shared/events";
import { SpeechTimeline } from "./speech-timeline";
import { VoiceInput } from "../voice/voice-input";
import { loadSettings, pickClientToken, SENSITIVITY_RATIO, type Settings } from "../shared/settings";
import { MOBILE } from "../shared/platform";
import { decay, isMood, loadMood, moodInput, saveMood, setMood, type MoodName, type MoodState } from "../shared/mood";

const HISTORY_LINES = 20;

/**
 * Owns one conversation: proxy session + voice player + transcript.
 * Lives in the overlay window; the chat window drives it through events.
 */
export class Conversation {
  private lines: ChatLine[] = [];
  private currentTurn: number | null = null;
  private sentAt = new Map<number, number>();
  private state: ConnectionState = "connecting";
  private stateDetail: string | undefined;
  private speaking = false;
  private moodState: MoodState = loadMood(Date.now());
  /** Last mood broadcast, to skip no-op updates while it fades. */
  private moodSent = "";
  readonly session: ProxySession;
  voice!: VoiceInput;
  /** Timing for the reply currently being heard (visemes + expressions). */
  timeline = new SpeechTimeline(AUDIO_SAMPLE_RATE);

  private constructor(readonly player: VoicePlayer) {
    const getToken = async () => pickClientToken(await invoke<string | null>("get_client_token"), loadSettings().proxyUrl);
    this.session = new ProxySession(loadSettings().proxyUrl, getToken, {
      onState: (state, detail) => this.setState(state, detail),
      onMessage: (msg) => this.onMessage(msg),
      onAudio: (turnId, seq, pcm) => {
        if (turnId !== this.currentTurn) return;
        this.timeline.audio(seq, pcm.byteLength);
        this.player.push(pcm);
      },
    });
    player.onEvent((e) => {
      if (e === "playing") {
        const t = this.currentTurn;
        const sent = t !== null ? this.sentAt.get(t) : undefined;
        if (t !== null && sent !== undefined) {
          this.sentAt.delete(t);
          this.patchLine(t, { ttfaMs: Math.round(performance.now() - sent + this.player.outputLatency * 1000) });
        }
        this.setSpeaking(true);
      } else if (e === "drained" || e === "stopped") {
        this.setSpeaking(false);
        // She finished the reply: a mood change the audio clock never reached still happened.
        if (e === "drained") for (const name of this.timeline.flushExpressions()) this.applyTimed(name);
      }
    });
  }

  static async start(): Promise<Conversation> {
    const player = await VoicePlayer.create(AUDIO_SAMPLE_RATE);
    const c = new Conversation(player);

    await on("chat:send", ({ text }) => c.say(text));
    await on("chat:stop", () => c.stop());
    await on("chat:sync", () => c.broadcastAll());
    await on("chat:token-changed", () => void c.session.connect());
    await on("tray:mute", (muted) => player.setMuted(muted));

    const voice = new VoiceInput(c);
    voice.onError = (message) => c.addLine({ turnId: -Date.now(), role: "assistant", text: message, status: "error" });
    c.voice = voice;
    const ptt = (down: boolean) => void (down ? voice.pttDown() : voice.pttUp());
    await on("ptt", ptt);
    await on("chat:ptt", ptt);
    await on("tray:handsfree", (enabled) => void voice.setHandsFree(enabled));

    const apply = (s: Settings) => {
      player.setVolume(s.volume);
      voice.setSensitivityRatio(SENSITIVITY_RATIO[s.sensitivity]);
      c.session.setUrl(s.proxyUrl);
      if (!MOBILE) invoke("set_ptt_hotkey", { hotkey: s.hotkey }).catch((e: unknown) =>
        c.addLine({ turnId: -Date.now(), role: "assistant", text: String(e), status: "error" }),
      );
    };
    apply(loadSettings());
    await on("settings:changed", apply);

    c.broadcastMood();
    // Fade over time; re-check once a minute.
    setInterval(() => c.refreshMood(), 60_000);

    await c.session.connect();
    return c;
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  say(raw: string): void {
    const text = raw.trim();
    if (!text) return;
    this.stop(); // barge-in: a new message interrupts the old reply (or its still-playing tail)

    const history = this.history();
    const turnId = this.session.say(text, history, moodInput(this.mood));
    if (turnId === null) {
      this.addLine({ turnId: -Date.now(), role: "assistant", text: "I can't reach the proxy right now.", status: "error" });
      return;
    }
    this.currentTurn = turnId;
    this.timeline = new SpeechTimeline(AUDIO_SAMPLE_RATE);
    this.sentAt.set(turnId, performance.now());
    this.addLine({ turnId, role: "user", text });
    this.addLine({ turnId, role: "assistant", text: "", status: "streaming" });
  }

  // ---------- voice turns ----------

  /** Start a spoken message: interrupts her, reserves a turn. Returns the turn id or null if offline. */
  beginVoice(): number | null {
    this.stop();
    const turnId = this.session.startVoice();
    if (turnId === null) return null;
    this.currentTurn = turnId;
    this.timeline = new SpeechTimeline(AUDIO_SAMPLE_RATE);
    this.addLine({ turnId, role: "user", text: "", status: "listening" });
    return turnId;
  }

  sendMic(turnId: number, seq: number, pcm16: Uint8Array): void {
    if (turnId === this.currentTurn) this.session.sendMic(turnId, seq, pcm16);
  }

  endVoice(turnId: number): void {
    if (turnId !== this.currentTurn) return;
    this.sentAt.set(turnId, performance.now());
    this.patchLine(turnId, { status: "transcribing" }, "user");
    this.session.voiceEnd(turnId, this.history(), moodInput(this.mood));
  }

  /** Throw away a voice message (too short, or released by accident). */
  cancelVoice(turnId: number): void {
    if (turnId !== this.currentTurn) return;
    this.session.cancel(turnId);
    this.currentTurn = null;
    this.removeTurn(turnId);
  }

  /** Her mood right now (faded to the current time). */
  get mood(): MoodState {
    return decay(this.moodState, Date.now());
  }

  setMood(name: MoodName): void {
    this.moodState = setMood(name, Date.now());
    saveMood(this.moodState);
    this.broadcastMood();
  }

  /** A timed avatar event that isn't a facial expression: mood changes. Returns true if handled. */
  applyTimed(name: string): boolean {
    if (!name.startsWith("mood_")) return false;
    const mood = name.slice(5);
    if (isMood(mood)) this.setMood(mood);
    return true;
  }

  private refreshMood(): void {
    this.moodState = this.mood;
    saveMood(this.moodState);
    this.broadcastMood();
  }

  private broadcastMood(force = false): void {
    const m = this.mood;
    // Intensity in 5% steps is plenty for the face, voice and chat.
    const key = `${m.name}:${Math.round(m.intensity * 20)}`;
    if (!force && key === this.moodSent) return;
    this.moodSent = key;
    void send("session:mood", { name: m.name, intensity: m.intensity });
  }

  stop(): void {
    const t = this.currentTurn;
    this.player.stop();
    if (t !== null) this.session.cancel(t);
  }

  private onMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case "text_delta": {
        const line = this.assistantLine(msg.turnId);
        // A tag at the very start ("<mood:happy> That's…") leaves a leading space.
        if (line) this.patchLine(msg.turnId, { text: line.text ? line.text + msg.text : msg.text.trimStart() });
        break;
      }
      case "transcript":
        if (msg.turnId !== this.currentTurn) break;
        if (!msg.text) {
          // Nothing intelligible: quietly drop the turn.
          this.currentTurn = null;
          this.removeTurn(msg.turnId);
        } else {
          this.patchLine(msg.turnId, { text: msg.text, status: undefined }, "user");
          this.addLine({ turnId: msg.turnId, role: "assistant", text: "", status: "streaming" });
        }
        break;
      case "alignment":
        if (msg.turnId === this.currentTurn) this.timeline.alignment(msg.seq, msg.chars, msg.startMs, msg.durMs);
        break;
      case "expression":
        if (msg.turnId === this.currentTurn) this.timeline.expression(msg.name, msg.atChar);
        break;
      case "turn_end":
        this.patchLine(msg.turnId, { status: msg.reason, timings: msg.timings });
        if (msg.turnId === this.currentTurn) {
          if (msg.reason === "complete" || msg.reason === "refusal") this.player.endStream();
          else this.player.stop();
          this.currentTurn = null;
        }
        break;
      case "error":
        if (msg.turnId !== undefined) {
          const line = this.assistantLine(msg.turnId);
          if (line) this.patchLine(msg.turnId, { status: "error", text: line.text || friendly(msg.code, msg.message) });
          else if (msg.code === "stt_failed") {
            this.patchLine(msg.turnId, { status: "error", text: friendly(msg.code, msg.message) }, "user");
            if (msg.turnId === this.currentTurn) this.currentTurn = null;
          }
          // Rejected before the turn started: no turn_end will follow.
          if (msg.code === "rate_limited" || msg.code === "bad_request") {
            if (msg.turnId === this.currentTurn) this.currentTurn = null;
          }
        }
        break;
      default:
        break;
    }
  }

  private history(): HistoryMessage[] {
    return this.lines
      .filter((l) => l.text && !l.status?.match(/^(error|streaming|listening|transcribing)$/))
      .slice(-HISTORY_LINES)
      .map((l) => ({ role: l.role, content: l.text }));
  }

  private assistantLine(turnId: number): ChatLine | undefined {
    return this.lines.find((l) => l.turnId === turnId && l.role === "assistant");
  }

  private addLine(line: ChatLine): void {
    this.lines.push(line);
    if (this.lines.length > 200) this.lines.splice(0, this.lines.length - 200);
    void send("session:line", line);
  }

  private removeTurn(turnId: number): void {
    this.lines = this.lines.filter((l) => l.turnId !== turnId);
    void send("session:transcript", { lines: this.lines });
  }

  private patchLine(turnId: number, patch: Partial<ChatLine>, role: ChatLine["role"] = "assistant"): void {
    const line = this.lines.find((l) => l.turnId === turnId && l.role === role);
    if (!line) return;
    Object.assign(line, patch);
    void send("session:line", line);
  }

  private setState(state: ConnectionState, detail?: string): void {
    this.state = state;
    this.stateDetail = detail;
    void send("session:status", { state, detail });
  }

  private setSpeaking(speaking: boolean): void {
    if (this.speaking === speaking) return;
    this.speaking = speaking;
    void send("session:speaking", { speaking });
  }

  private broadcastAll(): void {
    void send("session:status", { state: this.state, detail: this.stateDetail });
    void send("session:transcript", { lines: this.lines });
    void send("session:speaking", { speaking: this.speaking });
    this.broadcastMood(true);
  }
}

function friendly(code: string, message: string): string {
  if (code === "rate_limited") return "Mm… let's slow down a little. Try again in a moment.";
  if (code === "llm_failed") return "I lost my train of thought… could you say that again?";
  if (code === "stt_failed") return "Mm… I couldn't quite hear that. Say it again?";
  if (code === "tts_failed") return "My voice slipped away for a moment… try again?";
  return message;
}
