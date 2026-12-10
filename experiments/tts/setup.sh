#!/usr/bin/env bash
# Narration benchmark: environments for the open-source TTS models under test.
# One virtualenv each, because their pinned dependencies conflict (torch 2.3,
# 2.6 and 2.8; transformers 4 and 5; Kokoro needs Python below 3.14).
#
#   bash experiments/tts/setup.sh              everything
#   bash experiments/tts/setup.sh chatterbox   one model: kokoro, omnivoice, dia, chatterbox, cosyvoice
#
# Everything heavy (wheels, model weights, audio) lives under ~/tts-bench,
# outside the repository. Run inside WSL. Safe to re-run: done steps are no-ops.
set -euo pipefail
# Braces: bash reads the whole script before running it, so editing this file
# while a run is going cannot make bash re-read shifted lines and rerun a step.
{

E="$(cd "$(dirname "$0")" && pwd)"
UV="$HOME/.local/bin/uv"
B="$HOME/tts-bench"
export HF_HOME="$B/hf"
mkdir -p "$B/venv" "$B/hf" "$B/out" "$B/src" "$B/models"

ONLY="${1:-all}"
want() { [ "$ONLY" = all ] || [ "$ONLY" = "$1" ]; }
step() { printf '\n== %s  (%s)\n' "$*" "$(date +%T)"; }
venv() { "$UV" venv -q --allow-existing "$@"; }
pipi() { local env=$1; shift; "$UV" pip install -q -p "$B/venv/$env/bin/python" "$@"; }

step "python 3.12, 3.11, 3.10"
"$UV" python install 3.12 3.11 3.10

if want kokoro; then
  step "kokoro"
  # --seed puts pip in the venv: misaki fetches its spaCy English model with
  # pip the first time it runs.
  venv --seed -p 3.12 "$B/venv/kokoro"
  pipi kokoro "torch==2.8.0" "kokoro>=0.9.4" soundfile
fi

if want omnivoice; then
  step "omnivoice"
  venv -p 3.12 "$B/venv/omnivoice"
  pipi omnivoice "torch==2.8.0" "torchaudio==2.8.0" omnivoice soundfile
fi

if want dia; then
  step "dia"
  venv -p 3.11 "$B/venv/dia"
  # The distribution is named nari-tts; the module it installs is `dia`.
  pipi dia "nari-tts @ git+https://github.com/nari-labs/dia.git"
fi

if want chatterbox; then
  step "chatterbox"
  venv -p 3.11 "$B/venv/chatterbox"
  # From source: Multilingual V3 is newer than the last PyPI release.
  pipi chatterbox "chatterbox-tts @ git+https://github.com/resemble-ai/chatterbox.git"
fi

if want cosyvoice; then
  step "cosyvoice"
  # Not on PyPI: run from a checkout (with the Matcha-TTS submodule).
  if [ ! -d "$B/src/CosyVoice/.git" ]; then
    git clone -q --recursive https://github.com/FunAudioLLM/CosyVoice.git "$B/src/CosyVoice"
  fi
  git -C "$B/src/CosyVoice" submodule update -q --init --recursive
  venv -p 3.10 "$B/venv/cosyvoice"
  pipi cosyvoice -r "$E/cosyvoice-requirements.txt" --build-constraints "$E/cosyvoice-build-constraints.txt"
  # pyworld has no wheel for Python 3.10 and needs a C compiler. CosyVoice
  # imports it at load time but calls it only to prepare training data, so a
  # stub that refuses to run stands in for it.
  site=$("$B/venv/cosyvoice/bin/python" -c "import sysconfig; print(sysconfig.get_paths()['purelib'])")
  cat > "$site/pyworld.py" <<'PY'
"""Stand-in for pyworld (not installable here): CosyVoice imports it, but only training calls it."""


def _unavailable(*args, **kwargs):
    raise RuntimeError("pyworld is not installed: it is only needed to prepare training data")


harvest = dio = stonemask = _unavailable
PY
  # Only what inference loads: not the RL variant of the LLM, the batch
  # tokenizer or the TensorRT source graph (about 4 GB saved).
  "$B/venv/cosyvoice/bin/python" - <<'PY'
import os
from huggingface_hub import snapshot_download
snapshot_download(
    "FunAudioLLM/Fun-CosyVoice3-0.5B-2512",
    local_dir=os.path.expanduser("~/tts-bench/models/Fun-CosyVoice3-0.5B"),
    ignore_patterns=["llm.rl.pt", "*.batch.onnx", "flow.decoder.estimator.fp32.onnx"],
)
PY
fi

step "check"
for e in kokoro omnivoice dia chatterbox cosyvoice; do
  py="$B/venv/$e/bin/python"
  if [ -x "$py" ]; then
    "$py" -c "import torch; print('$e', 'torch', torch.__version__, 'cuda', torch.version.cuda, 'gpu', torch.cuda.is_available())"
  fi
done
echo SETUP_DONE
exit
}
