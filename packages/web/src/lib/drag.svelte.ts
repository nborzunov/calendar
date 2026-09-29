import type { Line } from "./api";

type DropHandler = (lineId: string, from: string, to: string) => void;

const DOCK_LEAVE_MS = 220;

class DragState {
  active = $state(false);
  hover = $state<string | null>(null);
  color = $state("none");
  #leaveTimer = 0;
  #onDrop: DropHandler | null = null;

  setDropHandler(handler: DropHandler | null) {
    this.#onDrop = handler;
  }

  start(line: Line) {
    this.#clearLeave();
    this.active = true;
    this.color = line.color;
    this.hover = null;
    document.documentElement.classList.add("is-dragging");
  }

  end() {
    this.#clearLeave();
    this.active = false;
    this.hover = null;
    document.documentElement.classList.remove("is-dragging", "is-drag-square");
  }

  hoverDay(date: string) {
    this.#clearLeave();
    this.hover = date;
  }

  leaveDay(date: string) {
    if (this.hover !== date) return;
    this.#clearLeave();
    this.#leaveTimer = window.setTimeout(() => {
      this.hover = null;
      this.#leaveTimer = 0;
    }, DOCK_LEAVE_MS);
  }

  dropOnDay(lineId: string, from: string, to: string) {
    this.#onDrop?.(lineId, from, to);
    this.end();
  }

  #clearLeave() {
    window.clearTimeout(this.#leaveTimer);
    this.#leaveTimer = 0;
  }
}

export const drag = new DragState();
