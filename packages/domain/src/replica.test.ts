import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, emptyReplica, merge, newerThan, viewDay, viewWeek, type Replica } from "./replica.ts";

const NOW = new Date("2026-09-28T10:00:00.000Z");

function mint(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function withSomeday(replica: Replica = emptyReplica()): Replica {
  const ensured = apply(replica, { type: "ensure-someday" }, NOW, mint("someday"));
  if ("error" in ensured) throw new Error(ensured.error);
  return ensured.replica;
}

test("a higher revision wins, and the authoritative someday list is kept", () => {
  const server = withSomeday();
  const client = withSomeday();
  const serverSomeday = server.lists[0].id;
  const created = apply(client, { type: "create-entry", id: "sail", place: { listId: client.lists[0].id }, title: "Sail" }, NOW, mint("entry"));
  if ("error" in created) throw new Error(created.error);
  const renamed = apply(server, { type: "patch-entry", id: "missing", patch: { title: "Nope" } }, NOW, mint("entry"));
  assert.equal("error" in renamed, true);
  const merged = merge(server, created.replica);
  assert.equal(merged.lists.filter((list) => list.someday).length, 1);
  assert.equal(merged.lists.find((list) => list.someday)?.id, serverSomeday);
  assert.equal(viewWeek(merged, "2026-09-28", NOW)?.someday[0]?.title, "Sail");
});

test("a local revision stays ahead after the remote clock moves past it", () => {
  const server = withSomeday();
  const client = withSomeday();
  const edited = apply(client, { type: "create-entry", id: "milk", place: { date: "2026-09-28" }, title: "Milk" }, NOW, mint("entry"));
  if ("error" in edited) throw new Error(edited.error);
  const remote = { ...server, time: edited.replica.time + 3 };
  const merged = merge(remote, edited.replica);
  assert.equal(merged.time, remote.time);
  assert.equal(newerThan(edited.replica, remote), true);
  assert.equal(newerThan(merged, remote), true);
  assert.equal(viewDay(merged, "2026-09-28", NOW)?.entries[0]?.title, "Milk");
});

test("next-day carry moves yesterday's unfinished one-offs once", () => {
  let replica = withSomeday();
  const selected = apply(replica, { type: "set-carry", carry: "next-day" }, NOW, mint("id"));
  if ("error" in selected) throw new Error(selected.error);
  replica = selected.replica;
  const first = apply(replica, { type: "create-entry", id: "first", place: { date: "2026-09-27" }, title: "First" }, NOW, mint("id"));
  if ("error" in first) throw new Error(first.error);
  const second = apply(first.replica, { type: "create-entry", id: "second", place: { date: "2026-09-27" }, title: "Second" }, NOW, mint("id"));
  if ("error" in second) throw new Error(second.error);
  const carried = apply(second.replica, { type: "carry" }, NOW, mint("id"));
  if ("error" in carried) throw new Error(carried.error);
  assert.deepEqual(viewDay(carried.replica, "2026-09-27", NOW)?.entries.map((entry) => entry.title), []);
  assert.deepEqual(viewDay(carried.replica, "2026-09-28", NOW)?.entries.map((entry) => entry.title), ["First", "Second"]);
  const again = apply(carried.replica, { type: "carry" }, NOW, mint("id"));
  if ("error" in again) throw new Error(again.error);
  assert.equal(again.replica, carried.replica);
});
