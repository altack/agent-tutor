"""Build the benchmark report: one HTML page with the speed results and a blind
listening test, written to <out>/index.html next to the audio it plays.

Standard library only, so it runs with any Python 3. Serve the folder and
open it in a browser (audio needs http, not file://):

    python3 -m http.server 8790 -d ~/tts-bench/out   ->  http://localhost:8790

Ratings are kept in the browser (localStorage). "Copy results" puts them on
the clipboard as JSON, to paste back into the conversation.
"""
from __future__ import annotations

import argparse
import html
import json
import random
import statistics
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
LANGS = ("en", "es", "fr", "de")
LANG_NAMES = {"en": "English", "es": "Spanish", "fr": "French", "de": "German"}
ORDER = ("chatterbox", "cosyvoice", "omnivoice", "dia", "kokoro")
ENGINES = {
    "kokoro": {"label": "Kokoro-82M", "by": "hexgrad", "size": "82M parameters · 0.3 GB", "url": "https://huggingface.co/hexgrad/Kokoro-82M"},
    "omnivoice": {"label": "OmniVoice", "by": "k2-fsa", "size": "Qwen3-0.6B based · 3.3 GB", "url": "https://github.com/k2-fsa/OmniVoice"},
    "dia": {"label": "Dia-1.6B", "by": "Nari Labs", "size": "1.6B parameters · 6.4 GB", "url": "https://github.com/nari-labs/dia"},
    "chatterbox": {"label": "Chatterbox Multilingual V3", "by": "Resemble AI", "size": "0.5B parameters · 3.2 GB", "url": "https://github.com/resemble-ai/chatterbox"},
    "cosyvoice": {"label": "Fun-CosyVoice 3", "by": "Alibaba FunAudioLLM", "size": "0.5B parameters · 5.5 GB", "url": "https://github.com/FunAudioLLM/CosyVoice"},
}
VARIANT_NOTES = {
    "design-32": "voice described in words, 32 steps",
    "design-16": "voice described in words, 16 steps",
    "narrator-32": "fixed narrator from a reference line, 32 steps",
    "narrator-16": "fixed narrator from a reference line, 16 steps",
    "balanced": "exaggeration 0.5, the default",
    "expressive": "exaggeration 0.8, more feeling",
    "voice": "stock prompt voice, read as written",
    "matched": "told to say praise happily, the correction softly",
}
# What a learner would wait before hearing the first sentence of a live reply.
LIVE_OK_S, LIVE_SLOW_S = 1.0, 2.0
FIRST_SENTENCE_AUDIO_S = 4.0  # a typical first sentence, read aloud


def esc(x) -> str:
    return html.escape(str(x), quote=True)


def median(xs):
    xs = [x for x in xs if x is not None]
    return statistics.median(xs) if xs else None


def fmt(x, digits=2, suffix=""):
    return "—" if x is None else f"{x:.{digits}f}{suffix}"


