// Control timers and paints separately to model a background tab.
import assert from "node:assert/strict";
import test from "node:test";
import { createGait } from "../../registry/apps/neko/apps/neko/gait.js";

const harness = ({ stopOnStep = false } = {}) => {
  let now = 0;
  let nextId = 0;
  const frames = new Map();
  const timers = new Map();
  const steps = [];
  const clock = {
    performance: { now: () => now },
    requestAnimationFrame(callback) {
      frames.set(nextId, callback);
      return nextId++;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    setTimeout(callback, delay) {
      timers.set(nextId, { callback, due: now + delay });
      return nextId++;
    },
    clearTimeout: (id) => timers.delete(id),
  };
  const gait = createGait((timestamp) => {
    steps.push(timestamp);
    if (stopOnStep) gait.stop();
  }, clock);
  return {
    ...gait,
    steps,
    pending: () => [frames.size, timers.size],
    advance(time) {
      now = time;
      for (const [id, timer] of [...timers]) {
        if (time < timer.due) continue;
        timers.delete(id);
        timer.callback();
      }
    },
    paint(time, timestamp = time) {
      now = time;
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(timestamp));
    },
  };
};

test("roaming waits between paints and never doubles up or replays missed steps", () => {
  const gait = harness();
  gait.start();
  gait.start();
  assert.deepEqual(gait.pending(), [1, 0]);
  gait.paint(0);
  gait.start();
  gait.advance(99);
  assert.deepEqual(gait.pending(), [0, 1]);
  gait.advance(100);
  assert.deepEqual(gait.pending(), [1, 0]);
  gait.paint(100, 99); // A frame can have started just before the timer fired.
  assert.deepEqual(gait.steps, []);
  gait.advance(101);
  gait.paint(112);
  assert.deepEqual(gait.steps, [112]);
  gait.advance(30000);
  assert.deepEqual(gait.pending(), [1, 0]);
  gait.paint(60000);
  assert.deepEqual(gait.steps, [112, 60000]);
  gait.advance(60099);
  assert.deepEqual(gait.pending(), [0, 1]);
  gait.advance(60100);
  assert.deepEqual(gait.pending(), [1, 0]);
});

test("sleep cancels either phase, including handle zero and the step that reaches home", () => {
  const gait = harness({ stopOnStep: true });
  gait.start();
  gait.stop();
  assert.deepEqual(gait.pending(), [0, 0]);
  gait.start();
  gait.paint(16);
  gait.stop();
  gait.advance(116);
  assert.deepEqual(gait.pending(), [0, 0]);
  gait.start();
  gait.paint(240);
  gait.advance(340);
  gait.stop();
  gait.paint(352);
  assert.deepEqual(gait.steps, []);
  gait.start();
  gait.paint(368);
  gait.advance(468);
  gait.paint(480);
  assert.deepEqual(gait.steps, [480]);
  assert.deepEqual(gait.pending(), [0, 0]);
});
