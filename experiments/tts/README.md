# Narration benchmark

Which open-source text-to-speech model should narrate lessons? This compares
the three candidates on this machine, on lesson text in four languages, for
speed and for how they sound.

| Model | By | Size | Licence | Languages here |
|---|---|---|---|---|
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | hexgrad | 82M params, 0.3 GB | Apache-2.0 | en, es, fr (no German voice) |
| [OmniVoice](https://github.com/k2-fsa/OmniVoice) | k2-fsa | Qwen3-0.6B based, 3.3 GB | Apache-2.0 | en, es, fr, de (600+ in all) |
| [Dia-1.6B](https://github.com/nari-labs/dia) | Nari Labs | 1.6B params, 6.4 GB | Apache-2.0 | en only |

Languages: English, Spanish, French, German. Text: `texts.json`, four passages
a learner would hear (a lesson opening, an explanation with code names,
praise, a gentle correction), so tone and feeling are judged on the same
words in every model.

Voices are the models' stock voices (Kokoro, Chatterbox's built-in voice),
described voices (OmniVoice's `instruct`), a fixed seed (Dia), or the demo
prompt clip CosyVoice's own examples use. Nobody's voice is cloned on
purpose; CosyVoice's other shipped clip, a recording of a well-known public
figure, is deliberately not used.

## What is measured

- **Speed**: real-time factor (synthesis time / audio length), load time,
  time to the first sentence where the model streams, peak GPU memory.
  GPU first; the CPU too, to see whether narration needs a GPU at all.
- **Intelligibility**: Whisper large-v3-turbo transcribes every clip; the word
  error rate is a pronunciation proxy, not a tone score.
- **Tone and feeling**: you. The report has a blind listening test: clips are
  shuffled and unnamed, rated 1-5 for natural, warmth and pronunciation, then
  revealed.

Two bars: pre-generated narration (rendered at build time) only has to beat
real time; a live tutor voice needs the first sentence within about a second.

The GPU here has 4 GB. Dia's README asks for about 4.4 GB in float16, so it
may run out of memory; that is recorded as a result, and Dia is then timed on
the CPU on one passage.

## Run (inside WSL)

```bash
bash experiments/tts/setup.sh   # once: three virtualenvs + PyTorch (~10 GB of wheels)
bash experiments/tts/run.sh     # downloads the models on first run, then measures
python3 -m http.server 8790 -d ~/tts-bench/out   # http://localhost:8790
```

Everything heavy lives in `~/tts-bench`, outside the repository.

| File | |
|---|---|
| `common.py` | timing, memory, output rows shared by the three scripts |
| `bench_kokoro.py` / `bench_omnivoice.py` / `bench_dia.py` | one per model, each in its own venv |
| `score_asr.py` | Whisper transcription and word error rate |
| `report.py` | the HTML report and listening test (standard library only) |
