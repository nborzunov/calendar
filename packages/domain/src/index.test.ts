import assert from "node:assert/strict";
import { test } from "node:test";
import { projectDate, projectList, projectSomeday, type StoredLine } from "./lines.ts";

function line(patch: Partial<StoredLine> & Pick<StoredLine, "id" | "title">): StoredLine {
  return {
    color: "none",
    done: false,
    placement_date: "2026-09-28",
    list_id: null,
    someday: false,
    repeat: null,
    repeat_end: null,
    rank: 1,
    done_rank: null,
    ...patch,
  };
}

test("a weekday repeat skips Saturday and Sunday and keeps the weekday it started on", () => {
  const lines = [line({ id: "habit", title: "Habit", repeat: "weekdays", placement_date: "2026-09-28", color: "red" })];
  assert.equal(projectDate("2026-09-28", lines)[0]?.title, "Habit");
  assert.deepEqual(projectDate("2026-10-03", lines), []);
  assert.equal(projectDate("2026-10-05", lines)[0]?.title, "Habit");
});

test("open lines come before done lines, and Someday is not a day", () => {
  const lines = [
    line({ id: "done", title: "Done", done: true, done_rank: 1, rank: 1 }),
    line({ id: "open", title: "Open", rank: 2 }),
    line({ id: "later", title: "Later", someday: true, placement_date: null, rank: 3 }),
  ];
  assert.deepEqual(projectDate("2026-09-28", lines).map((item) => item.title), ["Open", "Done"]);
  assert.deepEqual(projectSomeday(lines).map((item) => item.title), ["Later"]);
});

test("a custom list keeps its lines off the calendar", () => {
  const lines = [
    line({ id: "milk", title: "Milk", someday: false, placement_date: null, list_id: "groceries", rank: 1 }),
    line({ id: "today", title: "Today", someday: false, placement_date: "2026-09-28", list_id: null, rank: 2 }),
  ];
  assert.deepEqual(projectList("groceries", lines).map((item) => item.title), ["Milk"]);
  assert.deepEqual(projectDate("2026-09-28", lines).map((item) => item.title), ["Today"]);
  assert.deepEqual(projectSomeday(lines), []);
});
