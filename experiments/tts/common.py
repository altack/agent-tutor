"""Shared harness for the narration benchmark.

Compares the three open-source TTS models under consideration (Kokoro-82M,
Dia-1.6B, OmniVoice) on the same lesson text. Each model runs in its own
virtualenv (see setup.sh), so this module uses only the standard library,
numpy, soundfile and torch, which all three environments have.

Output, under --out (default ~/tts-bench/out):
  results/<engine>.jsonl                     one JSON row per event:
                                             system, load, clip, skip, error
  audio/<engine>/<variant>/<lang>-<passage>.wav
"""
from __future__ import annotations

import argparse
import json
import platform
import resource
import statistics
import time
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
LANGS = ("en", "es", "fr", "de")
SEED = 1234


def texts() -> dict:
    return json.loads((HERE / "texts.json").read_text(encoding="utf-8"))


def parser(description: str) -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=description)
    p.add_argument("--out", type=Path, default=Path.home() / "tts-bench" / "out")
    p.add_argument("--langs", default=",".join(LANGS), help="comma-separated subset of en,es,fr,de")
    p.add_argument("--passages", default="", help="comma-separated passage ids; empty means all")
    p.add_argument("--repeats", type=int, default=1, help="timed runs per clip; the median is kept")
    p.add_argument("--no-cpu", action="store_true", help="skip the CPU measurements")
    return p


def selected(args) -> tuple[list[str], list[dict]]:
    langs = [lang for lang in args.langs.split(",") if lang]
    wanted = {p for p in args.passages.split(",") if p}
    passages = [p for p in texts()["passages"] if not wanted or p["id"] in wanted]
    return langs, passages


def seed_all(seed: int = SEED) -> None:
    import random

    import torch

    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def sync(device: str) -> None:
    import torch

    if str(device).startswith("cuda"):
        torch.cuda.synchronize()


def reset_peak() -> None:
    import torch

    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.reset_peak_memory_stats()


def peak_vram_mb() -> int | None:
    import torch

    return round(torch.cuda.max_memory_allocated() / 2**20) if torch.cuda.is_available() else None


def peak_rss_mb() -> int:
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)


def system_info() -> dict:
    import torch

    info = {
        "python": platform.python_version(),
        "torch": torch.__version__,
        "cuda": torch.version.cuda,
        "cpu_threads": torch.get_num_threads(),
    }
    try:
        with open("/proc/cpuinfo") as f:
            info["cpu"] = next(line.split(":", 1)[1].strip() for line in f if line.startswith("model name"))
    except Exception:
        info["cpu"] = platform.processor()
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        info.update(gpu=props.name, vram_mb=round(props.total_memory / 2**20))
    return info


def timed(fn, device: str):
    """Run fn and return (result, seconds), with the GPU drained on both sides."""
    sync(device)
    t0 = time.perf_counter()
    result = fn()
    sync(device)
    return result, time.perf_counter() - t0


class Recorder:
    def __init__(self, out: Path, engine: str):
        self.out = out
        self.engine = engine
        (out / "results").mkdir(parents=True, exist_ok=True)
        self.path = out / "results" / f"{engine}.jsonl"
        self.path.write_text("", encoding="utf-8")

    def write(self, **row) -> None:
        row = {"engine": self.engine, **row}
        with self.path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
        print(json.dumps(row, ensure_ascii=False), flush=True)

    def wav(self, variant: str, lang: str, passage: str) -> Path:
        p = self.out / "audio" / self.engine / variant / f"{lang}-{passage}.wav"
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    def clip(self, *, variant, device, lang, passage, audio, sr, times, listen=True, first_audio_s=None, **extra):
        """Save the last run's audio and record the median timing.

        `listen` marks the clip that goes into the listening test. A model
        measured on both GPU and CPU produces the same voice twice, so only
        one device's clip is listened to; the other is kept for speed only.
        """
        name = variant if listen else f"{variant}@{device}"
        path = self.wav(name, lang, passage)
        a = np.asarray(audio, dtype=np.float32).squeeze()
        sf.write(path, a, sr)
        audio_s = len(a) / sr
        synth_s = statistics.median(times)
        self.write(
            kind="clip",
            variant=variant,
            device=device,
            listen=listen,
            lang=lang,
            passage=passage,
            synth_s=round(synth_s, 3),
            audio_s=round(audio_s, 3),
            rtf=round(synth_s / audio_s, 4) if audio_s else None,
            first_audio_s=None if first_audio_s is None else round(first_audio_s, 3),
            runs=len(times),
            sr=sr,
            peak_vram_mb=peak_vram_mb() if str(device).startswith("cuda") else None,
            peak_rss_mb=peak_rss_mb(),
            file=path.relative_to(self.out).as_posix(),
            **extra,
        )
