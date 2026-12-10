#!/usr/bin/env bash
# The Python side of lesson narration: a virtualenv with Chatterbox
# Multilingual V3, which the builder runs as narration/render.py.
#
#   bash narration/setup.sh
#
# Then point the builder at it (the script prints the line for .env):
#   NARRATION_PYTHON=$HOME/.agent-tutor/narration/bin/python
#
# The model weights (about 3.2 GB) download into the Hugging Face cache on the
# first recording, not here. NARRATION_HF_HOME in .env picks another cache.
# Needs uv (https://docs.astral.sh/uv/). Safe to re-run.
{
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
UV="${UV:-$(command -v uv || echo "$HOME/.local/bin/uv")}"
VENV="${NARRATION_VENV:-$HOME/.agent-tutor/narration}"

"$UV" python install 3.11
"$UV" venv -q --allow-existing -p 3.11 "$VENV"
# Pinned to commits: the Chatterbox repository was archived in August 2026,
# so these are the versions this app was tested with, and they will not move.
"$UV" pip install -q -p "$VENV/bin/python" \
  --overrides "$HERE/overrides.txt" \
  "chatterbox-tts @ git+https://github.com/resemble-ai/chatterbox.git@ab55923c27757c90cfcc407baa57dc25a7d25217"

"$VENV/bin/python" -c "import torch, chatterbox, soundfile as sf; assert 'MP3' in sf.available_formats(), 'libsndfile without MP3'; print('torch', torch.__version__, 'gpu', torch.cuda.is_available())"
echo "Add to .env:  NARRATION_PYTHON=$VENV/bin/python"
exit
}
