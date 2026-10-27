import type { Action } from "svelte/action";

export type PageSwipeParams = {
  enabled?: boolean;
  mode: "center" | "free";
  /** Scrollable element when the gesture starts outside it, such as the week heading. */
  target?: HTMLElement | null;
};

type Hold = { held: boolean };

const holds = new WeakMap<HTMLElement, Hold>();

export function holdOf(node: HTMLElement): Hold {
  let hold = holds.get(node);
  if (!hold) {
    hold = { held: false };
    holds.set(node, hold);
  }
  return hold;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function ignored(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  // The week bar is a navbar so it matches Day and Settings, and it still swipes between weeks.
  if (target.closest(".week-nav")) return !!target.closest("input, textarea, select");
  return !!target.closest(
    "input, textarea, select, .handle, .more, .add-toggle, .list-pip, .list-plus, .actions-modal, .sheet-modal, .dialog, .calendar, .navbar, .toolbar",
  );
}

function glide(el: HTMLElement, left: number, done: () => void) {
  let finished = false;
  let timer = 0;
  const finish = () => {
    if (finished) return;
    finished = true;
    el.removeEventListener("scrollend", finish);
    window.clearTimeout(timer);
    el.scrollLeft = left;
    done();
  };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || Math.abs(el.scrollLeft - left) < 1) {
    finish();
    return;
  }
  timer = window.setTimeout(finish, 480);
  el.addEventListener("scrollend", finish);
  el.scrollTo({ left, behavior: "smooth" });
}

export const pageSwipe: Action<HTMLElement, PageSwipeParams> = (node, params) => {
  let current: PageSwipeParams = params ?? { mode: "center" };
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let lastX = 0;
  let lastT = 0;
  let velocity = 0;
  let tracking = false;
  let moved = false;
  let scroller: HTMLElement | null = null;

  node.classList.add("swipe-surface");

  function scrollerOf() {
    return current.target === undefined ? node : current.target;
  }

  function unlisten() {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    window.removeEventListener("blur", onBlur);
  }

  function onBlur() {
    if (pointerId === null) return;
    up(new PointerEvent("pointercancel", { pointerId }));
  }

  function down(event: PointerEvent) {
    if (current.enabled === false || event.button !== 0) return;
    if (pointerId !== null) up(new PointerEvent("pointercancel", { pointerId }));
    if (ignored(event.target)) return;
    const next = scrollerOf();
    if (!next || next.clientWidth === 0) return;
    pointerId = event.pointerId;
    scroller = next;
    startX = lastX = event.clientX;
    startY = event.clientY;
    startLeft = next.scrollLeft;
    lastT = event.timeStamp;
    velocity = 0;
    tracking = true;
    moved = false;
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", onBlur);
  }

  function move(event: PointerEvent) {
    if (!tracking || event.pointerId !== pointerId || !scroller) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!moved) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        tracking = false;
        pointerId = null;
        unlisten();
        return;
      }
      moved = true;
      holdOf(scroller).held = true;
      node.classList.add("is-swiping");
      scroller.classList.add("is-swiping");
    }
    const dt = event.timeStamp - lastT;
    if (dt > 0) velocity = (event.clientX - lastX) / dt;
    lastX = event.clientX;
    lastT = event.timeStamp;
    const width = scroller.clientWidth;
    const max = current.mode === "center" ? width * 2 : Math.max(0, scroller.scrollWidth - width);
    scroller.scrollLeft = clamp(startLeft - dx, 0, max);
    event.preventDefault();
  }

  function up(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    const didMove = moved;
    const dx = event.clientX - startX;
    const speed = velocity;
    const el = scroller;
    tracking = false;
    pointerId = null;
    moved = false;
    unlisten();
    if (!didMove || !el) return;
    const kill = (click: MouseEvent) => {
      click.preventDefault();
      click.stopPropagation();
      window.removeEventListener("click", kill, true);
    };
    window.addEventListener("click", kill, true);
    window.setTimeout(() => window.removeEventListener("click", kill, true), 400);

    const width = el.clientWidth;
    const threshold = Math.min(88, width * 0.22);
    const fling = Math.abs(speed) > 0.45;
    const release = () => {
      el.classList.remove("is-swiping");
      node.classList.remove("is-swiping");
      holdOf(el).held = false;
    };

    if (current.mode === "center") {
      let left = width;
      if (dx <= -threshold || (fling && speed < 0 && dx < -16)) left = width * 2;
      else if (dx >= threshold || (fling && speed > 0 && dx > 16)) left = 0;
      glide(el, left, () => {
        release();
        el.dispatchEvent(new Event("scrollend"));
      });
      return;
    }

    const maxIndex = Math.max(0, Math.round(el.scrollWidth / width) - 1);
    const startIndex = clamp(Math.round(startLeft / width), 0, maxIndex);
    let index = clamp(Math.round(el.scrollLeft / width), 0, maxIndex);
    if (Math.abs(dx) < threshold) {
      if (fling && speed < 0 && dx < -16) index = startIndex + 1;
      else if (fling && speed > 0 && dx > 16) index = startIndex - 1;
      else index = startIndex;
    }
    glide(el, clamp(index, 0, maxIndex) * width, release);
  }

  node.addEventListener("pointerdown", down);
  return {
    update(next: PageSwipeParams) {
      current = next;
    },
    destroy() {
      unlisten();
      node.removeEventListener("pointerdown", down);
      node.classList.remove("swipe-surface", "is-swiping");
      if (scroller) {
        scroller.classList.remove("is-swiping");
        holdOf(scroller).held = false;
      }
    },
  };
};
