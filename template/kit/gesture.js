// One captured primary pointer for window drags, corner resizes and dividers.
import { clamp } from "./util.js";

let activeGesture = null;

export const canStartGesture = (event) =>
  event.isPrimary && event.button === 0 && !activeGesture;

// Consume overshoot so reversing at a limit moves the edge immediately.
export const gestureAxis = (value, pointer, min, max) => (nextPointer) => {
  value = clamp(value + nextPointer - pointer, min, max);
  pointer = nextPointer;
  return value;
};

export const cancelWindowGesture = (win) => {
  if (activeGesture?.win === win) activeGesture.cancel();
};

export const startGesture = (win, target, event, { move, render, finish }) => {
  if (!canStartGesture(event)) return false;
  const pointerId = event.pointerId;
  let frameId = null;
  let pending = false;
  let ended = false;
  let lastX = event.clientX;
  let lastY = event.clientY;
  const flush = () => {
    frameId = null;
    if (!pending) return;
    pending = false;
    render();
  };
  const update = (pointer) => {
    if (pointer.clientX === lastX && pointer.clientY === lastY) return;
    lastX = pointer.clientX;
    lastY = pointer.clientY;
    move(pointer);
    pending = true;
  };
  const end = (cancelled) => {
    if (ended) return;
    ended = true;
    if (frameId !== null) cancelAnimationFrame(frameId);
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointerup", onUp);
    target.removeEventListener("pointercancel", onCancel);
    target.removeEventListener("lostpointercapture", onCancel);
    window.removeEventListener("blur", cancel);
    window.removeEventListener("resize", cancel);
    document.removeEventListener("visibilitychange", onVisibility);
    observer.disconnect();
    activeGesture = null;
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    try {
      flush();
    } finally {
      finish(cancelled);
    }
  };
  const onMove = (pointer) => {
    if (pointer.pointerId !== pointerId) return;
    if (pointer.pointerType === "mouse" && !(pointer.buttons & 1)) {
      end(true);
      return;
    }
    update(pointer);
    if (pending && frameId === null) frameId = requestAnimationFrame(flush);
  };
  const onUp = (pointer) => {
    if (pointer.pointerId !== pointerId) return;
    update(pointer);
    end(false);
  };
  const onCancel = (pointer) => {
    if (pointer.pointerId === pointerId) end(true);
  };
  const cancel = () => end(true);
  const onVisibility = () => {
    if (document.hidden) end(true);
  };
  const observer = new MutationObserver(() => {
    if (!target.isConnected || target.closest("[hidden], .is-hidden, .is-closing")) end(true);
  });
  for (let node = target; node; node = node.parentElement) {
    observer.observe(node, { childList: true, attributes: true, attributeFilter: ["class", "hidden"] });
  }
  activeGesture = { win, cancel };
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", onUp);
  target.addEventListener("pointercancel", onCancel);
  target.addEventListener("lostpointercapture", onCancel);
  window.addEventListener("blur", cancel);
  window.addEventListener("resize", cancel);
  document.addEventListener("visibilitychange", onVisibility);
  try {
    target.setPointerCapture(pointerId);
  } catch (error) {
    end(true);
    if (error.name !== "NotFoundError") throw error;
    return false;
  }
  return true;
};
