/**
 * Monaco's editor contributions ship as side-effect-only JavaScript with no
 * declarations — `monaco-editor` types `editor.api` and nothing under
 * `editor/contrib/`. Each import in `lib/client/monaco.ts` registers commands
 * and keybindings by being evaluated; none of them export anything, so there is
 * no type here to get wrong.
 *
 * Declared as wildcards rather than one line per file so that adding a
 * contribution to the loader is a one-line change there and none here.
 */
declare module "monaco-editor/editor/browser/*";
declare module "monaco-editor/editor/contrib/*";
declare module "monaco-editor/features/*";
declare module "monaco-editor/languages/definitions/*";
