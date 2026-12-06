<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { Conversation } from "./conversation";
  import type { Ear } from "../audio/engine";
  import { on, type ConnectionState } from "../shared/events";
  import { MouthEnvelope } from "../avatar/lipsync/envelope";
  import { ASMR_MOOD, Live2DAvatar } from "../avatar/live2d/Live2DAvatar";
  import type { AvatarAdapter, Rect } from "../avatar/AvatarAdapter";

  let canvas: HTMLCanvasElement;
  let live2dReady = $state(false);
  // Fallback SVG face, used only if the Live2D model fails to load.
  let mouth = $state(0);
  let blink = $state(false);
  let speaking = $state(false);
  let listening = $state(false);
  let status = $state<ConnectionState>("connecting");
  let error = $state<string | null>(null);

  onMount(() => {
    let raf = 0;
    let convo: Conversation | null = null;
    let avatar: AvatarAdapter | null = null;
    let lastHit = "";
    let relaxTimer: ReturnType<typeof setTimeout> | undefined;
    const env = new MouthEnvelope();
    // Extra lip-sync delay for outputs that under-report latency (some Bluetooth headsets).
    // Set from devtools: localStorage.setItem("yume.lipsyncOffsetMs", "150")
    const lipsyncOffsetMs = Number(localStorage.getItem("yume.lipsyncOffsetMs")) || 0;
    const unlisten: Promise<() => void>[] = [
      on("session:status", (s) => (status = s.state)),
      on("session:listening", (s) => {
        listening = s.listening;
        if (s.listening) avatar?.setExpression("neutral");
      }),
      on("session:speaking", (s) => {
        speaking = s.speaking;
        avatar?.setSpeaking(s.speaking);
        clearTimeout(relaxTimer);
        if (!s.speaking) relaxTimer = setTimeout(() => avatar?.relaxExpression(), 1500);
      }),
      listen<{ x: number; y: number }>("cursor:move", (e) => avatar?.lookAt(e.payload.x, e.payload.y)),
    ];

    const pushHitRegion = () => {
      const r: Rect | null = avatar?.hitRect() ?? null;
      const key = r ? [r.x, r.y, r.width, r.height].map(Math.round).join(",") : "none";
      if (key === lastHit) return;
      lastHit = key;
      void invoke("set_hit_region", { region: r });
    };

    Live2DAvatar.create(canvas, {
      modelUrl: "/models/haru/Haru.model3.json",
      // Haru is full-body: frame her from the hips up, close like a whisper.
      heightFraction: 1.0,
      cropY: 0.5,
      faceY: 0.2,
      mood: ASMR_MOOD,
    })
      .then((a) => {
        avatar = a;
        live2dReady = true;
        pushHitRegion();
      })
      .catch((e: unknown) => console.error("Live2D failed, using fallback face", e));

    const onResize = () => setTimeout(pushHitRegion, 50);
    window.addEventListener("resize", onResize);
    const onVisibility = () => (document.hidden ? avatar?.pause() : avatar?.resume());
    document.addEventListener("visibilitychange", onVisibility);

    Conversation.start()
      .then((c) => {
        convo = c;
        let prev = performance.now();
        const tick = (now: number) => {
          const dt = Math.min(0.1, (now - prev) / 1000);
          prev = now;
          const loud = env.update(c.player.level(), c.player.whisperBand(), dt);
          const heard = c.player.heardMs(lipsyncOffsetMs);
          // Word-timed shapes from the TTS alignment when we have them; loudness alone otherwise.
          const shape = c.timeline.mouth(heard);
          const open = shape ? shape.open * (0.35 + 0.65 * loud) : loud;
          const form = shape ? 0.15 + shape.form * 0.6 : 0.35;
          for (const name of c.timeline.dueExpressions(heard)) {
            if (name === "ear_left" || name === "ear_right" || name === "ear_both") c.player.setEar(name.slice(4) as Ear);
            else avatar?.setExpression(name);
          }
          if (avatar) avatar.setMouth(open, form);
          else mouth = open;
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      })
      .catch((e: unknown) => (error = e instanceof Error ? e.message : String(e)));

    const blinkTimer = setInterval(() => {
      if (live2dReady) return; // the model blinks on its own
      blink = true;
      setTimeout(() => (blink = false), 140);
    }, 4200);

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(blinkTimer);
      clearTimeout(relaxTimer);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      avatar?.destroy();
      convo?.session.close();
      for (const u of unlisten) void u.then((f) => f());
    };
  });

  function drag(e: MouseEvent) {
    if (e.button === 0 && e.detail === 1) void getCurrentWindow().startDragging();
  }
