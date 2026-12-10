"""Chatterbox Multilingual V3 (Resemble AI, MIT) on the narration benchmark passages.

Added for emotion: an `exaggeration` control sets how much feeling goes into
the delivery. Two settings, both from the README:
  balanced    exaggeration 0.5, cfg_weight 0.5, the default
  expressive  exaggeration 0.8, cfg_weight 0.3, its tip for expressive speech
              (higher exaggeration speeds speech up; lower cfg slows it back)

Voice: the model's built-in voice (conds.pt in the model repo), no other
recording. It is an English voice, and the README warns that a reference in
another language can carry its accent; the listening test will show it.

Every clip carries Resemble's inaudible Perth watermark, by design. The
repository was archived in August 2026 and is no longer maintained.
"""
from __future__ import annotations

import gc

import torch
from chatterbox.mtl_tts import ChatterboxMultilingualTTS

from common import Recorder, parser, reset_peak, seed_all, selected, system_info, timed

VARIANTS = {
    "balanced": dict(exaggeration=0.5, cfg_weight=0.5),
    "expressive": dict(exaggeration=0.8, cfg_weight=0.3),
}


def free() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def run(rec: Recorder, args, langs, passages, device: str, listen: bool, variants) -> bool:
    reset_peak()
    try:
        model, load_s = timed(lambda: ChatterboxMultilingualTTS.from_pretrained(device=device, t3_model="v3"), device)
    except torch.cuda.OutOfMemoryError as e:
        rec.write(kind="error", device=device, stage="load", error="out of GPU memory: " + str(e)[:400])
        free()
        return False
    except Exception as e:  # noqa: BLE001 - recorded, not hidden
        rec.write(kind="error", device=device, stage="load", error=repr(e)[:600])
        free()
        return False
    rec.write(kind="load", device=device, load_s=round(load_s, 2), t3_model="v3")

    ok = True
    try:
        if device == "cuda":
            model.generate("This is a short warm-up line, so the timings after it are fair.", language_id="en")
        for name in variants:
            settings = VARIANTS[name]
            for lang in langs:
                for p in passages:
                    times = []
                    wav = None
                    for _ in range(args.repeats):
                        seed_all()
                        wav, seconds = timed(
                            lambda: model.generate(p["text"][lang], language_id=lang, **settings), device
                        )
                        times.append(seconds)
                    rec.clip(variant=name, device=device, listen=listen, lang=lang, passage=p["id"],
                             audio=wav.squeeze(0).float().cpu().numpy(), sr=model.sr, times=times, **settings)
    except torch.cuda.OutOfMemoryError as e:
        rec.write(kind="error", device=device, stage="generate", error="out of GPU memory: " + str(e)[:400])
        ok = False
    finally:
        del model
        free()
    return ok


def main() -> None:
    args = parser("Chatterbox Multilingual V3").parse_args()
    langs, passages = selected(args)
    rec = Recorder(args.out, "chatterbox")
    rec.write(kind="system", model="ResembleAI/chatterbox (multilingual v3)", license="MIT", **system_info())
    gpu_ok = False
    if torch.cuda.is_available():
        gpu_ok = run(rec, args, langs, passages, "cuda", listen=True, variants=list(VARIANTS))
    if not args.no_cpu:
        intro = [p for p in passages if p["id"] == "intro"] or passages[:1]
        run(rec, args, langs[:1], intro, "cpu", listen=not gpu_ok, variants=["balanced"])


if __name__ == "__main__":
    main()
