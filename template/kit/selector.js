// Selector windows: an explorer-style list on the left and a viewer panel on
// the right, like the Projects / Writing / Creative Work windows. Use
// `selectorWindowBody` in an app's render() and `mountSelectorWindow` in its
// mount(); set `window.resizable: true` and `className: "selector-window"`.
//
//   selectorWindowBody([
//     { id: "one", title: "First", description: "Spring 2026", icon: "assets/…ico", html: "<p>…</p>" },
//   ])

import { canStartGesture, gestureAxis, startGesture } from "./gesture.js";
import { escapeHtml, clamp } from "./util.js";
import { selectWindowTab } from "./windows.js";

const normalizeItem = (item, index) => {
  if (!item?.id || !item.title) throw new TypeError(`Selector item ${index} needs an id and a title`);
  return item;
};

export const selectorWindowBody = (rawItems, { listLabel = "Sections" } = {}) => {
  const items = rawItems.map(normalizeItem);
  const list = items
    .map(
      (item, index) => `
        <li role="presentation">
          <button class="selector-item${index === 0 ? " is-active" : ""}" type="button" role="tab" data-view="${escapeHtml(item.id)}" aria-selected="${index === 0}">
            ${item.icon ? `<img class="selector-thumb${item.iconClassName ? ` ${escapeHtml(item.iconClassName)}` : ""}" src="${escapeHtml(item.icon)}" alt="" />` : '<span class="selector-thumb"></span>'}
            <span>
              <span class="selector-title">${escapeHtml(item.title)}</span>
              ${item.description ? `<span class="selector-desc">${item.description}</span>` : ""}
            </span>
          </button>
        </li>`
    )
    .join("");
  const panels = items
    .map(
      (item, index) => `
        <div class="viewer-content${index === 0 ? "" : " is-hidden"}" data-view="${escapeHtml(item.id)}" role="tabpanel">
          ${item.html ?? ""}
        </div>`
    )
    .join("");
  return `
    <div class="selector-panel">
      <ul class="selector-list" role="tablist" aria-label="${escapeHtml(listLabel)}">${list}</ul>
    </div>
    <div class="panel-divider" role="separator" aria-orientation="vertical"></div>
    <div class="viewer-panel">${panels}</div>`;
};

/** Binds tab switching and the draggable divider. Returns `{ select(id) }`. */
export const mountSelectorWindow = (win, { onTabChange } = {}) => {
  const body = win.querySelector(".window-body");
  const selectorPanel = win.querySelector(".selector-panel");
  const divider = win.querySelector(".panel-divider");
  win.querySelectorAll(".selector-item").forEach((button) => {
    button.addEventListener("click", () => {
      const viewId = button.getAttribute("data-view");
      selectWindowTab(win, viewId);
      onTabChange?.(viewId, win);
    });
  });
  if (divider && selectorPanel && body) {
    divider.addEventListener("pointerdown", (event) => {
      if (!canStartGesture(event)) return;
      event.preventDefault();
      const bodyRect = body.getBoundingClientRect();
      const startWidth = selectorPanel.getBoundingClientRect().width;
      const maxWidth = clamp(Math.min(bodyRect.width * 0.52, bodyRect.width - 220), 160, 420);
      // Short windows can start below 160px. Never jump on the first pixel.
      const resizeWidth = gestureAxis(startWidth, event.clientX, Math.min(startWidth, 160), Math.max(startWidth, maxWidth));
      let width = startWidth;
      win.classList.add("is-panel-resizing");
      document.body.classList.add("is-resizing-panel");
      startGesture(win, divider, event, {
        move(pointer) {
          width = resizeWidth(pointer.clientX);
        },
        render() {
          selectorPanel.style.width = `${width}px`;
          selectorPanel.classList.toggle("is-resized", true);
        },
        finish() {
          win.classList.remove("is-panel-resizing");
          document.body.classList.remove("is-resizing-panel");
        },
      });
    });
  }
  return Object.freeze({
    select: (viewId) => {
      selectWindowTab(win, viewId);
      onTabChange?.(viewId, win);
    },
  });
};
