// Grades lesson 11's exercise. Runs in the course's grader image beside the
// learner's solution.ts. Every assertion message is written for the learner:
// it is what the exercise panel shows and what the tutor explains.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSignal } from "@angular/core";
import { addTodo, createTodoState } from "./solution.ts";

test("createTodoState() starts with no items and the 'all' filter", () => {
  const state = createTodoState();
  assert.ok(state, "createTodoState() returned nothing — return the signalState");
  assert.deepEqual(state.items(), []);
  assert.equal(state.filter(), "all");
});

test("the state is a signalState", () => {
  const state = createTodoState();
  assert.ok(isSignal(state.items), "state.items should be a signal — build the state with signalState()");
});

test("addTodo() appends a todo with an id, the text, and done: false", () => {
  const state = createTodoState();
  addTodo(state, "Buy milk");
  const items = state.items();
  assert.equal(items.length, 1, "expected exactly one todo after one addTodo()");
  assert.equal(items[0].text, "Buy milk");
  assert.equal(items[0].done, false);
  assert.notEqual(items[0].id, undefined, "the new todo needs an id");
});

test("two todos get different ids", () => {
  const state = createTodoState();
  addTodo(state, "a");
  addTodo(state, "b");
  const [first, second] = state.items();
  assert.notEqual(first.id, second.id);
});

test("addTodo() builds a new array instead of changing the old one", () => {
  const state = createTodoState();
  addTodo(state, "a");
  const before = state.items();
  addTodo(state, "b");
  assert.equal(before.length, 1, "the previous array changed — spread it ([...items, todo]) instead of push()");
  assert.notEqual(state.items(), before);
});

test("addTodo() leaves the filter alone", () => {
  const state = createTodoState();
  addTodo(state, "a");
  assert.equal(state.filter(), "all", "patch only items — patchState merges, it does not replace");
});
