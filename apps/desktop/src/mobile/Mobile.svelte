<script lang="ts">
  import { onMount } from "svelte";
  import Overlay from "../overlay/Overlay.svelte";
  import Chat from "../chat/Chat.svelte";

  /** Visible height: shrinks when the on-screen keyboard opens. */
  let height = $state<number | null>(null);
  let keyboard = $state(false);

  onMount(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let full = vv.height;
    // Android draws the app edge to edge, so the keyboard covers the page instead of
    // resizing it. Fit the layout to what's still visible and keep it from scrolling away.
    const fit = () => {
      full = Math.max(full, vv.height);
      keyboard = vv.height < full * 0.8;
      height = vv.height;
      window.scrollTo(0, 0);
    };
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
    };
  });
</script>

<!-- Phones have one window: Yume on top, the chat below. Both talk over the same
     Tauri events as on desktop, so the conversation code is shared unchanged. -->
<div class="phone" class:keyboard style:height={height === null ? undefined : `${height}px`}>
  <div class="yume"><Overlay embedded /></div>
  <div class="chat"><Chat /></div>
</div>

<style>
  :global(html, body) {
    overflow: hidden;
    overscroll-behavior: none;
  }
  .phone {
    display: flex;
    flex-direction: column;
    height: 100%;
    box-sizing: border-box;
    padding: env(safe-area-inset-top, 0) env(safe-area-inset-right, 0) env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0);
    background: var(--bg);
  }
  /* The keyboard covers the bottom inset (navigation bar) itself. */
  .phone.keyboard {
    padding-bottom: 0;
  }
  .yume {
    position: relative;
    flex: 0 0 36%;
    min-height: 150px;
    background: radial-gradient(ellipse at 50% 70%, var(--accent-soft), var(--bg) 70%);
    transition: flex-basis 0.2s ease;
  }
  .phone.keyboard .yume {
    flex-basis: 24%;
    min-height: 90px;
  }
  .chat {
    flex: 1;
    min-height: 0;
  }
</style>