def load(out: Path):
    rows = []
    for path in sorted((out / "results").glob("*.jsonl")):
        if path.name != "asr.jsonl":
            rows += [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    asr = {}
    asr_path = out / "results" / "asr.jsonl"
    if asr_path.exists():
        for line in asr_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                asr[r["file"]] = r
    return rows, asr


def summarize(rows, asr):
    engines = {}
    for r in rows:
        e = engines.setdefault(r["engine"], {"system": None, "loads": [], "errors": [], "skips": [], "clips": []})
        kind = r.get("kind")
        if kind == "system":
            e["system"] = r
        elif kind == "load":
            e["loads"].append(r)
        elif kind == "error":
            e["errors"].append(r)
        elif kind == "skip":
            e["skips"].append(r)
        elif kind == "clip":
            s = asr.get(r["file"])
            e["clips"].append({**r, "wer": s["wer"], "transcript": s["transcript"]} if s else r)

    summary = []
    for name in [n for n in ORDER if n in engines] + [n for n in engines if n not in ORDER]:
        e = engines[name]
        groups = {}
        for c in e["clips"]:
            groups.setdefault((c["variant"], c["device"]), []).append(c)
        variants = []
        for (variant, device), cs in groups.items():
            rtf = median([c["rtf"] for c in cs])
            first = median([c.get("first_audio_s") for c in cs])
            live = first if first is not None else (rtf * FIRST_SENTENCE_AUDIO_S if rtf is not None else None)
            variants.append({
                "variant": variant,
                "device": device,
                "clips": len(cs),
                "rtf": rtf,
                "rtf_max": max((c["rtf"] for c in cs if c["rtf"] is not None), default=None),
                "live_s": live,
                "live_measured": first is not None,
                "vram": max((c.get("peak_vram_mb") or 0 for c in cs), default=0) or None,
                "wer": {lang: median([c.get("wer") for c in cs if c["lang"] == lang]) for lang in LANGS},
            })
        variants.sort(key=lambda v: (v["device"] != "cuda", v["variant"]))
        langs = {}
        for lang in LANGS:
            if any(c["lang"] == lang and c.get("listen") for c in e["clips"]):
                langs[lang] = None
            else:
                langs[lang] = next((s["reason"] for s in e["skips"] if s.get("lang") == lang), "not generated")
        summary.append({"name": name, **e, "variants": variants, "langs": langs})
    return summary


def verdicts(eng) -> list[tuple[str, str, str]]:
    """(label, value, tone) chips for an engine's card."""
    out = []
    covered = [lang for lang, why in eng["langs"].items() if why is None]
    out.append(("Languages", f"{len(covered)} of {len(LANGS)}", "ok" if len(covered) == len(LANGS) else "warn" if covered else "bad"))

    gpu = [v for v in eng["variants"] if v["device"] == "cuda"]
    gpu_oom = any(err.get("device", "").startswith("cuda") and "memory" in err.get("error", "") for err in eng["errors"])
    if gpu and not gpu_oom:
        peak = max(v["vram"] or 0 for v in gpu)
        out.append(("Fits the 4 GB GPU", f"yes · peak {peak / 1024:.1f} GB" if peak else "yes", "ok"))
    elif gpu_oom:
        out.append(("Fits the 4 GB GPU", "no · out of memory", "bad"))
    else:
        out.append(("Fits the 4 GB GPU", "not run", "warn"))

    best = min((v for v in eng["variants"] if v["rtf"] is not None), key=lambda v: v["rtf"], default=None)
    if best:
        minutes = 10 * best["rtf"]
        tone = "ok" if best["rtf"] < 1 else "warn" if best["rtf"] < 3 else "bad"
        out.append(("10-minute lesson renders in", f"{minutes:.1f} min ({best['device'].upper()})", tone))
        live = min((v["live_s"] for v in eng["variants"] if v["live_s"] is not None), default=None)
        if live is not None:
            tone = "ok" if live <= LIVE_OK_S else "warn" if live <= LIVE_SLOW_S else "bad"
            measured = any(v["live_measured"] for v in eng["variants"])
            out.append(("Live reply, first sound after", f"{'' if measured else '≈'}{live:.2f} s", tone))
    else:
        out.append(("Speed", "no clips generated", "bad"))
    return out


def page(out: Path) -> str:
    rows, asr = load(out)
    t = json.loads((HERE / "texts.json").read_text(encoding="utf-8"))
    passages = t["passages"]
    summary = summarize(rows, asr)
    system = next((e["system"] for e in summary if e["system"] and e["system"].get("gpu")), None) or next(
        (e["system"] for e in summary if e["system"]), {}
    )

    # -- Cards ---------------------------------------------------------------
    cards = []
    for eng in summary:
        meta = ENGINES.get(eng["name"], {"label": eng["name"], "by": "", "size": "", "url": "#"})
        chips = "".join(
            f'<li class="v-{tone}"><span>{esc(label)}</span><b>{esc(value)}</b></li>'
            for label, value, tone in verdicts(eng)
        )
        langs = "".join(
            f'<span class="lang {"on" if why is None else "off"}" title="{esc(why or "generated")}">{lang.upper()}</span>'
            for lang, why in eng["langs"].items()
        )
        errors = "".join(
            f'<p class="err">{esc(err.get("device", ""))} · {esc(err.get("stage", ""))}: {esc(err.get("error", ""))}</p>'
            for err in eng["errors"]
        )
        cards.append(
            f'<article class="card"><header><h3><a href="{esc(meta["url"])}">{esc(meta["label"])}</a></h3>'
            f'<p>{esc(meta["by"])} · {esc(meta["size"])} · {esc((eng["system"] or {}).get("license", ""))}</p><div class="langs">{langs}</div></header>'
            f'<ul class="chips">{chips}</ul>{errors}</article>'
        )

    # -- Speed table -----------------------------------------------------------
    trs = []
    for eng in summary:
        label = ENGINES.get(eng["name"], {}).get("label", eng["name"])
        for v in eng["variants"]:
            wer = " ".join(
                f'<span title="{LANG_NAMES[lang]}">{lang}&nbsp;{fmt(None if w is None else w * 100, 0, "%")}</span>'
                for lang, w in v["wer"].items() if w is not None
            ) or "—"
            note = VARIANT_NOTES.get(v["variant"], "")
            trs.append(
                f"<tr><td><b>{esc(label)}</b></td><td>{esc(v['variant'])}<small>{esc(note)}</small></td>"
                f"<td>{esc(v['device'].upper())}</td><td class=num>{fmt(v['rtf'], 3)}</td>"
                f"<td class=num>{fmt(None if v['rtf'] is None else 10 * v['rtf'], 1, ' min')}</td>"
                f"<td class=num>{'' if v['live_measured'] else '≈'}{fmt(v['live_s'], 2, ' s')}</td>"
                f"<td class=num>{fmt(None if not v['vram'] else v['vram'] / 1024, 1, ' GB')}</td>"
                f"<td class=wer>{wer}</td><td class=num>{v['clips']}</td></tr>"
            )

    # -- Listening test --------------------------------------------------------
    listen_clips = [c for e in summary for c in e["clips"] if c.get("listen")]
    tabs, sections = [], []
    for li, lang in enumerate(LANGS):
        blocks = []
        for p in passages:
            cs = [c for c in listen_clips if c["lang"] == lang and c["passage"] == p["id"]]
            if not cs:
                continue
            random.Random(f"{lang}-{p['id']}").shuffle(cs)
            items = []
            for i, c in enumerate(cs):
                label = ENGINES.get(c["engine"], {}).get("label", c["engine"])
                rates = "".join(
                    f'<div class="rate" data-c="{key}"><span>{name}</span>'
                    + "".join(f'<button type="button" data-v="{n}">{n}</button>' for n in range(1, 6))
                    + "</div>"
                    for key, name in (("natural", "Natural"), ("warmth", "Warmth"), ("pron", "Pronunciation"))
                )
                wer = "" if c.get("wer") is None else f" · Whisper WER {c['wer'] * 100:.0f}%"
                transcript = f'<q>{esc(c["transcript"])}</q>' if c.get("transcript") else ""
                items.append(
                    f'<div class="clip" data-key="{esc(c["file"])}" data-engine="{esc(c["engine"])}" '
                    f'data-variant="{esc(c["variant"])}" data-label="{esc(label)}" data-lang="{lang}">'
                    f'<div class="clip-head"><b>Voice {chr(65 + i)}</b>'
                    f'<span class="who">{esc(label)} · {esc(c["variant"])}</span></div>'
                    f'<audio controls preload="none" src="{esc(c["file"])}"></audio>{rates}'
                    f'<p class="who meta">{c["audio_s"]:.1f} s of audio in {c["synth_s"]:.2f} s{wer}</p>'
                    f'<div class="who">{transcript}</div></div>'
                )
            blocks.append(
                f'<section class="passage"><header><h4>{esc(p["id"].capitalize())} <small>{esc(p["mood"])}</small></h4>'
                f'<p>{esc(p["text"][lang])}</p></header><div class="clips">{"".join(items)}</div></section>'
            )
        if not blocks:
            continue
        tabs.append(f'<button type="button" class="tab" data-lang="{lang}" aria-pressed="{str(li == 0).lower()}">{LANG_NAMES[lang]}</button>')
        sections.append(f'<div class="lang-panel" data-lang="{lang}"{"" if li == 0 else " hidden"}>{"".join(blocks)}</div>')

    machine = " · ".join(
        str(x) for x in (system.get("gpu"), f"{system['vram_mb'] / 1024:.0f} GB" if system.get("vram_mb") else None, system.get("cpu")) if x
    )
    generated = time.strftime("%Y-%m-%d %H:%M")
    return TEMPLATE.format(
        machine=esc(machine or "unknown machine"),
        generated=esc(generated),
        cards="".join(cards),
        rows="".join(trs) or '<tr><td colspan="9">No results yet.</td></tr>',
        tabs="".join(tabs),
        sections="".join(sections) or "<p>No clips to listen to yet.</p>",
        live_ok=LIVE_OK_S,
        first=FIRST_SENTENCE_AUDIO_S,
    )


TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Narration benchmark</title>
<style>
:root {{ --canvas:#f4f2ee; --surface:#fff; --muted:#f8f7f4; --line:#e6e2db; --ink:#1b1a17; --ink2:#55524b; --ink3:#8a867d;
  --ok:#2f7d4f; --okbg:#e3f3e8; --warn:#9a6a12; --warnbg:#fbf0d9; --bad:#b4372f; --badbg:#fbe3e0; --lav:#6457e0; --lavbg:#ecebfd; }}
* {{ box-sizing:border-box; }}
body {{ margin:0; background:var(--canvas); color:var(--ink); font:15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }}
main {{ max-width:1180px; margin:0 auto; padding:40px 24px 80px; }}
h1 {{ font-size:30px; letter-spacing:-.02em; margin:0 0 6px; }}
h2 {{ font-size:19px; margin:44px 0 6px; letter-spacing:-.01em; }}
h3 {{ margin:0; font-size:17px; }} h3 a {{ color:inherit; text-decoration:none; }}
.sub, .note {{ color:var(--ink2); margin:0; max-width:76ch; }}
.note {{ font-size:13px; color:var(--ink3); margin-top:6px; }}
.cards {{ display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:16px; margin-top:20px; }}
.card {{ background:var(--surface); border-radius:18px; padding:20px; box-shadow:0 1px 2px rgba(0,0,0,.04), 0 0 0 1px var(--line); }}
.card header p {{ margin:2px 0 10px; color:var(--ink3); font-size:13px; }}
.langs {{ display:flex; gap:6px; }}
.lang {{ font-size:11px; font-weight:600; padding:3px 8px; border-radius:99px; }}
.lang.on {{ background:var(--okbg); color:var(--ok); }} .lang.off {{ background:var(--muted); color:var(--ink3); text-decoration:line-through; }}
.chips {{ list-style:none; padding:0; margin:14px 0 0; display:grid; gap:6px; }}
.chips li {{ display:flex; justify-content:space-between; gap:12px; padding:8px 12px; border-radius:10px; font-size:13px; }}
.chips li span {{ color:var(--ink2); }}
.v-ok {{ background:var(--okbg); }} .v-ok b {{ color:var(--ok); }}
.v-warn {{ background:var(--warnbg); }} .v-warn b {{ color:var(--warn); }}
.v-bad {{ background:var(--badbg); }} .v-bad b {{ color:var(--bad); }}
.err {{ font:12px/1.45 ui-monospace, monospace; color:var(--bad); background:var(--badbg); padding:8px 10px; border-radius:8px; margin:10px 0 0; overflow-wrap:anywhere; }}
.table-wrap {{ background:var(--surface); border-radius:18px; box-shadow:0 0 0 1px var(--line); overflow-x:auto; margin-top:14px; }}
table {{ border-collapse:collapse; width:100%; font-size:13px; }}
th, td {{ text-align:left; padding:10px 14px; border-bottom:1px solid var(--line); vertical-align:top; }}
th {{ background:var(--muted); color:var(--ink2); font-weight:600; font-size:12px; white-space:nowrap; }}
tr:last-child td {{ border-bottom:0; }}
td small {{ display:block; color:var(--ink3); font-size:11px; }}
td.num {{ font-variant-numeric:tabular-nums; white-space:nowrap; }}
td.wer span {{ display:inline-block; margin-right:8px; white-space:nowrap; font-variant-numeric:tabular-nums; }}
.bar {{ display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; margin-top:14px; position:sticky; top:0; z-index:2; padding:10px 0; background:var(--canvas); }}
.tabs {{ display:flex; gap:4px; background:var(--surface); padding:4px; border-radius:12px; box-shadow:0 0 0 1px var(--line); }}
.tab, .btn {{ font:inherit; font-size:13px; border:0; cursor:pointer; border-radius:9px; padding:7px 14px; background:transparent; color:var(--ink2); }}
.tab[aria-pressed="true"] {{ background:var(--ink); color:#fff; }}
.btn {{ background:var(--surface); box-shadow:0 0 0 1px var(--line); color:var(--ink); }}
.btn.primary {{ background:var(--ink); color:#fff; box-shadow:none; }}
.passage {{ margin-top:22px; }}
.passage header h4 {{ margin:0; font-size:15px; }} .passage header h4 small {{ font-weight:400; color:var(--ink3); margin-left:6px; }}
.passage header p {{ margin:4px 0 0; color:var(--ink2); font-size:13px; max-width:90ch; }}
.clips {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(320px, 1fr)); gap:12px; margin-top:12px; }}
.clip {{ background:var(--surface); border-radius:16px; padding:14px; box-shadow:0 0 0 1px var(--line); display:grid; gap:8px; }}
.clip.done {{ box-shadow:0 0 0 2px var(--lav); }}
.clip-head {{ display:flex; justify-content:space-between; gap:8px; align-items:baseline; }}
.clip-head .who {{ font-size:12px; color:var(--lav); font-weight:600; }}
audio {{ width:100%; height:36px; }}
.rate {{ display:grid; grid-template-columns:96px repeat(5, 1fr); gap:4px; align-items:center; font-size:12px; color:var(--ink2); }}
.rate button {{ font:inherit; border:0; border-radius:8px; padding:5px 0; background:var(--muted); color:var(--ink2); cursor:pointer; }}
.rate button:hover {{ background:var(--lavbg); }}
.rate button[aria-pressed="true"] {{ background:var(--lav); color:#fff; }}
.who {{ display:none; }} body.revealed .who {{ display:block; }} body.revealed .clip-head .who {{ display:inline; }}
.meta {{ margin:0; font-size:12px; color:var(--ink3); }}
q {{ display:block; font-size:12px; color:var(--ink3); font-style:italic; }}
#results {{ display:none; margin-top:16px; }} body.revealed #results {{ display:block; }}
#copied {{ font-size:12px; color:var(--ok); }}
</style>
</head>
<body>
<main>
<h1>Narration benchmark</h1>
<p class="sub">Open-source text-to-speech models reading the same lesson passages in English, Spanish, French and German: the three first picked (Kokoro-82M, OmniVoice, Dia-1.6B) and two added for emotion (Chatterbox Multilingual V3, Fun-CosyVoice 3). Measured on {machine}. Generated {generated}.</p>
<p class="note">Stock voices only: each model's built-in voices, voices described in words, or the demo prompt clip shipped with the model (CosyVoice). Nobody's voice was cloned on purpose; one shipped clip, a recording of a well-known public figure, was deliberately left out.</p>

<h2>At a glance</h2>
<p class="sub">Two bars matter. Pre-generated narration (lessons rendered when a course is built) only needs to be faster than real time. A live tutor voice needs the first sentence audible within about {live_ok:.0f} s.</p>
<div class="cards">{cards}</div>

<h2>Speed</h2>
<p class="sub">Real-time factor (RTF) is synthesis time divided by audio length: 0.1 means ten times faster than real time. First sound is measured where the model streams by sentence; elsewhere it is estimated (≈) as RTF × {first:.0f} s, a typical first sentence. Whisper WER is the share of words a speech recogniser got wrong: a pronunciation proxy, not a tone score.</p>
<div class="table-wrap"><table>
<thead><tr><th>Model</th><th>Variant</th><th>Device</th><th>RTF (median)</th><th>10-min lesson</th><th>First sound</th><th>GPU peak</th><th>Whisper WER</th><th>Clips</th></tr></thead>
<tbody>{rows}</tbody></table></div>

<h2>Listen and rate</h2>
<p class="sub">Voices are shuffled and unnamed per passage. Rate each from 1 to 5 on how natural it sounds, how much warmth and feeling it carries, and how well it pronounces the words. Then reveal the names. Ratings stay in this browser.</p>
<div class="bar">
  <div class="tabs">{tabs}</div>
  <div><button type="button" class="btn" id="reveal">Reveal names</button>
  <button type="button" class="btn primary" id="copy">Copy results</button> <span id="copied"></span></div>
</div>
<div id="results" class="table-wrap"></div>
{sections}
</main>
<script>
(() => {{
  const KEY = "tts-bench-ratings-v1";
  const ratings = JSON.parse(localStorage.getItem(KEY) || "{{}}");
  const save = () => localStorage.setItem(KEY, JSON.stringify(ratings));
  const clips = [...document.querySelectorAll(".clip")];

  function paint(clip) {{
    const r = ratings[clip.dataset.key] || {{}};
    clip.querySelectorAll(".rate").forEach(row => {{
      row.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === r[row.dataset.c])));
    }});
    clip.classList.toggle("done", ["natural", "warmth", "pron"].every(c => r[c]));
  }}

  clips.forEach(clip => {{
    paint(clip);
    clip.addEventListener("click", e => {{
      const b = e.target.closest(".rate button");
      if (!b) return;
      const c = b.closest(".rate").dataset.c;
      const r = (ratings[clip.dataset.key] ||= {{}});
      r[c] = r[c] === Number(b.dataset.v) ? undefined : Number(b.dataset.v);
      save(); paint(clip); table();
    }});
    // One clip at a time.
    clip.querySelector("audio").addEventListener("play", e => {{
      document.querySelectorAll("audio").forEach(a => {{ if (a !== e.target) a.pause(); }});
    }});
  }});

  function aggregate() {{
    const groups = {{}};
    for (const clip of clips) {{
      const r = ratings[clip.dataset.key];
      if (!r) continue;
      const id = clip.dataset.label + " · " + clip.dataset.variant;
      const g = (groups[id] ||= {{ natural: [], warmth: [], pron: [], byLang: {{}} }});
      for (const c of ["natural", "warmth", "pron"]) if (r[c]) {{
        g[c].push(r[c]);
        ((g.byLang[clip.dataset.lang] ||= [])).push(r[c]);
      }}
    }}
    const mean = xs => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 100) / 100 : null;
    return Object.fromEntries(Object.entries(groups).map(([id, g]) => [id, {{
      natural: mean(g.natural), warmth: mean(g.warmth), pronunciation: mean(g.pron),
      overall: mean([...g.natural, ...g.warmth, ...g.pron]),
      rated: g.natural.length,
      byLanguage: Object.fromEntries(Object.entries(g.byLang).map(([l, xs]) => [l, mean(xs)])),
    }}]));
  }}

  function table() {{
    const agg = aggregate();
    const rows = Object.entries(agg).sort((a, b) => (b[1].overall || 0) - (a[1].overall || 0));
    const f = x => x == null ? "—" : x.toFixed(2);
    document.getElementById("results").innerHTML = rows.length ? `<table><thead><tr><th>Voice</th><th>Natural</th><th>Warmth</th><th>Pronunciation</th><th>Overall</th><th>By language</th><th>Rated</th></tr></thead><tbody>` +
      rows.map(([id, a]) => `<tr><td><b>${{id}}</b></td><td class=num>${{f(a.natural)}}</td><td class=num>${{f(a.warmth)}}</td><td class=num>${{f(a.pronunciation)}}</td><td class=num><b>${{f(a.overall)}}</b></td><td>${{Object.entries(a.byLanguage).map(([l, v]) => l + " " + f(v)).join(" · ")}}</td><td class=num>${{a.rated}}</td></tr>`).join("") +
      `</tbody></table>` : `<table><tbody><tr><td>No ratings yet.</td></tr></tbody></table>`;
  }}
  table();

  document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {{
    document.querySelectorAll(".tab").forEach(t => t.setAttribute("aria-pressed", String(t === tab)));
    document.querySelectorAll(".lang-panel").forEach(p => p.hidden = p.dataset.lang !== tab.dataset.lang);
  }}));

  document.getElementById("reveal").addEventListener("click", e => {{
    const on = document.body.classList.toggle("revealed");
    e.target.textContent = on ? "Hide names" : "Reveal names";
  }});

  document.getElementById("copy").addEventListener("click", async () => {{
    const text = JSON.stringify({{ ratings: aggregate(), raw: ratings }}, null, 2);
    const note = document.getElementById("copied");
    try {{ await navigator.clipboard.writeText(text); note.textContent = "Copied. Paste it into the chat."; }}
    catch {{
      // No clipboard access: show the JSON to copy by hand, no blocking dialog.
      const box = document.getElementById("results");
      box.insertAdjacentHTML("afterbegin", `<textarea readonly style="width:100%;height:160px;font:12px ui-monospace,monospace;border:0;padding:12px"></textarea>`);
      box.querySelector("textarea").value = text;
      document.body.classList.add("revealed");
      note.textContent = "Select the text above and copy it.";
    }}
  }});
}})();
</script>
</body>
</html>
"""


def main() -> None:
    p = argparse.ArgumentParser(description="Build the narration benchmark report")
    p.add_argument("--out", type=Path, default=Path.home() / "tts-bench" / "out")
    args = p.parse_args()
    target = args.out / "index.html"
    target.write_text(page(args.out), encoding="utf-8")
    print(f"wrote {target}")


if __name__ == "__main__":
    main()
