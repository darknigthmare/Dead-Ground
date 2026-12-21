#!/usr/bin/env python
"""Build the runtime Dead Ground art pack from the raw gpt-image-2 masters.

Usage: python scripts/build_art_pack.py RAW_DIR

- keys the chroma magenta background and un-mixes anti-aliased edges;
- animates every actor master with a smooth procedural rig (displacement
  field on legs, arms, torso; supersampled then downscaled) and writes
  single-direction atlases that the renderer rotates continuously;
- writes props, effects, icons (WebP), seamless textures and illustrations.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import map_coordinates

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "src" / "assets"
SS = 4  # supersampling factor of the rig

# ----------------------------------------------------------------- keying


def key_magenta(image: Image.Image) -> Image.Image:
    rgb = np.asarray(image.convert("RGB")).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # "magentaness": how much red and blue exceed green, relative to pure #ff00ff
    spill = np.clip((np.minimum(r, b) - g) / 255.0, 0, 1)
    dist = np.sqrt((r - 255) ** 2 + g ** 2 + (b - 255) ** 2)
    alpha = np.clip((dist - 70.0) / 120.0, 0, 1)
    alpha = np.where(spill < 0.18, np.maximum(alpha, 1.0), alpha)
    # un-mix the magenta from semi transparent edges
    a = np.maximum(alpha, 1e-3)[..., None]
    bg = np.array([255.0, 0.0, 255.0])
    colour = np.clip((rgb - (1 - a) * bg) / a, 0, 255)
    # residual despill on opaque pixels
    excess = np.clip(np.minimum(colour[..., 0], colour[..., 2]) - colour[..., 1] - 18, 0, None)
    colour[..., 0] -= excess * 0.6
    colour[..., 2] -= excess * 0.6
    alpha = alpha * (alpha > 0.04)
    out = np.dstack([colour, alpha * 255]).astype(np.uint8)
    result = Image.fromarray(out, "RGBA")
    return keep_main_components(result)


def strong_despill(image: Image.Image) -> Image.Image:
    """Remove every magenta cast (thin branches keep chroma after keying)."""
    arr = np.asarray(image.convert("RGBA")).astype(np.float32)
    excess = np.clip(np.minimum(arr[..., 0], arr[..., 2]) - arr[..., 1], 0, None)
    arr[..., 0] -= excess
    arr[..., 2] -= excess
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def keep_main_components(image: Image.Image) -> Image.Image:
    """Drop stray specks smaller than 2 % of the largest opaque island."""
    from scipy.ndimage import binary_dilation, label

    arr = np.asarray(image).copy()
    labels, count = label(arr[..., 3] > 24)
    if count <= 1:
        return image
    sizes = np.bincount(labels.ravel())
    sizes[0] = 0
    keep = binary_dilation(sizes[labels] >= sizes.max() * 0.02, iterations=2)
    arr[..., 3] = np.where(keep, arr[..., 3], 0)
    return Image.fromarray(arr, "RGBA")


def clean_hidden_rgb(image: Image.Image) -> Image.Image:
    arr = np.asarray(image.convert("RGBA")).copy()
    arr[arr[..., 3] == 0] = 0
    # no near-magenta pixel survives
    r, g, b, a = (arr[..., i].astype(int) for i in range(4))
    chroma = (a > 0) & (r > 210) & (g < 80) & (b > 190)
    arr[chroma] = 0
    return Image.fromarray(arr, "RGBA")


def trim(image: Image.Image, pad: int = 0) -> Image.Image:
    box = image.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
    if not box:
        return image
    box = (max(0, box[0] - pad), max(0, box[1] - pad), min(image.width, box[2] + pad), min(image.height, box[3] + pad))
    return image.crop(box)


def fit(image: Image.Image, size: int, fill: float = 0.9) -> Image.Image:
    image = trim(image)
    scale = size * fill / max(image.size)
    resized = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size))
    canvas.alpha_composite(resized, ((size - resized.width) // 2, (size - resized.height) // 2))
    return canvas


def save_webp(image: Image.Image, path: Path, quality: int = 86) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "WEBP", quality=quality, method=6)


# ----------------------------------------------------------------- rig


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def ease(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


class Rig:
    """Displacement-field rig of a north-facing top-down master."""

    def __init__(self, master: Image.Image, cell: int, fill: float):
        self.cell = cell
        size = cell * SS
        self.size = size
        body = trim(key_magenta(master) if master.mode != "RGBA" else master)
        scale = size * fill / max(body.size)
        body = body.resize((round(body.width * scale), round(body.height * scale)), Image.LANCZOS)
        canvas = Image.new("RGBA", (size, size))
        canvas.alpha_composite(body, ((size - body.width) // 2, (size - body.height) // 2))
        arr = np.asarray(canvas).astype(np.float32) / 255.0
        arr[..., :3] *= arr[..., 3:4]  # premultiplied for clean interpolation
        self.src = arr
        alpha = arr[..., 3] > 0.1
        ys, xs = np.nonzero(alpha)
        self.top, self.bottom = ys.min(), ys.max()
        self.cx = (xs.min() + xs.max()) / 2
        self.half_w = max(1.0, (xs.max() - xs.min()) / 2)
        self.height = max(1.0, self.bottom - self.top)
        yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
        self.xx, self.yy = xx, yy
        self.u = (xx - self.cx) / self.half_w  # -1 left .. 1 right
        self.v = (yy - self.top) / self.height  # 0 top .. 1 bottom
        self.cy = self.top + self.height * 0.5

    # masks -------------------------------------------------------------
    def legs(self, side: int):
        side_mask = 1 / (1 + np.exp(-side * self.u / 0.07))
        return smoothstep(0.52, 0.72, self.v) * side_mask * smoothstep(0.5, 1.02, self.v)

    def arms(self, side: int):
        side_mask = smoothstep(0.28, 0.6, side * self.u)
        band = smoothstep(0.12, 0.3, self.v) * (1 - smoothstep(0.6, 0.78, self.v))
        return side_mask * band

    def upper(self):
        return 1 - smoothstep(0.45, 0.68, self.v)

    def head(self):
        return (1 - smoothstep(0.22, 0.4, self.v)) * (1 - smoothstep(0.35, 0.7, np.abs(self.u)))

    # render ------------------------------------------------------------
    def render(self, *, dx=0.0, dy=0.0, rot=0.0, scale=1.0, scale_y=1.0, field=None, tint=None, dark=0.0, alpha=1.0):
        """field: (fx, fy) arrays in pixels added to the output->source lookup."""
        s = self.size
        px = self.xx - self.cx - dx * SS
        py = self.yy - self.cy - dy * SS
        c, sn = math.cos(-rot), math.sin(-rot)
        sx = (px * c - py * sn) / scale + self.cx
        sy = (px * sn + py * c) / (scale * scale_y) + self.cy
        if field is not None:
            sx = sx - field[0]
            sy = sy - field[1]
        out = np.empty_like(self.src)
        for channel in range(4):
            out[..., channel] = map_coordinates(self.src[..., channel], [sy, sx], order=1, mode="constant", cval=0.0)
        a = np.clip(out[..., 3:4], 1e-6, 1)
        colour = out[..., :3] / a
        if tint is not None:
            colour = colour * (1 - tint[3]) + np.array(tint[:3]) * tint[3]
        if dark:
            grey = colour.mean(axis=2, keepdims=True)
            colour = (colour * (1 - dark * 0.5) + grey * dark * 0.5) * (1 - dark * 0.45)
        rgba = np.dstack([np.clip(colour, 0, 1), np.clip(out[..., 3:4] * alpha, 0, 1)])
        image = Image.fromarray((rgba * 255).astype(np.uint8), "RGBA")
        return image.resize((self.cell, self.cell), Image.LANCZOS)

    # fields -----------------------------------------------------------
    def stride(self, phase: float, leg: float, arm: float, twist: float):
        """Opposite leg/arm swing; displacement grows toward the feet/hands."""
        h = self.height
        s = math.sin(phase)
        fy = (self.legs(-1) - self.legs(1)) * (-leg * h * s)
        fy += (self.arms(-1) - self.arms(1)) * (arm * h * s)
        # torso twist: rotate upper body around the body centre
        ang = twist * s * self.upper()
        fx = -(self.yy - self.cy) * ang
        fy += (self.xx - self.cx) * ang
        return fx, fy


def actor_frames(rig: Rig, kind: str, frames: int, profile: dict) -> list[Image.Image]:
    out = []
    h = rig.height
    for index in range(frames):
        t = index / frames  # loops
        p = index / max(1, frames - 1)  # one-shots
        ph = t * 2 * math.pi
        if kind == "idle":
            fx, fy = rig.stride(ph, 0.0, profile["arm"] * 0.15, profile["twist"] * 0.2)
            out.append(rig.render(scale=1 + 0.012 * math.sin(ph), dx=0.35 * math.sin(ph), field=(fx, fy)))
        elif kind in ("walk", "move", "sprint"):
            k = 1.45 if kind == "sprint" else 1.0
            fx, fy = rig.stride(ph, profile["leg"] * k, profile["arm"] * k, profile["twist"] * k)
            lean = -profile.get("lean", 0.0) * k
            out.append(rig.render(
                dx=profile["sway"] * math.sin(ph),
                dy=lean,
                scale=1 + 0.018 * k * abs(math.cos(ph)) - 0.009 * k,
                field=(fx, fy),
            ))
        elif kind == "fire":
            kick = ease(1 - abs(p * 2.4 - 0.4)) if p < 0.6 else 0.0
            kick = max(0.0, 1 - p * 3) if p < 0.34 else max(0.0, (p - 0.34) * 0)
            recoil = 3.2 * math.exp(-((p - 0.12) / 0.14) ** 2)
            fy = rig.upper() * recoil * SS
            out.append(rig.render(dy=recoil * 0.4, field=(np.zeros_like(fy), fy)))
        elif kind == "melee":
            swing = -0.45 + 1.15 * ease(min(1, p / 0.55)) - 0.7 * ease((p - 0.55) / 0.45)
            lunge = -3.0 * math.sin(math.pi * min(1, p / 0.7))
            ang = swing * rig.upper()
            fx = -(rig.yy - rig.cy) * ang
            fy = (rig.xx - rig.cx) * ang
            out.append(rig.render(dy=lunge, field=(fx, fy)))
        elif kind == "attack":
            wind = ease(p / 0.35) if p < 0.35 else 1 - ease((p - 0.35) / 0.25) if p < 0.6 else 0.0
            strike = math.sin(math.pi * min(1, max(0, (p - 0.3) / 0.5)))
            reach = (rig.arms(-1) + rig.arms(1) + 0.6 * rig.head()) * (-strike * 0.16 * h + wind * 0.05 * h)
            spread = (rig.arms(1) - rig.arms(-1)) * wind * 0.05 * h
            out.append(rig.render(dy=wind * 1.6 - strike * 3.2, scale_y=1 + 0.05 * strike, field=(spread, reach)))
        elif kind == "hurt":
            hit = math.exp(-((p - 0.2) / 0.22) ** 2)
            out.append(rig.render(
                dy=3.5 * hit,
                rot=0.12 * hit * (1 if index % 2 else -1) * (1 - p),
                scale=1 - 0.03 * hit,
                tint=(0.85, 0.12, 0.1, 0.3 * hit),
            ))
        elif kind == "death":
            fall = ease(p / 0.8)
            stagger = 2.4 * math.sin(math.pi * min(1, p / 0.3))
            out.append(rig.render(
                rot=fall * profile.get("fall", 1.35),
                dx=fall * 3.0,
                dy=stagger + fall * 2.0,
                scale=1 - 0.06 * fall,
                scale_y=1 - 0.12 * fall,
                dark=0.75 * fall,
                field=rig.stride(math.pi * 0.5 * fall, 0.12 * fall, 0.2 * fall, 0.0),
            ))
        elif kind == "special-scream":
            pulse = math.sin(math.pi * min(1, p / 0.85))
            shake = 0.9 * pulse * math.sin(p * 40)
            hm = rig.head()
            fx = (rig.xx - rig.cx) * hm * 0.18 * pulse
            fy = (rig.yy - rig.top - h * 0.2) * hm * 0.18 * pulse - hm * pulse * 0.05 * h
            arms = (rig.arms(1) - rig.arms(-1)) * pulse * 0.08 * h
            out.append(rig.render(dx=shake, dy=1.2 * pulse, field=(fx + arms, fy)))
        elif kind == "special-spit":
            charge = ease(p / 0.45) if p < 0.45 else 0.0
            thrust = math.sin(math.pi * min(1, max(0, (p - 0.4) / 0.4)))
            hm = rig.head()
            fx = (rig.xx - rig.cx) * hm * 0.16 * charge
            fy = -hm * (thrust * 0.12 * h - charge * 0.04 * h) + (rig.yy - rig.top - h * 0.25) * hm * 0.14 * charge
            out.append(rig.render(dy=charge * 1.5 - thrust * 2.6, field=(fx, fy), tint=(0.5, 0.95, 0.3, 0.1 * charge)))
        else:
            raise ValueError(kind)
    return out


PROFILES = {
    "player": {"leg": 0.07, "arm": 0.015, "twist": 0.05, "sway": 0.5, "lean": 0.6},
    "walker": {"leg": 0.06, "arm": 0.05, "twist": 0.07, "sway": 0.9, "lean": 0.3},
    "runner": {"leg": 0.09, "arm": 0.07, "twist": 0.09, "sway": 0.6, "lean": 1.4},
    "brute": {"leg": 0.05, "arm": 0.05, "twist": 0.05, "sway": 1.1, "lean": 0.2},
    "screamer": {"leg": 0.065, "arm": 0.06, "twist": 0.06, "sway": 0.8, "lean": 0.3},
    "spitter": {"leg": 0.055, "arm": 0.045, "twist": 0.06, "sway": 0.9, "lean": 0.3},
    "armored": {"leg": 0.045, "arm": 0.035, "twist": 0.04, "sway": 1.0, "lean": 0.1},
    "alpha": {"leg": 0.05, "arm": 0.05, "twist": 0.05, "sway": 1.0, "lean": 0.4, "fall": 1.2},
    "npc-guard": {"leg": 0.065, "arm": 0.04, "twist": 0.04, "sway": 0.5, "lean": 0.3},
    "npc-medic": {"leg": 0.065, "arm": 0.05, "twist": 0.04, "sway": 0.5, "lean": 0.3},
    "npc-worker": {"leg": 0.065, "arm": 0.05, "twist": 0.05, "sway": 0.6, "lean": 0.3},
}

NPC_ACTORS = {
    npc: {"file": f"{npc}.png", "clips": {"idle": (8, 5, True), "walk": (12, 10, True)}}
    for npc in ("npc-guard", "npc-medic", "npc-worker")
}

COMMON = {"idle": (8, 6, True), "move": (12, 10, True), "attack": (8, 12, False), "hurt": (5, 14, False), "death": (12, 12, False)}

ACTORS = {
    "player": {
        "file": "player-survivor.png",
        "clips": {
            "idle": (8, 6, True), "walk": (12, 12, True), "sprint": (12, 18, True), "fire": (6, 20, False),
            "melee": (8, 16, False), "hurt": (5, 14, False), "death": (12, 12, False),
        },
    },
    "walker": {"file": "infected-walker.png", "clips": {**COMMON, "move": (12, 9, True)}},
    "runner": {"file": "infected-runner.png", "clips": {**COMMON, "idle": (8, 8, True), "move": (12, 18, True), "attack": (8, 16, False)}},
    "brute": {"file": "infected-brute.png", "clips": {**COMMON, "idle": (8, 4, True), "move": (12, 7, True), "attack": (8, 9, False)}},
    "screamer": {"file": "infected-screamer.png", "clips": {**COMMON, "special": (10, 14, False)}, "special": "special-scream"},
    "spitter": {"file": "infected-spitter.png", "clips": {**COMMON, "move": (12, 8, True), "special": (10, 14, False)}, "special": "special-spit"},
    "armored": {"file": "infected-armored.png", "clips": {**COMMON, "idle": (8, 4, True), "move": (12, 6, True), "attack": (8, 9, False)}},
    "alpha": {"file": "infected-alpha.png", "clips": {**COMMON, "idle": (8, 5, True), "move": (12, 8, True), "attack": (8, 11, False), "death": (14, 11, False)}},
}

CELL = 96


def build_actor(raw: Path, actor_id: str, spec: dict) -> dict:
    master = key_magenta(Image.open(raw / f"{actor_id}.png"))
    profile = PROFILES[actor_id]
    for fill in (0.74, 0.7, 0.66, 0.62, 0.58):
        rig = Rig(master, CELL, fill=fill)
        rows = []
        clips = {}
        for row, (clip, (frames, fps, loop)) in enumerate(spec["clips"].items()):
            kind = spec.get("special", "special-scream") if clip == "special" else clip
            rows.append(actor_frames(rig, kind, frames, profile))
            clips[clip] = {"row": row, "frames": frames, "fps": fps, "loop": loop}
        if not any(touches_border(image) for images in rows for image in images):
            break
    width = max(len(r) for r in rows) * CELL
    atlas = Image.new("RGBA", (width, len(rows) * CELL))
    for row, images in enumerate(rows):
        for column, image in enumerate(images):
            atlas.alpha_composite(image, (column * CELL, row * CELL))
    atlas = clean_hidden_rgb(atlas)
    atlas.save(ASSETS / "sprites" / spec["file"], optimize=True)
    return {"file": spec["file"], "width": atlas.width, "height": atlas.height, "clips": clips}


UP_CELL = (128, 256)


def build_upright(raw: Path, name: str) -> dict:
    master = trim(strong_despill(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png")))))
    cw, ch = UP_CELL
    big_w, big_h = cw * 2, ch * 2
    scale = min(big_h * 0.9 / master.height, big_w * 0.94 / master.width)
    body = master.resize((round(master.width * scale), round(master.height * scale)), Image.LANCZOS)
    base = Image.new("RGBA", (big_w, big_h))
    left = (big_w - body.width) // 2
    top = big_h - body.height - 6
    base.alpha_composite(body, (left, top))
    arr = np.asarray(base).astype(np.float32)
    hip = top + int(body.height * 0.56)
    centre = big_w // 2
    rows = np.arange(big_h)

    def frame(lift_l: float, lift_r: float, bob: float, shift: float, breathe: float = 0.0) -> Image.Image:
        out = np.zeros_like(arr)
        for x0, x1, lift in ((0, centre, lift_l), (centre, big_w, lift_r)):
            src = np.where(rows >= hip, hip + (rows - hip) * (1 + lift), rows)
            if breathe:
                src = np.where(rows < hip, hip - (hip - rows) * (1 - breathe), src)
            src = np.round(src).astype(int)
            valid = (src >= 0) & (src < big_h)
            out[valid, x0:x1] = arr[src[valid], x0:x1]
        img = Image.fromarray(out.astype(np.uint8), "RGBA")
        img = img.transform(img.size, Image.AFFINE, (1, 0, -shift, 0, 1, bob), resample=Image.BICUBIC)
        return img.resize(UP_CELL, Image.LANCZOS)

    walk = []
    for i in range(8):
        phase = math.sin(i / 8 * 2 * math.pi)
        walk.append(frame(max(0.0, phase) * 0.16, max(0.0, -phase) * 0.16, abs(phase) * 5, phase * 3))
    idle = [frame(0, 0, 0, 0, 0.012 * math.sin(i / 4 * 2 * math.pi)) for i in range(4)]
    atlas = Image.new("RGBA", (8 * cw, 2 * ch))
    for row, images in enumerate((idle, walk)):
        for column, image in enumerate(images):
            atlas.alpha_composite(image, (column * cw, row * ch))
    atlas = clean_hidden_rgb(atlas)
    save_webp(atlas, ASSETS / "sprites" / f"{name}.webp", 88)
    return {
        "file": f"{name}.webp", "width": atlas.width, "height": atlas.height,
        "clips": {"idle": {"row": 0, "frames": 4, "fps": 4}, "walk": {"row": 1, "frames": 8, "fps": 10}},
    }


def touches_border(image: Image.Image) -> bool:
    alpha = np.asarray(image)[..., 3] > 8
    return bool(alpha[0].any() or alpha[-1].any() or alpha[:, 0].any() or alpha[:, -1].any())


def build_vehicle(raw: Path) -> dict:
    master = trim(key_magenta(Image.open(raw / "vehicle.png")))
    cell = CELL
    size = cell * SS
    scale = size * 0.86 / max(master.size)
    body = master.resize((round(master.width * scale), round(master.height * scale)), Image.LANCZOS)

    def frame(dx=0.0, dy=0.0, rot=0.0, dark=0.0):
        canvas = Image.new("RGBA", (size, size))
        canvas.alpha_composite(body, ((size - body.width) // 2 + round(dx * SS), (size - body.height) // 2 + round(dy * SS)))
        if rot:
            canvas = canvas.rotate(math.degrees(rot), resample=Image.BICUBIC)
        if dark:
            arr = np.asarray(canvas).astype(np.float32)
            grey = arr[..., :3].mean(axis=2, keepdims=True)
            arr[..., :3] = (arr[..., :3] * 0.35 + grey * 0.65) * (1 - dark)
            canvas = Image.fromarray(arr.astype(np.uint8), "RGBA")
        return canvas.resize((cell, cell), Image.LANCZOS)

    rows = [
        [frame()],
        [frame(dx=0.35 * math.sin(i * math.pi / 2), dy=0.25 * math.cos(i * math.pi)) for i in range(4)],
        [frame(dx=0.5 * math.sin(i * math.pi / 3), dy=0.6 * math.sin(i * 2 * math.pi / 3), rot=0.012 * math.sin(i * math.pi / 3)) for i in range(6)],
        [frame(rot=0.06, dark=0.35)],
    ]
    atlas = Image.new("RGBA", (6 * cell, 4 * cell))
    for row, images in enumerate(rows):
        for column, image in enumerate(images):
            atlas.alpha_composite(image, (column * cell, row * cell))
    atlas = clean_hidden_rgb(atlas)
    atlas.save(ASSETS / "sprites" / "vehicle-expedition.png", optimize=True)
    return {
        "file": "vehicle-expedition.png", "width": atlas.width, "height": atlas.height,
        "clips": {
            "parked": {"row": 0, "frames": 1, "fps": 1, "loop": False},
            "idle": {"row": 1, "frames": 4, "fps": 8, "loop": True},
            "drive": {"row": 2, "frames": 6, "fps": 14, "loop": True},
            "disabled": {"row": 3, "frames": 1, "fps": 1, "loop": False},
        },
    }


# ----------------------------------------------------------------- textures


def make_seamless(image: Image.Image, size: int = 512) -> Image.Image:
    """Mirror-free seamless tile: blend the image with its half-offset copy."""
    base = image.convert("RGB").resize((size, size), Image.LANCZOS)
    arr = np.asarray(base).astype(np.float32)
    shifted = np.roll(np.roll(arr, size // 2, axis=0), size // 2, axis=1)
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size
    # weight is 0 at the borders of the original (where the seams are) and 1 inside
    wx = 1 - np.abs(x - 0.5) * 2
    wy = 1 - np.abs(y - 0.5) * 2
    w = np.clip(np.minimum(wx, wy) * 3.2, 0, 1)[..., None]
    w = w * w * (3 - 2 * w)
    out = arr * w + shifted * (1 - w)
    return Image.fromarray(out.astype(np.uint8), "RGB")


# ----------------------------------------------------------------- main


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("raw", type=Path)
    parser.add_argument("--only", default="")
    args = parser.parse_args()
    raw = args.raw
    only = set(filter(None, args.only.split(",")))

    def wanted(group):
        return not only or group in only

    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import asset_prompts as P

    if wanted("actors"):
        manifest_path = ASSETS / "sprites" / "atlas-manifest.json"
        atlases = {}
        for actor_id, spec in ACTORS.items():
            info = build_actor(raw, actor_id, spec)
            atlases[actor_id] = {
                "id": actor_id,
                "assetPath": f"./src/assets/sprites/{info['file']}",
                "cell": CELL,
                "directions": ["n"],
                "layout": "single north-facing direction rotated continuously at runtime, clip row, frame column",
                "animationSource": "gpt-image-2 master animated by the procedural rig of scripts/build_art_pack.py",
                "width": info["width"],
                "height": info["height"],
                "clips": info["clips"],
            }
            print("actor", actor_id, info["width"], info["height"])
        info = build_vehicle(raw)
        atlases["vehicle"] = {
            "id": "vehicle",
            "assetPath": "./src/assets/sprites/vehicle-expedition.png",
            "cell": CELL,
            "directions": ["n"],
            "layout": "single orthographic source rotated continuously by heading",
            "animationSource": "gpt-image-2 rigid orthographic master",
            "width": info["width"],
            "height": info["height"],
            "clips": info["clips"],
        }
        manifest = {
            "format": "dead-ground-sprite-atlas-v2",
            "source": "Original gpt-image-2 masters, chroma keyed and animated by a procedural rig",
            "directions": ["n"],
            "atlases": atlases,
        }
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")

    if wanted("props"):
        for name in P.PROPS:
            save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))), 160, 0.96), ASSETS / "props" / f"{name}.webp", 88)
            print("prop", name)

    if wanted("fx"):
        for name in P.FX:
            save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))), 128, 0.96), ASSETS / "fx" / f"{name}.webp", 88)
            print("fx", name)

    if wanted("icons"):
        for name in P.ICONS:
            save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))), 96, 0.92), ASSETS / "icons" / f"{name}.webp", 88)
            print("icon", name)

    if wanted("textures"):
        for name in P.TEXTURES:
            save_webp(make_seamless(Image.open(raw / f"{name}.png"), 512), ASSETS / "textures" / f"{name}.webp", 80)
            print("texture", name)

    if wanted("illustrations"):
        for name in P.ILLUSTRATIONS:
            image = Image.open(raw / f"{name}.png").convert("RGB").resize((960, 640), Image.LANCZOS)
            save_webp(image, ASSETS / "visuals" / f"{name}.webp", 78)
            print("illustration", name)

    if wanted("batch2"):
        for name in P.ICONS_2:
            save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))), 96, 0.92), ASSETS / "icons" / f"{name}.webp", 88)
        for name in P.PORTRAITS_2:
            save_webp(Image.open(raw / f"{name}.png").convert("RGB").resize((320, 320), Image.LANCZOS), ASSETS / "visuals" / f"{name}.webp", 80)
        for name in P.ILLUSTRATIONS_2:
            image = Image.open(raw / f"{name}.png").convert("RGB").resize((720, 480), Image.LANCZOS)
            save_webp(image, ASSETS / "visuals" / f"{name}.webp", 76)
        fog = make_seamless(Image.open(raw / "tex-fog.png"), 512).convert("L")
        alpha = fog.point(lambda v: min(255, int(v * 1.15)))
        save_webp(Image.merge("RGBA", (Image.new("L", fog.size, 236), Image.new("L", fog.size, 242), Image.new("L", fog.size, 240), alpha)),
                  ASSETS / "textures" / "tex-fog.webp", 78)
        print("batch2 ok")

    if wanted("batch3"):
        for name in P.BESTIARY_2:
            save_webp(Image.open(raw / f"{name}.png").convert("RGB").resize((320, 320), Image.LANCZOS), ASSETS / "visuals" / f"{name}.webp", 80)
        for name in P.ICONS_3:
            save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))), 96, 0.92), ASSETS / "icons" / f"{name}.webp", 88)
        print("batch3 ok")

    if wanted("batch4"):
        for name in P.DECOR_4:
            save_webp(fit(strong_despill(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png")))), 160, 0.96), ASSETS / "props" / f"{name}.webp", 88)
        for name in P.ICONS_4:
            save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))), 96, 0.92), ASSETS / "icons" / f"{name}.webp", 88)
        print("batch4 ok")

    if wanted("batch5"):
        for name in P.ICONS_5:
            save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))), 96, 0.92), ASSETS / "icons" / f"{name}.webp", 88)
        print("batch5 ok")

    if wanted("batch6"):
        root = ASSETS.parent.parent
        icon = Image.open(raw / "app-icon.png").convert("RGB")
        icon = icon.crop((70, 70, icon.width - 70, icon.height - 70))  # coins arrondis peints → plein cadre (maskable)
        for size, name in [(512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png")]:
            # Palette de 256 couleurs avec diffusion : ~3× plus léger pour le cache PWA.
            icon.resize((size, size), Image.LANCZOS).quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(root / name, optimize=True)
        menu = Image.open(ASSETS / "visuals" / "menu-sector-fall.webp").convert("RGB")
        w, h = menu.size
        crop_h = int(w * 630 / 1200)
        top = max(0, (h - crop_h) // 2)
        menu.crop((0, top, w, top + crop_h)).resize((1200, 630), Image.LANCZOS).save(root / "og-cover.jpg", quality=82, optimize=True)
        save_webp(fit(clean_hidden_rgb(key_magenta(Image.open(raw / "fx-lightning.png"))), 128, 0.96), ASSETS / "fx" / "fx-lightning.webp", 88)
        # Poussière : la fumée peinte recolorée en beige (le détourage magenta laisse un liseré rose).
        smoke = np.asarray(Image.open(ASSETS / "fx" / "fx-smoke.webp").convert("RGBA")).astype(np.float32)
        lum = smoke[..., :3].mean(axis=2, keepdims=True) / 255
        dust = np.concatenate([lum * np.array([214, 190, 150]), smoke[..., 3:4] * .85], axis=2)
        save_webp(Image.fromarray(np.clip(dust, 0, 255).astype(np.uint8), "RGBA"), ASSETS / "fx" / "fx-dust.webp", 88)
        # Halo chaud procédural : un dégradé radial se détoure mal sur magenta.
        yy, xx = np.mgrid[0:128, 0:128]
        r = np.sqrt((xx - 63.5) ** 2 + (yy - 63.5) ** 2) / 64
        a = np.clip(1 - r, 0, 1) ** 2.2
        glow = np.dstack([np.full_like(a, 255), np.full_like(a, 214), np.full_like(a, 150), a * 255]).astype(np.uint8)
        save_webp(Image.fromarray(glow, "RGBA"), ASSETS / "fx" / "fx-glow.webp", 90)
        rain = make_seamless(Image.open(raw / "tex-rain.png"), 512).convert("L")
        save_webp(rain.convert("RGB"), ASSETS / "textures" / "tex-rain.webp", 78)
        print("batch6 ok")

    if wanted("batch7"):
        for name in P.BASE_PROPS_7:
            save_webp(fit(strong_despill(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png")))), 160, 0.96), ASSETS / "props" / f"{name}.webp", 88)
        print("batch7 ok")

    if wanted("batch8"):
        for name in P.EVENTS_8:
            save_webp(Image.open(raw / f"{name}.png").convert("RGB").resize((480, 320), Image.LANCZOS), ASSETS / "visuals" / f"{name}.webp", 76)
        print("batch8 ok")

    if wanted("batch9"):
        manifest_path = ASSETS / "sprites" / "atlas-manifest.json"
        manifest = json.loads(manifest_path.read_text())
        for actor_id, spec in NPC_ACTORS.items():
            info = build_actor(raw, actor_id, spec)
            manifest["atlases"][actor_id] = {
                "id": actor_id,
                "assetPath": f"./src/assets/sprites/{info['file']}",
                "cell": CELL,
                "directions": ["n"],
                "layout": "single north-facing direction rotated continuously at runtime, clip row, frame column",
                "animationSource": "gpt-image-2 master animated by the procedural rig of scripts/build_art_pack.py",
                "width": info["width"],
                "height": info["height"],
                "clips": info["clips"],
            }
            print("npc", actor_id, info["width"], info["height"])
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")

    if wanted("batch10"):
        # Les deux poses partagent la même échelle pour que le battement ne « pompe » pas.
        crows = [trim(strong_despill(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png"))))) for name in P.CROWS_10]
        scale = 60 / max(max(c.size) for c in crows)
        for name, crow in zip(P.CROWS_10, crows):
            sized = crow.resize((max(1, round(crow.width * scale)), max(1, round(crow.height * scale))), Image.LANCZOS)
            canvas = Image.new("RGBA", (64, 64))
            canvas.alpha_composite(sized, ((64 - sized.width) // 2, (64 - sized.height) // 2))
            save_webp(canvas, ASSETS / "fx" / f"{name}.webp", 90)
        print("batch10 ok")

    if wanted("batch11"):
        for name in P.TRACKS_11:
            save_webp(fit(strong_despill(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png")))), 96, 0.94), ASSETS / "fx" / f"{name}.webp", 88)
        print("batch11 ok")

    if wanted("batch13"):
        # Figurines debout de la vue immersive : marche procédurale (jambe levée en
        # alternance, rebond, balancement) sur un master de face ou de dos.
        upright = {}
        for name in P.UPRIGHT_13:
            info = build_upright(raw, name)
            upright[name] = info
            print("upright", name, info["width"], info["height"])
        # Disposition reprise telle quelle par UPRIGHT_CELL / UPRIGHT_CLIPS de src/art.js.
        clouds = Image.open(raw / "sky-clouds.png").convert("L").resize((1536, 1024), Image.LANCZOS)
        clouds = clouds.crop((0, 160, 1536, 864)).resize((1024, 470), Image.LANCZOS)
        lum = np.asarray(clouds).astype(np.float32) / 255.0
        alpha = np.clip((lum - 0.06) / 0.8, 0, 1) ** 0.9
        tone = (200 + lum * 55).astype(np.uint8)
        cloud_rgba = np.dstack([tone, tone, tone, (alpha * 255).astype(np.uint8)])
        save_webp(Image.fromarray(cloud_rgba, "RGBA"), ASSETS / "visuals" / "sky-clouds.webp", 80)
        skyline = strong_despill(clean_hidden_rgb(key_magenta(Image.open(raw / "sky-skyline.png"))))
        # Silhouette monochrome : plus de brume ni de fumée translucides à frange.
        sk = np.asarray(skyline).astype(np.float32)
        lum = sk[..., :3].mean(axis=2, keepdims=True) / 255.0
        tint = np.array([52.0, 58.0, 46.0]) + lum * np.array([60.0, 62.0, 48.0])
        sk_alpha = np.where(sk[..., 3] > 150, 255.0, 0.0)
        skyline = keep_main_components(Image.fromarray(np.dstack([tint, sk_alpha]).astype(np.uint8), "RGBA"))
        box = skyline.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
        skyline = skyline.crop((0, box[1], skyline.width, skyline.height))
        skyline = skyline.resize((1280, max(1, round(skyline.height * 1280 / skyline.width))), Image.LANCZOS)
        save_webp(skyline, ASSETS / "visuals" / "sky-skyline.webp", 84)
        print("batch13 ok", skyline.size)

    if wanted("batch17"):
        # Sol vectoriel de la vue immersive (herbe, dalles, eau) et arbres debout.
        for name in P.GROUND_17:
            save_webp(make_seamless(Image.open(raw / f"{name}.png"), 512), ASSETS / "textures" / f"{name}.webp", 80)
        for name in P.TREES_17:
            tree = trim(strong_despill(clean_hidden_rgb(key_magenta(Image.open(raw / f"{name}.png")))), 2)
            scale = 512 / tree.height
            tree = tree.resize((max(1, round(tree.width * scale)), 512), Image.LANCZOS)
            save_webp(tree, ASSETS / "sprites" / f"{name}.webp", 84)
            print("tree", name, tree.size)
        print("batch17 ok")

    if wanted("batch20"):
        # Survivants de la base debout (même disposition que le lot 13).
        for name in P.UPRIGHT_20:
            info = build_upright(raw, name)
            print("upright", name, info["width"], info["height"])
        print("batch20 ok")


if __name__ == "__main__":
    main()
