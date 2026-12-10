"""Dia-1.6B (Nari Labs, Apache-2.0) on the narration benchmark passages.

Dia generates English only (its README says so), so the other languages are
recorded as unsupported. The README lists about 4.4 GB of GPU memory in
float16; this machine's GPU has 4 GB, so an out-of-memory error is recorded as
a result, not hidden, and the model is then timed on the CPU on one passage to
show what that fallback costs.

Dia picks a new voice on every run unless the seed is fixed, so it is fixed
(no voice prompt, no recording of anyone). Text follows the README's
guidelines: start with [S1], and repeat the speaker tag at the end, which it
says improves the ending. Sampling settings are those of example/simple.py.
"""
from __future__ import annotations

import gc

import torch
from dia.model import Dia

from common import SEED, Recorder, parser, reset_peak, seed_all, selected, system_info, timed

REPO = "nari-labs/Dia-1.6B-0626"
SR = 44100
GEN = dict(cfg_scale=3.0, temperature=1.8, top_p=0.90, cfg_filter_top_k=50, use_torch_compile=False)


def script(text: str) -> str:
    return f"[S1] {text} [S1]"


def free() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


# Below this much GPU memory the GPU run is skipped (see main).
GPU_MIN_GB = 6

def run(rec: Recorder, args, passages, device: str, dtype: str, listen: bool, warm_up: bool) -> bool:
    """Returns True when every passage was generated on this device."""
    reset_peak()
    try:
        model, load_s = timed(
            lambda: Dia.from_pretrained(REPO, compute_dtype=dtype, device=torch.device(device)), device
        )
    except torch.cuda.OutOfMemoryError as e:
        rec.write(kind="error", device=device, stage="load", error="out of GPU memory: " + str(e)[:400])
        free()
        return False
    except Exception as e:  # noqa: BLE001 - recorded, not hidden
        rec.write(kind="error", device=device, stage="load", error=repr(e)[:600])
        free()
        return False
    rec.write(kind="load", device=device, load_s=round(load_s, 2), dtype=dtype)

    ok = True
    try:
        if warm_up:
            model.generate(script("This is a short warm-up line, so that the timings after it are fair."), **GEN)
        for p in passages:
            times = []
            audio = None
            for _ in range(args.repeats):
                seed_all()
                audio, seconds = timed(lambda: model.generate(script(p["text"]["en"]), **GEN), device)
                times.append(seconds)
            rec.clip(variant=f"seed-{SEED}", device=device, listen=listen, lang="en", passage=p["id"],
                     audio=audio, sr=SR, times=times)
    except torch.cuda.OutOfMemoryError as e:
        rec.write(kind="error", device=device, stage="generate", error="out of GPU memory: " + str(e)[:400])
        ok = False
    finally:
        del model
        free()
    return ok


def main() -> None:
    p = parser("Dia-1.6B")
    p.add_argument("--force-gpu", action="store_true", help=f"try the GPU even with less than {GPU_MIN_GB} GB")
    args = p.parse_args()
    langs, passages = selected(args)
    rec = Recorder(args.out, "dia")
    rec.write(kind="system", model=REPO, license="Apache-2.0", **system_info())
    for lang in langs:
        if lang != "en":
            rec.write(kind="skip", lang=lang, reason="Dia generates English only")
    if "en" not in langs:
        return

    gpu_ok = False
    if torch.cuda.is_available():
        total_gb = torch.cuda.get_device_properties(0).total_memory / 2**30
        if total_gb < GPU_MIN_GB and not args.force_gpu:
            # Measured, not assumed: on the 4 GB card the float16 model loaded,
            # then spilled into shared system memory and produced no clip in
            # 17 minutes. No out-of-memory error is raised, it only stalls.
            rec.write(kind="error", device="cuda", stage="generate",
                      error=f"out of GPU memory: does not fit this card's {total_gb:.0f} GB. Tried: it spills "
                            "into shared system memory and gave no clip in 17 minutes (--force-gpu to retry)")
        else:
            gpu_ok = run(rec, args, passages, "cuda", "float16", listen=True, warm_up=True)
    if not args.no_cpu:
        # No warm-up: on the CPU a warm-up alone takes minutes. When the CPU
        # run is the one to listen to, every passage; otherwise one, unless
        # passages were chosen explicitly (--passages).
        chosen = passages if (args.passages or not gpu_ok) else [p for p in passages if p["id"] == "intro"] or passages[:1]
        run(rec, args, chosen, "cpu", "float32", listen=not gpu_ok, warm_up=False)


if __name__ == "__main__":
    main()
