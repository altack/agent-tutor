"""Fun-CosyVoice 3 0.5B (Alibaba FunAudioLLM, Apache-2.0) on the narration
benchmark passages.

Added for emotion: it follows spoken-style instructions. Its supported list
(cosyvoice/utils/common.py) includes saying a sentence very happily, sadly,
angrily, loudly or very softly. Variants:

  voice    the voice of a stock prompt clip that ships with the repository
           (asset/), reading the text as written (cross-lingual mode, since
           the clip is not in the target language)
  matched  the same voice with the instruction that fits the passage: praise
           said very happily, the gentle correction said very softly. Only
           those two passages have a matching instruction, so only they get
           this variant.

CosyVoice needs a voice prompt for every generation. The prompt is the demo
clip its own examples use (asset/zero_shot_prompt.wav, a short line from an
unnamed Chinese speaker), so expect an accent in other languages. The other
clip in asset/ is a recording of a well-known public figure and is
deliberately not used: cloning a real person's voice needs their consent. Run from the CosyVoice checkout, which setup.sh clones to
~/tts-bench/src/CosyVoice (the package is not on PyPI).
"""
from __future__ import annotations

import gc
import os
import sys
from pathlib import Path

SRC = Path(os.environ.get("COSYVOICE_SRC", Path.home() / "tts-bench" / "src" / "CosyVoice"))
MODEL = Path(os.environ.get("COSYVOICE_MODEL", Path.home() / "tts-bench" / "models" / "Fun-CosyVoice3-0.5B"))
sys.path[:0] = [str(SRC), str(SRC / "third_party" / "Matcha-TTS")]

import numpy as np  # noqa: E402
import torch  # noqa: E402
from cosyvoice.cli.cosyvoice import AutoModel  # noqa: E402

from common import Recorder, parser, reset_peak, seed_all, selected, system_info, timed  # noqa: E402

PREFIX = "You are a helpful assistant.<|endofprompt|>"
# From the supported instruction list; the Chinese one reads "say this sentence very happily".
MATCHED = {
    "praise": "You are a helpful assistant. 请非常开心地说一句话。<|endofprompt|>",
    "nudge": "You are a helpful assistant. Please say a sentence in a very soft voice.<|endofprompt|>",
}


def collect(gen) -> np.ndarray:
    return np.concatenate([chunk["tts_speech"].squeeze(0).float().cpu().numpy() for chunk in gen])


def free() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def run(rec: Recorder, args, langs, passages, device: str, listen: bool, prompt: str, matched: bool) -> None:
    reset_peak()
    fp16 = device == "cuda"
    try:
        model, load_s = timed(lambda: AutoModel(model_dir=str(MODEL), fp16=fp16), device)
    except Exception as e:  # noqa: BLE001 - recorded, not hidden
        rec.write(kind="error", device=device, stage="load", error=repr(e)[:600])
        free()
        return
    rec.write(kind="load", device=device, load_s=round(load_s, 2), fp16=fp16, prompt=Path(prompt).name)
    sr = model.sample_rate
    try:
        if device == "cuda":
            collect(model.inference_cross_lingual(PREFIX + "This is a short warm-up line.", prompt, stream=False))
        for lang in langs:
            for p in passages:
                jobs = [("voice", lambda: model.inference_cross_lingual(PREFIX + p["text"][lang], prompt, stream=False))]
                if matched and p["id"] in MATCHED:
                    instruct = MATCHED[p["id"]]
                    jobs.append(("matched", lambda: model.inference_instruct2(p["text"][lang], instruct, prompt, stream=False)))
                for variant, job in jobs:
                    times = []
                    audio = None
                    for _ in range(args.repeats):
                        seed_all()
                        audio, seconds = timed(lambda: collect(job()), device)
                        times.append(seconds)
                    rec.clip(variant=variant, device=device, listen=listen, lang=lang, passage=p["id"],
                             audio=audio, sr=sr, times=times)
    except torch.cuda.OutOfMemoryError as e:
        rec.write(kind="error", device=device, stage="generate", error="out of GPU memory: " + str(e)[:400])
    finally:
        del model
        free()


def main() -> None:
    p = parser("Fun-CosyVoice 3 0.5B")
    p.add_argument("--prompt", default=str(SRC / "asset" / "zero_shot_prompt.wav"), help="stock voice prompt clip")
    args = p.parse_args()
    langs, passages = selected(args)
    rec = Recorder(args.out, "cosyvoice")
    rec.write(kind="system", model="FunAudioLLM/Fun-CosyVoice3-0.5B-2512", license="Apache-2.0", **system_info())
    gpu = torch.cuda.is_available()
    if gpu:
        run(rec, args, langs, passages, "cuda", listen=True, prompt=args.prompt, matched=True)
    if not args.no_cpu:
        intro = [x for x in passages if x["id"] == "intro"] or passages[:1]
        run(rec, args, langs[:1], intro, "cpu", listen=not gpu, prompt=args.prompt, matched=False)


if __name__ == "__main__":
    main()
