"""OmniVoice (k2-fsa, Apache-2.0) on the narration benchmark passages.

Variants, all with synthetic voices (no recording of a real person is used):

  design-32    the voice is described in words (`instruct`), 32 decoding steps
               (the default)
  narrator-32  one fixed narrator per language: a short reference line is read
               once in the designed voice, and that clip becomes the voice
               prompt for every passage. This is how a product would keep the
               same narrator across a lesson, since a described voice can come
               out differently from one passage to the next.
  narrator-16  the same narrator at 16 steps, the docs' faster setting
  design-16 on the CPU, for the intro passage in the first two languages,
               to see whether narration needs a GPU at all
"""
from __future__ import annotations

import gc

import soundfile as sf
import torch
from omnivoice import OmniVoice

from common import Recorder, parser, reset_peak, seed_all, selected, system_info, texts, timed

REPO = "k2-fsa/OmniVoice"
SR = 24000
# Accent attributes only apply to English text (docs/voice-design.md).
INSTRUCT = {"en": "female, young adult, moderate pitch, american accent"}
DEFAULT_INSTRUCT = "female, young adult, moderate pitch"


def instruct_for(lang: str) -> str:
    return INSTRUCT.get(lang, DEFAULT_INSTRUCT)


def generate(model, device: str, repeats: int, **kw):
    times = []
    audio = None
    for _ in range(repeats):
        seed_all()
        out, seconds = timed(lambda: model.generate(**kw), device)
        audio = out[0]
        times.append(seconds)
    return audio, times


def load(rec: Recorder, device: str, dtype):
    reset_peak()
    try:
        model, load_s = timed(lambda: OmniVoice.from_pretrained(REPO, device_map=device, dtype=dtype), device)
    except Exception as e:  # noqa: BLE001 - recorded, not hidden
        rec.write(kind="error", device=device, stage="load", error=repr(e)[:600])
        return None
    rec.write(kind="load", device=device, load_s=round(load_s, 2), dtype=str(dtype))
    return model


def gpu_run(rec: Recorder, args, langs, passages) -> None:
    device = "cuda:0"
    model = load(rec, device, torch.float16)
    if model is None:
        return
    ref = texts()["reference"]
    try:
        # Warm-up: first call builds kernels and caches.
        model.generate(text=ref["en"], language="en", instruct=instruct_for("en"), num_step=16)
        for lang in langs:
            for p in passages:
                audio, times = generate(
                    model, device, args.repeats,
                    text=p["text"][lang], language=lang, instruct=instruct_for(lang), num_step=32,
                )
                rec.clip(variant="design-32", device="cuda", lang=lang, passage=p["id"],
                         audio=audio, sr=SR, times=times, instruct=instruct_for(lang))

            # The narrator: read the reference line once, keep it as the prompt.
            seed_all()
            ref_audio = model.generate(text=ref[lang], language=lang, instruct=instruct_for(lang), num_step=32)[0]
            ref_path = rec.wav("narrator-reference", lang, "reference")
            sf.write(ref_path, ref_audio, SR)
            prompt, prompt_s = timed(
                lambda: model.create_voice_clone_prompt(
                    ref_audio=(torch.from_numpy(ref_audio).float().unsqueeze(0), SR), ref_text=ref[lang]
                ),
                device,
            )
            rec.write(kind="prompt", lang=lang, seconds=round(prompt_s, 3),
                      file=ref_path.relative_to(rec.out).as_posix())
            for steps in (32, 16):
                for p in passages:
                    audio, times = generate(
                        model, device, args.repeats,
                        text=p["text"][lang], language=lang, voice_clone_prompt=prompt, num_step=steps,
                    )
                    rec.clip(variant=f"narrator-{steps}", device="cuda", lang=lang, passage=p["id"],
                             audio=audio, sr=SR, times=times)
    except torch.cuda.OutOfMemoryError as e:
        rec.write(kind="error", device="cuda", stage="generate", error="out of GPU memory: " + str(e)[:400])
    finally:
        del model
        gc.collect()
        torch.cuda.empty_cache()


def cpu_run(rec: Recorder, langs, passages) -> None:
    model = load(rec, "cpu", torch.float32)
    if model is None:
        return
    intro = next((p for p in passages if p["id"] == "intro"), passages[0])
    for lang in langs[:2]:
        audio, times = generate(
            model, "cpu", 1, text=intro["text"][lang], language=lang, instruct=instruct_for(lang), num_step=16,
        )
        rec.clip(variant="design-16", device="cpu", listen=False, lang=lang, passage=intro["id"],
                 audio=audio, sr=SR, times=times)
    del model
    gc.collect()


def main() -> None:
    args = parser("OmniVoice").parse_args()
    langs, passages = selected(args)
    rec = Recorder(args.out, "omnivoice")
    rec.write(kind="system", model=REPO, license="Apache-2.0", **system_info())
    if torch.cuda.is_available():
        gpu_run(rec, args, langs, passages)
    if not args.no_cpu:
        cpu_run(rec, langs, passages)


if __name__ == "__main__":
    main()
