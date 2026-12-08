import { patchState, signalStore, withMethods, withState } from "@ngrx/signals";

export const TodoStore = signalStore(
  withState({ items: [] }),
  withMethods((store) => ({
    toggle(id) {
      patchState(store, {
        items: store.items().map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
      });
    },
  })),
);
