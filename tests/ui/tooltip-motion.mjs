// Check actual hover activation, then replay a burst of moves in one task so
// instrumentation counts only the app's synchronous reads of the tooltip.
import { expect } from "@playwright/test";

export const expectTooltipMotion = async (target, selector) => {
  // A pending scroll can dismiss the Clash Royale hint after pointerenter.
  await target.evaluate(async (el) => {
    el.scrollIntoView({ block: "nearest" });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await target.hover();
  const hint = target.page().locator(selector);
  await expect(hint).toBeVisible();
  const result = await target.evaluate((element, selector) => {
    const tooltip = document.querySelector(selector);
    let reads = 0;
    const measure = tooltip.getBoundingClientRect.bind(tooltip);
    tooltip.getBoundingClientRect = () => {
      reads += 1;
      return measure();
    };
    const move = (clientX, clientY) => element.dispatchEvent(new PointerEvent("pointermove", {
      pointerType: "mouse", bubbles: true, clientX, clientY,
    }));
    move(-40, -20);
    const { left, top } = measure();
    move(20, 30);
    const middle = measure();
    for (let i = 20; i > 0; i -= 1) move(innerWidth - i, innerHeight - i);
    delete tooltip.getBoundingClientRect;
    // Reflow a stationary hint as a font change would. It must still fit.
    tooltip.style.fontSize = "36px";
    const { right, bottom } = measure();
    tooltip.style.fontSize = "";
    return { reads, left, top, middle: [middle.left, middle.top], right: innerWidth - right, bottom: innerHeight - bottom };
  }, selector);
  expect(result).toEqual({ reads: 0, left: 4, top: 4, middle: [32, 42], right: 4, bottom: 4 });
  await target.page().mouse.move(0, 0);
  await expect(hint).toBeHidden();
};
