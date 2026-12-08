// Grades lesson 17's exercise. Runs in the course's grader image beside the
// learner's solution.ts. Every assertion message is written for the learner:
// it is what the exercise panel shows and what the tutor explains.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Injector } from "@angular/core";
import { patchState } from "@ngrx/signals";
import { unprotected } from "@ngrx/signals/testing";
import { TodoStore } from "./solution.ts";

type Todo = { id: number; text: string; done: boolean };

const todos = (): Todo[] => [
  { id: 1, text: "Write the test", done: false },
  { id: 2, text: "Ship it", done: true },
];

/** The store as Angular would provide it, seeded past its protected state. */
function storeWith(items: Todo[]) {
  const store = Injector.create({ providers: [TodoStore] }).get(TodoStore);
  patchState(unprotected(store), { items });
  return store;
}

test("the store has a toggle(id) method", () => {
  const store = storeWith(todos());
  assert.equal(typeof store.toggle, "function", "add toggle(id) to the object withMethods returns");
});

test("toggle(id) flips done on the matching todo", () => {
  const store = storeWith(todos());
  store.toggle(1);
  assert.equal(store.items().find((t) => t.id === 1)?.done, true);
});

test("toggle(id) leaves the other todos alone", () => {
  const store = storeWith(todos());
  store.toggle(1);
  assert.deepEqual(store.items().find((t) => t.id === 2), todos()[1]);
});

test("toggling twice puts it back", () => {
  const store = storeWith(todos());
  store.toggle(2);
  store.toggle(2);
  assert.deepEqual(store.items(), todos());
});

test("toggle(id) builds new objects instead of changing the old ones", () => {
  const store = storeWith(todos());
  const before = store.items();
  store.toggle(1);
  assert.notEqual(store.items(), before, "items() is still the same array — build a new one with map()");
  assert.equal(before[0].done, false, "the original todo changed — copy it: { ...todo, done: !todo.done }");
});

test("an id that matches nothing changes nothing", () => {
  const store = storeWith(todos());
  store.toggle(99);
  assert.deepEqual(store.items(), todos());
});
