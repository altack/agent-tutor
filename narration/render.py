"""Record lesson narration with Chatterbox Multilingual V3 (Resemble AI, MIT).

Run by the builder (lib/course/narration.ts), never by the web app, from the
virtualenv narration/setup.sh makes. It reads one job as JSON on stdin, writes
one MP3 per lesson into the job's outDir, and reports on stdout, one JSON
object per line:

  {"event": "ready", "device": "cuda", "loadS": 12.3}
  {"event": "progress", "lesson": 3, "done": 4, "of": 17}
  {"event": "lesson", "lesson": 3, "file": "3.mp3", "durationS": 241.2,
   "segments": [[0.0, 7.9], [8.3, 15.0]], "renderS": 330.1}
  {"event": "error", "lesson": 3, "message": "..."}     that lesson is skipped
  {"event": "done"}

Everything the libraries print goes to stderr, so stdout stays the protocol.

The job:

  {"outDir": "/tmp/x", "language": "en", "seed": 1234, "device": "auto",
   "pace": {"speed": 0.9, "longPause": 0.3, "shortPause": 0.1},
   "lessons": [{"id": 3, "segments": [
       {"text": "...", "exaggeration": 0.5, "cfgWeight": 0.5, "pauseAfter": 0.4}]}]}

Every segment is read in the model's built-in voice. Chatterbox stamps an
inaudible watermark (Resemble's Perth) into everything it generates.
"""
from __future__ import annotations

import json
import os
import random
import re
import sys
import time

# The protocol gets its own copy of stdout; fd 1 then points at stderr, so a
# library that prints (several do) cannot corrupt it.
PROTO = os.fdopen(os.dup(1), "w", buffering=1, encoding="utf-8")
os.dup2(2, 1)
sys.stdout = sys.stderr

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
import torch  # noqa: E402

# Chatterbox stops at 1000 speech tokens (about 40 s), so long text is read in
# pieces. Sentences are the natural cut; this is the most a piece holds.
MAX_CHARS = 280
CHUNK_GAP_S = 0.12
EDGE_KEEP_S = 0.04
SILENCE = 2e-3


def send(**event) -> None:
    PROTO.write(json.dumps(event) + "\n")


def seed_all(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def pieces(text: str) -> list[str]:
    """Split text into pieces of at most MAX_CHARS, at sentence ends where possible."""
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= MAX_CHARS:
        return [text] if text else []
    out: list[str] = []
    current = ""
    for sentence in re.split(r"(?<=[.!?;:])\s+", text):
        while len(sentence) > MAX_CHARS:
            cut = sentence.rfind(", ", 0, MAX_CHARS)
            if cut < MAX_CHARS // 3:
                cut = sentence.rfind(" ", 0, MAX_CHARS)
            if cut <= 0:
                cut = MAX_CHARS
            head, sentence = sentence[: cut + 1].strip(), sentence[cut + 1 :].strip()
            if current:
                out.append(current)
                current = ""
            out.append(head)
        if not sentence:
            continue
        if current and len(current) + 1 + len(sentence) > MAX_CHARS:
            out.append(current)
            current = sentence
        else:
            current = f"{current} {sentence}".strip()
    if current:
        out.append(current)
    return out


def slow(audio: np.ndarray, speed: float, sr: int, frame_s: float = 0.03, tol_s: float = 0.01) -> np.ndarray:
    """Time-stretch without changing pitch (WSOLA). speed < 1 is slower.

    Each output frame takes the input frame near its nominal position whose
    waveform best continues the previous one, so voiced sounds stay in phase
    and the pitch is untouched.
    """
    if speed == 1 or audio.size == 0:
        return audio
    n = int(frame_s * sr) // 2 * 2
    hs = n // 2
    ha = hs * speed
    tol = int(tol_s * sr)
    window = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / n)).astype(np.float32)
    out_len = int(audio.size / speed)
    xp = np.pad(audio.astype(np.float32), (tol, n + 2 * tol + hs))
    out = np.zeros(out_len + 2 * n, np.float32)
    prev, k = 0, 0
    while True:
        nominal = int(round(k * ha))
        if nominal >= audio.size or k * hs >= out_len:
            break
        best = 0
        if k > 0:
            target = xp[prev + hs + tol : prev + hs + tol + n]
            region = xp[nominal : nominal + n + 2 * tol]
            best = int(np.argmax(np.correlate(region, target, mode="valid"))) - tol
        pos = max(-tol, nominal + best)
        out[k * hs : k * hs + n] += xp[pos + tol : pos + tol + n] * window
        prev = pos
        k += 1
    return out[:out_len]


