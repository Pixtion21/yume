<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { Conversation } from "./conversation";
  import type { Ear } from "../audio/engine";
  import { on, type ConnectionState } from "../shared/events";
  import { MouthEnvelope } from "../avatar/lipsync/envelope";
  import { SvgAvatar } from "../avatar/svg/SvgAvatar";
  import type { Rect } from "../avatar/AvatarAdapter";

  /** Inside the phone screen rather than its own see-through window. */
  let { embedded = false }: { embedded?: boolean } = $props();

  let stage: HTMLDivElement;
  let speaking = $state(false);
  let listening = $state(false);
  let status = $state<ConnectionState>("connecting");
  let error = $state<string | null>(null);

  onMount(() => {
    let raf = 0;
    let convo: Conversation | null = null;
    let lastHit = "";
    let relaxTimer: ReturnType<typeof setTimeout> | undefined;
    const avatar = new SvgAvatar(stage);
    // Dev builds only: try moods and expressions from devtools, e.g. yumeAvatar.setMood("sad", 1).
    if (import.meta.env.DEV) (window as unknown as { yumeAvatar?: SvgAvatar }).yumeAvatar = avatar;
    const env = new MouthEnvelope();
    // Extra lip-sync delay for outputs that under-report latency (some Bluetooth headsets).
    // Set from devtools: localStorage.setItem("yume.lipsyncOffsetMs", "150")
    const lipsyncOffsetMs = Number(localStorage.getItem("yume.lipsyncOffsetMs")) || 0;
    const unlisten: Promise<() => void>[] = [
      on("session:status", (s) => (status = s.state)),
      on("session:listening", (s) => {
        listening = s.listening;
        if (s.listening) avatar.setExpression("neutral");
      }),
      on("session:mood", (m) => avatar.setMood(m.name, m.intensity)),
      on("session:speaking", (s) => {
        speaking = s.speaking;
        avatar.setSpeaking(s.speaking);
        clearTimeout(relaxTimer);
        if (!s.speaking) relaxTimer = setTimeout(() => avatar.relaxExpression(), 1500);
      }),
      listen<{ x: number; y: number }>("cursor:move", (e) => avatar.lookAt(e.payload.x, e.payload.y)),
    ];

    const pushHitRegion = () => {
      if (embedded) return; // no click-through window to manage
      const r: Rect | null = avatar.hitRect();
      const key = r ? [r.x, r.y, r.width, r.height].map(Math.round).join(",") : "none";
      if (key === lastHit) return;
      lastHit = key;
      void invoke("set_hit_region", { region: r }).catch(() => {});
    };
    requestAnimationFrame(pushHitRegion);

    // On a phone there's no cursor: her eyes follow your finger instead.
    const onPointer = (e: PointerEvent) => {
      avatar.lookAt(e.clientX, e.clientY);
    };
    if (embedded) window.addEventListener("pointerdown", onPointer);

    const onResize = () => setTimeout(pushHitRegion, 50);
    window.addEventListener("resize", onResize);
    const onVisibility = () => (document.hidden ? avatar.pause() : avatar.resume());
    document.addEventListener("visibilitychange", onVisibility);

    Conversation.start()
      .then((c) => {
        convo = c;
        let prev = performance.now();
        const tick = (now: number) => {
          raf = requestAnimationFrame(tick);
          const dt = Math.min(0.1, (now - prev) / 1000);
          prev = now;
          if (!speaking && !c.player.isActive) {
            avatar.setMouth(0, 0.3);
            return; // nothing to lip-sync: skip the audio analysis while idle
          }
          const loud = env.update(c.player.level(), c.player.whisperBand(), dt);
          const heard = c.player.heardMs(lipsyncOffsetMs);
          // Word-timed shapes from the TTS alignment when we have them; loudness alone otherwise.
          const shape = c.timeline.mouth(heard);
          const open = shape ? shape.open * (0.35 + 0.65 * loud) : loud;
          const form = shape ? 0.15 + shape.form * 0.6 : 0.3;
          for (const name of c.timeline.dueExpressions(heard)) {
            if (c.applyTimed(name)) continue; // mood changes
            if (name === "ear_left" || name === "ear_right" || name === "ear_both") c.player.setEar(name.slice(4) as Ear);
            else avatar.setExpression(name);
          }
          avatar.setMouth(open, form);
        };
        raf = requestAnimationFrame(tick);
      })
      .catch((e: unknown) => (error = e instanceof Error ? e.message : String(e)));

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(relaxTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      avatar.destroy();
      convo?.session.close();
      for (const u of unlisten) void u.then((f) => f());
    };
  });

  function drag(e: MouseEvent) {
    if (embedded) return;
    if (e.button === 0 && e.detail === 1) void getCurrentWindow().startDragging();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="avatar"
  class:speaking
  class:embedded
  onmousedown={drag}
  ondblclick={() => embedded || void invoke("open_chat")}
  title={embedded ? undefined : "Drag to move · double-click to chat"}
>
  <div class="stage" bind:this={stage}></div>
  <span class="dot {status}" class:listening title={listening ? "listening" : (error ?? status)}></span>
</div>

<style>
  .avatar {
    position: fixed;
    inset: 0;
    cursor: grab;
  }
  .avatar.embedded {
    position: absolute;
    cursor: default;
  }
  .avatar.embedded .dot {
    display: none; /* the chat header shows the status on phones */
  }
  .stage {
    position: absolute;
    inset: 0;
  }
  .stage :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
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
</style>
