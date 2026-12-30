// Schedule a single roaming step on the first paint after each gait interval.
// Delayed paints (e.g. a background tab) never replay missed steps.

import { FRAME_INTERVAL_MS } from "./motion.js";

export const createGait = (step, clock = window) => {
  let frame = null;
  let timer = null;
  let lastStep = null;

  const requestPaint = () => {
    timer = null;
    frame = clock.requestAnimationFrame(paint);
  };

  const paint = (timestamp) => {
    frame = null;
    lastStep ??= timestamp;
    if (timestamp - lastStep >= FRAME_INTERVAL_MS) {
      lastStep = timestamp;
      step(timestamp);
      if (lastStep === null) return; // Reaching the bed calls stop().
    }
    const remaining = FRAME_INTERVAL_MS - (clock.performance.now() - lastStep);
    timer = clock.setTimeout(requestPaint, Math.max(0, remaining));
  };

  const start = () => {
    if (frame === null && timer === null) requestPaint();
  };

  const stop = () => {
    if (frame !== null) clock.cancelAnimationFrame(frame);
    if (timer !== null) clock.clearTimeout(timer);
    frame = timer = lastStep = null;
  };

  return { start, stop };
};