def widen_pauses(audio: np.ndarray, sr: int, long_add: float, short_add: float) -> np.ndarray:
    """Lengthen the silences the model already leaves.

    A quiet run of 0.22 s or more is a sentence break and gets long_add; one of
    0.12 s or more is a comma and gets short_add. Shorter runs are the gaps
    inside words and are left alone.
    """
    if audio.size == 0 or (long_add <= 0 and short_add <= 0):
        return audio
    hop = int(0.01 * sr)
    frames = audio.size // hop
    if frames == 0:
        return audio
    rms = np.sqrt(np.mean(audio[: frames * hop].reshape(frames, hop) ** 2, axis=1))
    quiet = rms < 0.012 * float(np.max(np.abs(audio)))
    out: list[np.ndarray] = []
    last, i = 0, 0
    while i < frames:
        if not quiet[i]:
            i += 1
            continue
        j = i
        while j < frames and quiet[j]:
            j += 1
        run = (j - i) * 0.01
        add = long_add if run >= 0.22 else short_add if run >= 0.12 else 0.0
        if add > 0 and i > 0 and j < frames:
            mid = (i + j) // 2 * hop
            out += [audio[last:mid], np.zeros(int(add * sr), np.float32)]
            last = mid
        i = j
    out.append(audio[last:])
    return np.concatenate(out)


def trim(audio: np.ndarray, sr: int) -> np.ndarray:
    """Cut silence off both ends, keeping a short margin so words are not clipped."""
    loud = np.flatnonzero(np.abs(audio) > SILENCE)
    if loud.size == 0:
        return audio[:0]
    keep = int(EDGE_KEEP_S * sr)
    return audio[max(0, loud[0] - keep) : min(audio.size, loud[-1] + keep)]


def main() -> None:
    job = json.load(sys.stdin)
    out_dir = job["outDir"]
    language = job.get("language", "en")
    seed = int(job.get("seed", 1234))
    want = job.get("device", "auto")
    # Chatterbox's built-in voice reads at about 230 words a minute and its own
    # settings barely move that, so the pace is set after recording. The user
    # chose these by ear (experiments, 8 Dec).
    pace = job.get("pace") or {}
    speed = float(pace.get("speed", 1.0))
    long_add = float(pace.get("longPause", 0.0))
    short_add = float(pace.get("shortPause", 0.0))
    device = ("cuda" if torch.cuda.is_available() else "cpu") if want == "auto" else want

    from chatterbox.mtl_tts import ChatterboxMultilingualTTS

    started = time.perf_counter()
    model = ChatterboxMultilingualTTS.from_pretrained(device=device, t3_model="v3")
    sr = model.sr
    send(event="ready", device=device, loadS=round(time.perf_counter() - started, 2))

    for lesson in job["lessons"]:
        lesson_id = lesson["id"]
        began = time.perf_counter()
        try:
            parts: list[np.ndarray] = []
            spans: list[list[float]] = []
            cursor = 0
            segments = lesson["segments"]
            for i, segment in enumerate(segments):
                start = cursor
                for j, piece in enumerate(pieces(segment["text"])):
                    seed_all(seed + i * 101 + j)
                    wav = model.generate(
                        piece,
                        language_id=language,
                        exaggeration=float(segment.get("exaggeration", 0.5)),
                        cfg_weight=float(segment.get("cfgWeight", 0.5)),
                    )
                    audio = trim(wav.squeeze(0).float().cpu().numpy(), sr)
                    audio = slow(widen_pauses(audio, sr, long_add, short_add), speed, sr)
                    if j > 0:
                        gap = np.zeros(int(CHUNK_GAP_S / speed * sr), dtype=np.float32)
                        parts.append(gap)
                        cursor += gap.size
                    parts.append(audio.astype(np.float32))
                    cursor += audio.size
                spans.append([round(start / sr, 3), round(cursor / sr, 3)])
                pause = np.zeros(int(float(segment.get("pauseAfter", 0.4)) * sr), dtype=np.float32)
                parts.append(pause)
                cursor += pause.size
                send(event="progress", lesson=lesson_id, done=i + 1, of=len(segments))

            audio = np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)
            peak = float(np.max(np.abs(audio))) if audio.size else 0.0
            if peak > 0:
                audio = audio * (0.89 / peak)
            name = f"{lesson_id}.mp3"
            sf.write(os.path.join(out_dir, name), audio, sr, format="MP3", subtype="MPEG_LAYER_III")
            send(
                event="lesson",
                lesson=lesson_id,
                file=name,
                durationS=round(audio.size / sr, 2),
                segments=spans,
                renderS=round(time.perf_counter() - began, 1),
            )
        except Exception as e:  # noqa: BLE001 - reported, and the next lesson still runs
            if device == "cuda":
                torch.cuda.empty_cache()
            send(event="error", lesson=lesson_id, message=f"{type(e).__name__}: {e}"[:500])
    send(event="done")


if __name__ == "__main__":
    main()