</script>


<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="avatar"
  class:speaking
  onmousedown={drag}
  ondblclick={() => void invoke("open_chat")}
  title="Drag to move · double-click to chat"
>
  <canvas bind:this={canvas} class:hidden={!live2dReady}></canvas>
  {#if !live2dReady}
  <svg viewBox="0 0 200 240" aria-label="Yume">
    <defs>
      <radialGradient id="glow" cx="50%" cy="45%" r="55%">
        <stop offset="0" stop-color="#e9e1ff" />
        <stop offset="1" stop-color="#b9a6ef" />
      </radialGradient>
    </defs>
    <ellipse class="halo" cx="100" cy="118" rx="92" ry="104" />
    <ellipse cx="100" cy="120" rx="74" ry="86" fill="url(#glow)" />
    <path d="M30 108 Q42 26 100 28 Q160 26 172 108 Q150 62 100 64 Q52 62 30 108Z" fill="#6f5aa8" />
    {#if blink}
      <path d="M62 120 q12 6 24 0" class="lid" />
      <path d="M114 120 q12 6 24 0" class="lid" />
    {:else}
      <ellipse cx="74" cy="120" rx="9" ry="12" fill="#3d2f63" />
      <ellipse cx="126" cy="120" rx="9" ry="12" fill="#3d2f63" />
      <circle cx="77" cy="115" r="3" fill="#fff" />
      <circle cx="129" cy="115" r="3" fill="#fff" />
    {/if}
    <ellipse cx="58" cy="146" rx="11" ry="6" fill="#f4a9c4" opacity=".55" />
    <ellipse cx="142" cy="146" rx="11" ry="6" fill="#f4a9c4" opacity=".55" />
    <ellipse cx="100" cy={158 + mouth * 3} rx={7 + mouth * 3} ry={1.5 + mouth * 9} fill="#8c3f61" />
  </svg>
  {/if}
  <span class="dot {status}" class:listening title={listening ? "listening" : (error ?? status)}></span>
</div>

<style>
  .avatar {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: end center;
    cursor: grab;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 6px 14px rgba(80, 60, 140, 0.3));
  }
  canvas.hidden {
    visibility: hidden;
  }
  svg {
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 6px 18px rgba(80, 60, 140, 0.35));
    animation: breathe 5s ease-in-out infinite;
    transform-origin: 50% 100%;
  }
  .halo {
    fill: #cbbcff;
    opacity: 0;
    transition: opacity 0.6s ease;
  }
  .speaking .halo {
    opacity: 0.35;
  }
  .lid {
    stroke: #3d2f63;
    stroke-width: 3;
    fill: none;
    stroke-linecap: round;
  }
  .dot {
    position: absolute;
    right: 18px;
    bottom: 18px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 2px solid #fff;
    background: #f2b84b;
  }
  .dot.ready {
    background: #6cc890;
  }
  .dot.listening {
    background: #7f6ad8;
    animation: listen 1s ease-in-out infinite;
  }
  @keyframes listen {
    50% { transform: scale(1.5); box-shadow: 0 0 0 5px rgba(127, 106, 216, 0.3); }
  }
  .dot.offline,
  .dot.needs-token {
    background: #e06c75;
  }
  @keyframes breathe {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.015, 1.025); }
  }
</style>
