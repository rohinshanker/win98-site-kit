// Captured window gestures: bounded motion, frame costs and terminal cleanup.
import { expect, test } from "@playwright/test";
import { VIEWPORTS, openApp, openSite } from "./helpers.mjs";

const pin = async (win) => win.evaluate((el) => {
  el.classList.remove("app-window--center");
  el.style.left = "24px";
  el.style.top = "40px";
  el.style.translate = "0 0";
});

const press = async (page, target) => {
  await target.evaluate((el) => el.addEventListener("pointerdown", (event) => {
    window.motionPointer = {
      pointerId: event.pointerId, pointerType: event.pointerType,
      clientX: event.clientX, clientY: event.clientY, isPrimary: true,
    };
  }, { once: true, capture: true }));
  const rect = await target.boundingBox();
  await page.mouse.move(rect.x + Math.min(30, rect.width / 2), rect.y + rect.height / 2);
  await page.mouse.down();
};

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test(`drag clamps and reverses immediately at ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const diagnostics = await openSite(page);
    const win = await openApp(page, "about");
    await pin(win);
    const title = win.locator(".title-bar");
    await press(page, title);
    const positions = await title.evaluate((el) => {
      const win = el.closest(".window");
      const pointer = window.motionPointer;
      const move = (x) => el.dispatchEvent(new PointerEvent("pointermove", {
        ...pointer, clientX: x, buttons: 1, bubbles: true,
      }));
      // Each event must update the bounded model, even within one frame.
      move(pointer.clientX + 5000);
      move(pointer.clientX + 4990);
      el.dispatchEvent(new PointerEvent("pointerup", {
        ...pointer, clientX: pointer.clientX + 4990, bubbles: true,
      }));
      return { left: win.getBoundingClientRect().left, width: win.getBoundingClientRect().width };
    });
    expect(positions.left).toBeCloseTo(viewport.width - positions.width - 10, 0);
    await expect(win).not.toHaveClass(/is-window-dragging/);
    await expect(page.locator("body")).not.toHaveClass(/is-dragging-window/);
    await page.mouse.up();
    diagnostics.expectClean();
  });
}

test("drag frames and hover do not query layout", async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.wide);
  const diagnostics = await openSite(page);
  const win = await openApp(page, "projects");
  await pin(win);
  const hoverReads = await win.evaluate((el) => {
    const measure = el.getBoundingClientRect.bind(el);
    let reads = 0;
    el.getBoundingClientRect = () => {
      reads += 1;
      return measure();
    };
    for (let i = 0; i < 20; i += 1) {
      el.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX: 80 + i, clientY: 80 }));
    }
    delete el.getBoundingClientRect;
    return reads;
  });
  expect(hoverReads).toBe(0);
  await expect(win.locator(".window-resize-handle")).toHaveCSS("cursor", "nwse-resize");
  const title = win.locator(".title-bar");
  await press(page, title);
  const result = await title.evaluate(async (el) => {
    const win = el.closest(".window");
    const original = Element.prototype.getBoundingClientRect;
    let reads = 0;
    Element.prototype.getBoundingClientRect = function (...args) {
      reads++;
      return original.apply(this, args);
    };
    try {
      const pointer = window.motionPointer;
      const left = win.style.left;
      const before = win.style.translate;
      for (let index = 1; index <= 40; index++) {
        el.dispatchEvent(new PointerEvent("pointermove", {
          ...pointer, clientX: pointer.clientX + index, buttons: 1, bubbles: true,
        }));
      }
      const immediate = win.style.translate;
      await new Promise(requestAnimationFrame);
      return { reads, left, afterLeft: win.style.left, before, immediate, after: win.style.translate };
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
  });
  expect(result.reads).toBe(0);
  expect(result.immediate).toBe(result.before);
  expect(result.after).not.toBe(result.before);
  expect(result.afterLeft).toBe(result.left);
  await page.mouse.up();
  diagnostics.expectClean();
});

for (const selector of [".title-bar", ".window-resize-handle", ".panel-divider"]) {
  for (const terminal of ["pointerup", "pointercancel", "lostpointercapture", "close"]) {
    test(`${selector} cleans pending frames on ${terminal}`, async ({ page }) => {
      await page.setViewportSize(VIEWPORTS.wide);
      const diagnostics = await openSite(page);
      const win = await openApp(page, "projects");
      await pin(win);
      const target = win.locator(selector);
      await press(page, target);
      const result = await target.evaluate(async (el, terminal) => {
        const win = el.closest(".window");
        const panel = win.querySelector(".selector-panel");
        const pointer = window.motionPointer;
        const measure = () => {
          if (el.matches(".panel-divider")) return panel.getBoundingClientRect().width;
          const bounds = win.getBoundingClientRect();
          return el.matches(".title-bar") ? bounds.left : bounds.width;
        };
        const initial = measure();
        const send = (type, x, id = pointer.pointerId) => el.dispatchEvent(new PointerEvent(type, {
          ...pointer, pointerId: id, clientX: x, buttons: type === "pointermove" ? 1 : 0, bubbles: true,
        }));
        send("pointermove", pointer.clientX + 20, pointer.pointerId + 100);
        const afterForeignMove = measure();
        send("pointermove", pointer.clientX + 30);
        const cursor = getComputedStyle(el).cursor;
        if (terminal === "close") window.win98SiteKit.closeWindow("projects");
        else send(terminal, pointer.clientX + 40);
        const snapshot = () => [win.style.left, win.style.top, win.style.width, win.style.height,
          win.style.translate, panel.style.width];
        const ended = snapshot();
        const distance = measure() - initial;
        send("pointermove", pointer.clientX + 300);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { ended, later: snapshot(), initial, afterForeignMove, distance, cursor,
          captured: el.hasPointerCapture(pointer.pointerId),
          dragging: document.body.classList.contains("is-dragging-window"),
          resizing: document.body.classList.contains("is-resizing-window"),
          divider: document.body.classList.contains("is-resizing-panel") };
      }, terminal);
      expect(result.afterForeignMove).toBe(result.initial);
      expect(result.distance).toBeCloseTo(terminal === "pointerup" ? 40 : 30, 0);
      expect(result.later).toEqual(result.ended);
      expect(result.captured).toBe(false);
      expect(result.dragging || result.resizing || result.divider).toBe(false);
      if (selector === ".panel-divider") {
        expect(result.cursor).toBe("col-resize");
      }
      await page.mouse.up();
      diagnostics.expectClean();
    });
  }
}

test("removing the captured title bar frees the next gesture", async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  const diagnostics = await openSite(page);
  const win = await openApp(page, "projects");
  await pin(win);
  const bar = win.locator(".title-bar");
  await press(page, bar);
  await page.mouse.move(100, 100);
  await expect(win).toHaveClass(/is-window-dragging/);
  await bar.evaluate((el) => el.remove());
  await expect(page.locator("body")).not.toHaveClass(/is-dragging-window/);
  await expect(win).not.toHaveClass(/is-window-dragging/);
  await page.mouse.up();
  await press(page, win.locator(".panel-divider"));
  await expect(page.locator("body")).toHaveClass(/is-resizing-panel/);
  await page.mouse.up();
  diagnostics.expectClean();
});

test("corner and divider discard travel beyond size limits", async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.wide);
  const diagnostics = await openSite(page);
  const win = await openApp(page, "projects");
  await pin(win);
  for (const selector of [".panel-divider", ".window-resize-handle"]) {
    const target = win.locator(selector);
    await press(page, target);
    const width = await target.evaluate((el) => {
      const pointer = window.motionPointer;
      const win = el.closest(".window");
      for (const clientX of [pointer.clientX + 5000, pointer.clientX + 4990]) {
        el.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX, buttons: 1, bubbles: true }));
      }
      el.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: pointer.clientX + 4990, bubbles: true }));
      const bodyWidth = win.querySelector(".window-body").getBoundingClientRect().width;
      return { actual: el.matches(".panel-divider")
        ? win.querySelector(".selector-panel").getBoundingClientRect().width
        : parseFloat(win.style.width),
        expected: el.matches(".panel-divider")
          ? Math.min(420, bodyWidth * 0.52, bodyWidth - 220) - 10
          : innerWidth - 24 - 12 - 10 };
    });
    expect(width.actual).toBeCloseTo(width.expected, 0);
    await page.mouse.up();
  }
  diagnostics.expectClean();
});

test("a short window's divider moves one pixel from its narrower starting width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  const diagnostics = await openSite(page);
  const win = await openApp(page, "projects");
  await expect(win).toHaveClass(/is-window-short/);
  const panel = win.locator(".selector-panel");
  const start = (await panel.boundingBox()).width;
  expect(start).toBeLessThan(160);
  const divider = win.locator(".panel-divider");
  await press(page, divider);
  const { clientX, clientY } = await page.evaluate(() => window.motionPointer);
  await page.mouse.move(clientX + 1, clientY);
  await page.mouse.up();
  expect((await panel.boundingBox()).width).toBeCloseTo(start + 1, 0);
  diagnostics.expectClean();
});

test("a resized divider yields to the stacked selector layout", async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.wide);
  const diagnostics = await openSite(page);
  const win = await openApp(page, "projects");
  await pin(win);
  const divider = win.locator(".panel-divider");
  await press(page, divider);
  await divider.evaluate((el) => {
    const pointer = window.motionPointer;
    el.dispatchEvent(new PointerEvent("pointerup", {
      ...pointer, clientX: pointer.clientX + 25, bubbles: true,
    }));
  });
  await page.mouse.up();
  await page.setViewportSize(VIEWPORTS.mobile);
  await expect(divider).toBeHidden();
  const panel = win.locator(".selector-panel");
  const geometry = await panel.evaluate((el) => {
    const body = el.closest(".window-body");
    return { height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width,
      bodyWidth: body.getBoundingClientRect().width, basis: getComputedStyle(el).flexBasis,
      saved: el.style.width };
  });
  expect(geometry.width).toBeCloseTo(geometry.bodyWidth, 0);
  expect(geometry.height).toBeLessThanOrEqual(220);
  expect(geometry.basis).not.toBe(geometry.saved);
  diagnostics.expectClean();
});
