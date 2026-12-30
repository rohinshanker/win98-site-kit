// Deterministic pointer lifecycle and frame scheduling, without a browser.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { canStartGesture, cancelWindowGesture, gestureAxis, startGesture } from "../template/kit/gesture.js";

class Target extends EventTarget {
  isConnected = true;
  parentElement = null;
  captured = null;
  hidden = false;
  closest() { return this.hidden; }
  setPointerCapture(id) { this.captured = id; }
  hasPointerCapture(id) { return this.captured === id; }
  releasePointerCapture() { this.captured = null; }
}

let target;
let frames;
let observer;
let renders;
let moves;
let finishes;
const press = { pointerId: 7, isPrimary: true, button: 0, clientX: 10, clientY: 20 };
const send = (type, values = {}) => {
  const event = new Event(type);
  Object.assign(event, press, { buttons: 1, pointerType: "mouse" }, values);
  target.dispatchEvent(event);
};
const begin = () => startGesture(target, target, press, {
  move: (event) => moves.push([event.clientX, event.clientY]),
  render: () => renders++,
  finish: (cancelled) => finishes.push(cancelled),
});

beforeEach(() => {
  target = new Target();
  frames = new Map();
  renders = 0;
  moves = [];
  finishes = [];
  let serial = -1;
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  globalThis.requestAnimationFrame = (callback) => { frames.set(++serial, callback); return serial; };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  globalThis.MutationObserver = class {
    constructor(callback) { observer = this; this.callback = callback; }
    observe() {}
    disconnect() { this.disconnected = true; }
  };
});
afterEach(() => {
  cancelWindowGesture(target);
  for (const key of ["window", "document", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver"]) delete globalThis[key];
});

test("axes discard excess at both limits", () => {
  const axis = gestureAxis(50, 10, 0, 100);
  assert.equal(axis(1000), 100);
  assert.equal(axis(999), 99);
  assert.equal(axis(-1000), 0);
  assert.equal(axis(-999), 1);
});

test("only an idle primary left pointer can start", () => {
  assert.equal(canStartGesture({ ...press, isPrimary: false }), false);
  assert.equal(canStartGesture({ ...press, button: 2 }), false);
  assert.equal(begin(), true);
  assert.equal(begin(), false);
  assert.equal(target.captured, 7);
  cancelWindowGesture({});
  assert.deepEqual(finishes, []);
});

test("moves coalesce and pointerup flushes the final position once", () => {
  begin();
  send("pointermove", { pointerId: 8, clientX: 99 });
  send("pointermove");
  assert.equal(frames.size, 0);
  send("pointermove", { clientX: 30 });
  send("pointermove", { clientX: 40 });
  assert.equal(frames.size, 1);
  assert.equal(renders, 0);
  const [id, frame] = [...frames][0];
  frames.delete(id);
  frame();
  assert.equal(renders, 1);
  send("pointermove", { clientX: 45 });
  send("pointerup", { pointerId: 8, clientX: 999 });
  send("pointerup", { clientX: 50 });
  assert.equal(renders, 2);
  assert.deepEqual(moves, [[30, 20], [40, 20], [45, 20], [50, 20]]);
  assert.equal(frames.size, 0);
  assert.equal(target.captured, null);
  assert.deepEqual(finishes, [false]);
  send("pointermove", { clientX: 90 });
  send("lostpointercapture");
  assert.equal(renders, 2);
  assert.equal(observer.disconnected, true);
});

for (const reason of ["pointercancel", "lostpointercapture", "close", "blur", "resize", "hidden", "removed", "visibility", "buttons"]) {
  test(`${reason} flushes pending work and cleans up`, () => {
    begin();
    send("pointermove", { clientX: 30 });
    if (reason === "close") cancelWindowGesture(target);
    else if (reason === "blur" || reason === "resize") window.dispatchEvent(new Event(reason));
    else if (reason === "visibility") {
      document.dispatchEvent(new Event("visibilitychange"));
      assert.deepEqual(finishes, []);
      document.hidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
    } else if (reason === "removed" || reason === "hidden") {
      if (reason === "removed") target.isConnected = false;
      else target.hidden = true;
      observer.callback();
    } else if (reason === "buttons") send("pointermove", { buttons: 0, clientX: 999 });
    else {
      send(reason, { pointerId: 8 });
      assert.deepEqual(finishes, []);
      send(reason);
    }
    assert.equal(renders, 1);
    assert.deepEqual(finishes, [true]);
    assert.equal(frames.size, 0);
    assert.equal(canStartGesture(press), true);
    cancelWindowGesture(target);
    assert.deepEqual(finishes, [true]);
  });
}

test("capture failure cleans up before returning or throwing", () => {
  target.setPointerCapture = () => { throw new DOMException("gone", "NotFoundError"); };
  assert.equal(begin(), false);
  assert.equal(canStartGesture(press), true);
  target.setPointerCapture = () => { throw new Error("unexpected"); };
  assert.throws(begin, /unexpected/);
  assert.equal(canStartGesture(press), true);
});

test("idle end does not render and visible mutations do not end a touch gesture", () => {
  begin();
  observer.callback();
  assert.deepEqual(finishes, []);
  send("pointermove", { pointerType: "touch", buttons: 0, clientX: 30 });
  assert.equal(frames.size, 1);
  send("pointerup", { clientX: 30 });
  assert.equal(renders, 1);
  begin();
  send("pointerup");
  assert.equal(renders, 1);
  assert.deepEqual(finishes, [false, false]);
});
