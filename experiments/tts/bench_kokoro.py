"""Kokoro-82M (hexgrad, Apache-2.0) on the narration benchmark passages.

Kokoro ships voices for English, Spanish and French and none for German
(VOICES.md), so German is recorded as unsupported rather than read through
another language's voice. Its voices are the stock ones in the model repo.

Text is split by sentence and Kokoro yields audio per sentence, so the time
to the first sentence is recorded as well: it is what a learner waits before
hearing anything if narration streams.
"""
from __future__ import annotations

import time

import numpy as np
import torch
from kokoro import KModel, KPipeline

from common import Recorder, parser, reset_peak, seed_all, selected, sync, system_info, timed

REPO = "hexgrad/Kokoro-82M"
SR = 24000
SENTENCES = r"(?<=[.!?])\s+"
# Language code for misaki's G2P, then voices: the best-graded female voice
# and a male one where the language has both.
VOICES = {
    "en": ("a", ["af_heart", "am_michael"]),
    "es": ("e", ["ef_dora", "em_alex"]),
    "fr": ("f", ["ff_siwis"]),
}


def synth(pipe: KPipeline, text: str, voice: str, device: str):
    sync(device)
    t0 = time.perf_counter()
    first = None
    chunks = []
    for result in pipe(text, voice=voice, speed=1, split_pattern=SENTENCES):
        if result.audio is None:
            continue
        chunks.append(result.audio.detach().float().cpu().numpy())
        if first is None:
            first = time.perf_counter() - t0
    sync(device)
    return np.concatenate(chunks), time.perf_counter() - t0, first


def main() -> None:
    args = parser("Kokoro-82M").parse_args()
    langs, passages = selected(args)
    rec = Recorder(args.out, "kokoro")
    rec.write(kind="system", model=REPO, license="Apache-2.0", **system_info())
    for lang in langs:
        if lang not in VOICES:
            rec.write(kind="skip", lang=lang, reason="Kokoro has no voice for this language")

    gpu = torch.cuda.is_available()
    devices = (["cuda"] if gpu else []) + ([] if args.no_cpu else ["cpu"])
    for device in devices:
        reset_peak()
        model, load_s = timed(lambda: KModel(repo_id=REPO).to(device).eval(), device)
        rec.write(kind="load", device=device, load_s=round(load_s, 2))
        listen = device == "cuda" or not gpu
        for lang in langs:
            if lang not in VOICES:
                continue
            code, voices = VOICES[lang]
            pipe = KPipeline(lang_code=code, repo_id=REPO, model=model)
            for voice in voices:
                # Warm-up: the first call loads the voice pack and the G2P.
                synth(pipe, passages[0]["text"][lang], voice, device)
                for p in passages:
                    times, firsts = [], []
                    for _ in range(args.repeats):
                        seed_all()
                        audio, seconds, first = synth(pipe, p["text"][lang], voice, device)
                        times.append(seconds)
                        firsts.append(first)
                    rec.clip(
                        variant=voice,
                        device=device,
                        listen=listen,
                        lang=lang,
                        passage=p["id"],
                        audio=audio,
                        sr=SR,
                        times=times,
                        first_audio_s=sorted(firsts)[len(firsts) // 2],
                    )
        del model
        if gpu:
            torch.cuda.empty_cache()


if __name__ == "__main__":
    main()
