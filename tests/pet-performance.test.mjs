import assert from "node:assert/strict";
import test from "node:test";
import { cursorDelay, roamDelay, startVisibleLoop } from "../src/pet/scheduling.ts";
import { trimFrameEdges } from "../src/pet/spritesheet.ts";

test("standing, walking and tracking use independent update rates", () => {
  assert.equal(roamDelay(true, 0, false), 125);
  assert.equal(roamDelay(true, -100, false), 1000 / 30);
  assert.equal(roamDelay(false, 0, false), 0);
  assert.equal(roamDelay(true, 0, true), 0);
  assert.equal(cursorDelay(15, 20, 540, 308, true), 80);
  assert.equal(cursorDelay(-450, 20, 540, 308, false), 80);
  assert.equal(cursorDelay(-450, 20, 540, 308, true), 180);
  assert.equal(cursorDelay(100, 800, 540, 308, true), 180);
});

function fakeWindow(t) {
  const page = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  for (const [key, value] of Object.entries({ window: page, document: doc })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  let id = 0;
  const jobs = new Map();
  const queue = (callback, kind) => { jobs.set(++id, { callback, kind }); return id; };
  page.requestAnimationFrame = callback => queue(callback, "frame");
  page.setTimeout = callback => queue(callback, "timeout");
  page.clearTimeout = page.cancelAnimationFrame = id => jobs.delete(id);
  return {
    pending: () => [...jobs.values()].map(job => job.kind),
    next() {
      const [id, job] = jobs.entries().next().value;
      jobs.delete(id);
      return job.callback();
    },
    hide(hidden) {
      doc.hidden = hidden;
      doc.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

test("a drop interrupts idle sleep and overlapping wakeups share one native update", async t => {
  const clock = fakeWindow(t);
  let finish;
  const wake = startVisibleLoop(() => new Promise(resolve => { finish = resolve; }));
  const first = clock.next();
  wake();
  wake();
  assert.deepEqual(clock.pending(), []);
  finish(125);
  await first;
  assert.deepEqual(clock.pending(), ["frame"]);
  const second = clock.next();
  finish(125);
  await second;
  assert.deepEqual(clock.pending(), ["timeout"]);
  wake();
  assert.deepEqual(clock.pending(), ["frame"]);
});

test("hidden pages and unfinished calls cannot restart a stopped loop", async t => {
  const clock = fakeWindow(t);
  const wake = startVisibleLoop(async () => 125);
  clock.hide(true);
  wake();
  assert.deepEqual(clock.pending(), []);
  clock.hide(false);
  const inFlight = clock.next();
  clock.hide(true);
  await inFlight;
  assert.deepEqual(clock.pending(), []);
  clock.hide(false);
  await clock.next();
  assert.deepEqual(clock.pending(), ["timeout"]);
  window.dispatchEvent(new Event("pagehide"));
  clock.hide(false);
  assert.deepEqual(clock.pending(), []);
});

test("fringe cleanup keeps opaque interiors and never reads adjacent frames", () => {
  const pixels = new Uint8ClampedArray(7 * 7 * 4).fill(255);
  for (let i = 0; i < pixels.length; i += 4) pixels[i] = 42;
  assert.equal(trimFrameEdges(pixels, 7, 7), true);
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      const p = 4 * (7 * y + x);
      assert.equal(pixels[p], 42);
      if (!x || !y || x === 6 || y === 6) assert.equal(pixels[p + 3], 0);
    }
  }
  assert.equal(pixels[(7 * 3 + 3) * 4 + 3], 255);
});

test("empty-cell detection uses the source alpha threshold before erosion", () => {
  const pixels = new Uint8ClampedArray(5 * 5 * 4);
  pixels[3] = 12;
  assert.equal(trimFrameEdges(pixels, 5, 5), false);
  pixels[3] = 13;
  assert.equal(trimFrameEdges(pixels, 5, 5), true);
  assert.equal(pixels[3], 0);
});
