// A zero delay requests a display frame. Sleeping states should not wake up
// on every display refresh just to check whether enough time has elapsed.
export function roamDelay(grounded: boolean, vx: number, chasing: boolean): number {
  if (!grounded || chasing) return 0;
  return vx === 0 ? 125 : 1000 / 30;
}

export function cursorDelay(x: number, y: number, width: number, height: number, stationary: boolean): number {
  const far = x < -200 || y < -200 || x > width + 200 || y > height + 200;
  return far && stationary ? 180 : 80;
}

// Serialize asynchronous native calls. A wakeup during a call requests one
// immediate follow-up instead of starting a second concurrent loop.
export function startVisibleLoop(step: (now: number) => Promise<number | null>): () => void {
  let frame: number | undefined;
  let timer: number | undefined;
  let running = false;
  let wakeRequested = false;
  let stopped = false;

  function cancel() {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    if (timer !== undefined) window.clearTimeout(timer);
    frame = timer = undefined;
  }

  function wake() {
    cancel();
    if (document.hidden || stopped) return;
    if (running) wakeRequested = true;
    else frame = window.requestAnimationFrame(run);
  }

  async function run() {
    frame = timer = undefined;
    if (document.hidden || stopped) return;
    running = true;
    wakeRequested = false;
    const start = performance.now();
    let delay: number | null = 250;
    try {
      delay = await step(start);
    } catch (err) {
      console.warn("Pet update failed:", err);
    } finally {
      running = false;
    }
    if (document.hidden || stopped || delay === null) return;
    if (wakeRequested || delay === 0) wake();
    else timer = window.setTimeout(run, Math.max(1, delay - (performance.now() - start)));
  }

  document.addEventListener("visibilitychange", wake);
  window.addEventListener("pagehide", () => {
    stopped = true;
    cancel();
    document.removeEventListener("visibilitychange", wake);
  }, { once: true });
  wake();
  return wake;
}
