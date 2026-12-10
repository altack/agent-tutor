"""Intelligibility: transcribe every listening clip with Whisper and score it
against the text it was given, per language.

The word error rate (WER) is a proxy for pronunciation and for words dropped
or invented. It says nothing about tone: a flat voice can score perfectly.
Punctuation and code punctuation (the parentheses in computed(), the dot in
Object.is) are stripped from both sides, so the score reflects the speech,
not how Whisper writes code.

Runs in the OmniVoice environment, which already has transformers and
torchaudio. Writes results/asr.jsonl.
"""
from __future__ import annotations

import json
import re
import unicodedata

import soundfile as sf
import torch
from transformers import pipeline

from common import parser, texts

ASR_MODEL = "openai/whisper-large-v3-turbo"
LANG_NAMES = {"en": "english", "es": "spanish", "fr": "french", "de": "german"}


def words(s: str) -> list[str]:
    s = unicodedata.normalize("NFKC", s).lower().replace("’", "'")
    return re.sub(r"[\W_]+", " ", s).split()


def wer(ref: list[str], hyp: list[str]) -> float:
    prev = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        cur = [i] + [0] * len(hyp)
        for j, h in enumerate(hyp, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r != h))
        prev = cur
    return prev[-1] / max(len(ref), 1)


def main() -> None:
    args = parser("Whisper intelligibility scoring").parse_args()
    out = args.out
    by_id = {p["id"]: p for p in texts()["passages"]}
    clips = []
    for path in sorted((out / "results").glob("*.jsonl")):
        if path.name == "asr.jsonl":
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            if row.get("kind") == "clip" and row.get("listen"):
                clips.append(row)

    device = 0 if torch.cuda.is_available() else -1
    asr = pipeline(
        "automatic-speech-recognition",
        model=ASR_MODEL,
        dtype=torch.float16 if device == 0 else torch.float32,
        device=device,
    )
    target = out / "results" / "asr.jsonl"
    with target.open("w", encoding="utf-8") as f:
        for row in clips:
            audio, sr = sf.read(out / row["file"], dtype="float32")
            if audio.ndim > 1:
                audio = audio.mean(axis=1)
            result = asr(
                {"raw": audio, "sampling_rate": sr},
                return_timestamps=True,
                generate_kwargs={"language": LANG_NAMES[row["lang"]], "task": "transcribe"},
            )
            ref = by_id[row["passage"]]["text"][row["lang"]]
            score = {
                "engine": row["engine"],
                "variant": row["variant"],
                "lang": row["lang"],
                "passage": row["passage"],
                "file": row["file"],
                "wer": round(wer(words(ref), words(result["text"])), 4),
                "transcript": result["text"].strip(),
            }
            f.write(json.dumps(score, ensure_ascii=False) + "\n")
            print(json.dumps(score, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
