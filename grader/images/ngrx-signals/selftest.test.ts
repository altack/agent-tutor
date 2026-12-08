// Run by `pnpm grader:image` against the image it just built, through the real
// grader port. Each test is one thing a graded NgRx exercise depends on, so a
// broken image fails here, named, instead of in front of a learner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Injector } from "@angular/core";
import { patchState, signalState, signalStore, withMethods, withState } from "@ngrx/signals";
import { unprotected } from "@ngrx/signals/testing";

test("TypeScript runs without a build step", () => {
  const n: number = 2;
  assert.equal(n * 2, 4);
});

test("signalState and patchState work outside Angular", () => {
  const state = signalState({ items: [] as string[] });
  patchState(state, (s) => ({ items: [...s.items, "a"] }));
  assert.deepEqual(state.items(), ["a"]);
});

test("a signalStore resolves through an Injector (JIT compiler preloaded)", () => {
  const Store = signalStore(
    withState({ count: 1 }),
    withMethods((store) => ({
      bump() {
        patchState(store, { count: store.count() + 1 });
      },
    })),
  );
  const store = Injector.create({ providers: [Store] }).get(Store);
  store.bump();
  assert.equal(store.count(), 2);
});

test("tests can seed protected store state", () => {
  const Store = signalStore(withState({ items: [] as number[] }));
  const store = Injector.create({ providers: [Store] }).get(Store);
  patchState(unprotected(store), { items: [1] });
  assert.deepEqual(store.items(), [1]);
});
