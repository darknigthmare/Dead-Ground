#!/usr/bin/env python
"""Generate the raw Dead Ground art masters with the OpenAI Images API.

Usage: python scripts/generate_art_pack.py OUT_DIR [--only name1,name2] [--workers 8]
Needs OPENAI_API_KEY (or a proxy that injects it). Existing files are skipped.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import asset_prompts as P  # noqa: E402

MODEL = "gpt-image-2"


def jobs():
    for name, desc in P.ACTORS.items():
        yield name, "1024x1024", "high", f"{P.SPRITE} {P.ACTOR_POSE} {desc}"
    yield "vehicle", "1024x1536", "high", f"{P.SPRITE} {P.VEHICLE}"
    for name, desc in P.PROPS.items():
        yield name, "1024x1024", "medium", f"{P.SPRITE} {desc}"
    for name, desc in P.FX.items():
        yield name, "1024x1024", "medium", f"{desc} {P.CHROMA}"
    for name, desc in P.TEXTURES.items():
        yield name, "1024x1024", "medium", f"{desc} {P.STYLE} No text."
    for name, desc in P.ICONS.items():
        yield name, "1024x1024", "medium", f"{P.ICON} Subject: {desc}."
    for name, (size, desc) in P.ILLUSTRATIONS.items():
        yield name, size, "high", f"{P.ILLUSTRATION} {desc}"
    # lot 2
    for name, desc in P.ICONS_2.items():
        yield name, "1024x1024", "medium", f"{P.ICON} Subject: {desc}."
    for name, desc in P.PORTRAITS_2.items():
        yield name, "1024x1024", "high", f"{P.PORTRAIT} Subject: {desc}."
    for name, (size, desc) in P.ILLUSTRATIONS_2.items():
        yield name, size, "high", f"{P.ILLUSTRATION} {desc}"
    yield "tex-fog", "1024x1024", "medium", P.FOG
    # lot 3
    for name, desc in P.BESTIARY_2.items():
        yield name, "1024x1024", "high", f"{P.BESTIARY} Subject: {desc}."
    for name, desc in P.ICONS_3.items():
        yield name, "1024x1024", "medium", f"{P.ICON} Subject: {desc}."
    # lot 4
    for name, desc in P.DECOR_4.items():
        yield name, "1024x1024", "medium", f"{P.SPRITE} {desc}"
    for name, desc in P.ICONS_4.items():
        yield name, "1024x1024", "medium", f"{P.ICON} Subject: {desc}."
    for name, desc in P.ICONS_5.items():
        yield name, "1024x1024", "medium", f"{P.ICON} Subject: {desc}."
    # lot 6
    yield "app-icon", "1024x1024", "high", P.APP_ICON
    for name, desc in P.FX_6.items():
        yield name, "1024x1024", "medium", f"{desc} {P.CHROMA}"
    yield "tex-rain", "1024x1024", "medium", P.RAIN
    # lot 7
    for name, desc in P.BASE_PROPS_7.items():
        yield name, "1024x1024", "medium", f"{P.SPRITE} {desc}"
    for name, (size, desc) in P.EVENTS_8.items():
        yield name, size, "high", f"{P.ILLUSTRATION} {desc}"
    for name, desc in P.NPCS_9.items():
        yield name, "1024x1024", "high", f"{P.SPRITE} {P.ACTOR_POSE} {desc}"
    for name, desc in P.CROWS_10.items():
        yield name, "1024x1024", "medium", f"{desc} {P.STYLE} {P.CHROMA}"
    for name, desc in P.TRACKS_11.items():
        yield name, "1024x1024", "medium", f"{desc} {P.CHROMA}"
    # lot 13 : vue immersive
    for name, desc in P.UPRIGHT_13.items():
        yield name, "1024x1536", "high", f"{P.UPRIGHT} {desc}"
    for name, desc in P.SKY_13.items():
        yield name, "1536x1024", "medium", desc
    yield "sky-skyline", "1536x1024", "high", P.SKYLINE_13
    # lot 20 : survivants de la base debout
    for name, desc in P.UPRIGHT_20.items():
        yield name, "1024x1536", "high", f"{P.UPRIGHT} {desc}"
    # lot 17 : sol vectoriel et arbres de la vue immersive
    for name, desc in P.GROUND_17.items():
        yield name, "1024x1024", "medium", f"{desc} {P.STYLE} No text."
    for name, desc in P.TREES_17.items():
        yield name, "1024x1536", "high", f"{P.TREE} {desc}"


def generate(out: Path, name: str, size: str, quality: str, prompt: str) -> str:
    target = out / f"{name}.png"
    if target.exists():
        return f"skip {name}"
    body = json.dumps({"model": MODEL, "prompt": prompt, "size": size, "quality": quality}).encode()
    for attempt in range(4):
        request = urllib.request.Request(
            "https://api.openai.com/v1/images/generations",
            data=body,
            headers={
                "Authorization": f"Bearer {os.environ.get('OPENAI_API_KEY', 'proxy-injected')}",
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=300) as response:
                data = json.load(response)
            target.write_bytes(base64.b64decode(data["data"][0]["b64_json"]))
            return f"ok {name}"
        except Exception as error:  # network or API error: retry with backoff
            last = error
            time.sleep(4 * (attempt + 1))
    return f"FAIL {name}: {last}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--only", default="")
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    only = {item for item in args.only.split(",") if item}
    selected = [job for job in jobs() if not only or job[0] in only]
    with ThreadPoolExecutor(args.workers) as pool:
        for line in pool.map(lambda job: generate(args.out, *job), selected):
            print(line, flush=True)


if __name__ == "__main__":
    main()
