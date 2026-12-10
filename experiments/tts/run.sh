#!/usr/bin/env bash
# Run the narration benchmark end to end inside WSL, after setup.sh:
#   bash experiments/tts/run.sh            everything
#   bash experiments/tts/run.sh kokoro     one step: kokoro, omnivoice, dia, chatterbox,
#                                          cosyvoice, asr, report
# Each model runs in its own environment; one failing does not stop the rest.
# Logs: ~/tts-bench/out/logs. Report: ~/tts-bench/out/index.html.
set -uo pipefail
# Braces: bash reads the whole script before running it, so editing this file
# while a run is going cannot make bash re-read shifted lines and rerun a step.
{

E="$(cd "$(dirname "$0")" && pwd)"
B="$HOME/tts-bench"
OUT="$B/out"
export HF_HOME="$B/hf" PYTHONUNBUFFERED=1
# Transformers 5 swaps layers for community Triton kernels fetched from the
# Hub when the `kernels` package is present (OmniVoice pulls it in). Triton
# then needs a C compiler to build them, which this machine does not have, and
# the benchmark should measure the models as published anyway.
export USE_HUB_KERNELS=NO
mkdir -p "$OUT/logs"

step() { printf '\n== %s  (%s)\n' "$*" "$(date +%T)"; }
run() {
  local env=$1 script=$2
  shift 2
  step "$script"
  "$B/venv/$env/bin/python" "$E/$script" --out "$OUT" "$@" > "$OUT/logs/${script%.py}.log" 2>&1
  local code=$?
  # The short version here; everything is in the log.
  grep -E '"kind": "(load|error|skip|prompt)"|Traceback|Error:' "$OUT/logs/${script%.py}.log" | cut -c1-300
  echo "exit $code, $(grep -c '"kind": "clip"' "$OUT/logs/${script%.py}.log") clips"
}

ONLY="${1:-all}"
want() { [ "$ONLY" = all ] || [ "$ONLY" = "$1" ]; }
want kokoro && run kokoro bench_kokoro.py --repeats 3
want omnivoice && run omnivoice bench_omnivoice.py
want dia && run dia bench_dia.py
want chatterbox && run chatterbox bench_chatterbox.py
want cosyvoice && run cosyvoice bench_cosyvoice.py
want asr && run omnivoice score_asr.py
step "report"
python3 "$E/report.py" --out "$OUT"
echo "Serve it:  python3 -m http.server 8790 -d $OUT   then open http://localhost:8790"
echo RUN_DONE
exit
}
