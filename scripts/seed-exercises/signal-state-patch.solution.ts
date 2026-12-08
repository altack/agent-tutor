import { patchState, signalState } from "@ngrx/signals";

let nextId = 1;

export function createTodoState() {
  return signalState({ items: [], filter: "all" });
}

export function addTodo(state, text) {
  patchState(state, (s) => ({ items: [...s.items, { id: nextId++, text, done: false }] }));
}
