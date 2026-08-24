# Handoff

State as of **2026-08-24**, commit `84c835b`. Read `README.md` first for what the
thing *is*; this file is about picking the work back up.

## Bring the stack up

Everything runs in **WSL (Ubuntu-26.04)**, not on Windows. The Windows checkout
at `C:\Git\agent-tutor` is the authoritative git worktree; `~/agent-tutor` in
WSL is a clone whose `origin` points back at it, so commits flow Windows → WSL
with `git pull`.

```bash
wsl.exe -d Ubuntu-26.04 -e bash ~/.agent-tutor-scripts/up.sh
```

That script starts Postgres, applies migrations, starts the dev server, and
starts the builder worker. Then:

- app — http://localhost:3000, sign in `learner@agenttutor.local` / `agenttutor-dev`
- Postgres — **port 5433**, user-owned cluster at `~/pgdata` (not the apt one on 5432)
- builder worker — `pnpm builder:work`, without it Studio builds queue forever

**Postgres now starts itself.** It runs as a systemd *user* service,
`~/.config/systemd/user/agent-tutor-postgres.service`, which brings the 5433
cluster up with the WSL session. Nothing to type after a restart:

```bash
systemctl --user status agent-tutor-postgres     # check
systemctl --user restart agent-tutor-postgres    # if it ever needs a kick
```

A user service rather than a system one because enabling it needed no sudo. It
starts with the first WSL session rather than at boot; `sudo loginctl
enable-linger $USER` would make it start with the distro itself.

The dev server and the builder still do not survive a restart. Start them with
`pnpm dev` and `pnpm builder:work`.

Other helper scripts in `~/.agent-tutor-scripts/`: `restart-builder.sh`,
`http-checks.sh`, `post-restart.sh`.

## Two environment quirks

**`BOXLITE_SECCOMP=false` is required on this kernel.** WSL2
`6.18.33.2-microsoft-standard-WSL2` rejects Boxlite's host-side seccomp filter
and kills the shim with SIGSYS (exit 159) before the VM starts. It does not
touch the KVM boundary — it drops one layer of host-side defence in depth, so it
stays opt-out and must never be set in production.

**Driving WSL from Windows:** use Git Bash, not PowerShell —
`MSYS_NO_PATHCONV=1 wsl.exe -d Ubuntu-26.04 -e bash <script>`. PowerShell mangles
`$` and backslashes when bash is inlined, and `/tmp` is wiped between
invocations, so helper scripts must live under `~`.

## Where the work stopped

Phase 0 complete, most of Phase 1, and the Phase 4 Course Builder. The last
thing finished was **source ingestion** — paste, fetch a URL, upload text files —
with an SSRF guard covered by 19 offline tests.

Two seeded courses exist locally: the hand-built NgRx SignalStore (35 lessons)
and an agent-built Postgres RLS course (12 lessons, built from one pasted
document in 167 s).

## Next candidates

1. **Exercise submission UI.** The grader is proven end to end — 783 ms cold,
   32 ms warm, network denied, timeouts enforced, shell injection contained —
   but no learner can reach it. There is no editor and no submit path. This is
   the biggest gap between "works" and "usable", and Phase 2 depends on it.
   It also answers the open question the sandbox addendum ended on: how fast the
   *harness* runs, which is the entire latency budget against a 32 ms exec.
2. **Course refresh.** `courseSources.contentHash` exists to detect changed
   sources; nothing uses it. Re-running a build when sources move is §8.3's
   one-click refresh and is mostly wiring over machinery that already works.
3. **Publish-time widgets.** `readWidget` exists, the seed course ships one in
   its snapshot, nothing renders it — only the tutor's runtime `emitWidget`
   path reaches the pane.

Full list of known gaps is at the end of `README.md`.

## Things that will look like bugs and are not

- The rail lesson list is navigation only. Clicking a lesson changes what you
  *read*; it does not change progress. Progress is the tutor's to write.
- The reading pane follows the tutor until you click a lesson yourself, then it
  stops following. That is deliberate.
- A widget's own state resets on reload. It only ever existed inside the VM; the
  source is rehydrated from history, the state is not.
