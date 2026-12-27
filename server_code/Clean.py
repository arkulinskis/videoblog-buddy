"""Cleaning what the browser sends: the editor's decisions (edit), the publish kit, thumbnails, take markers
and clicks. Everything is bounded (counts, lengths, number ranges) so a bad or hostile client can't store
junk. Keep the shapes in step with VB.DEFAULT_EDIT / VB.newScene in web/pages/_a_core.html.
"""
import re

KINDS = ("youtube", "short", "reel", "square", "tutorial", "devlog")
STATUSES = ("idea", "script", "recorded", "edited", "published")
ASPECTS = ("16:9", "9:16", "1:1")
LAYOUTS = ("pip", "stack", "crop", "screen", "cam", "side")
BGS = ("red", "sunset", "ocean", "mint", "grape", "night", "paper", "blur")
CAM_POS = ("br", "bl", "tr", "tl")
CAM_SHAPES = ("circle", "rounded", "square")
TRANSITIONS = ("cut", "fade", "dip")
CARD_STYLES = ("classic", "bold", "minimal", "app", "subscribe", "endscreen")
TEXT_STYLES = ("lower", "callout", "caption", "title", "arrow")
TEXT_POS = ("bl", "bc", "br", "tl", "tc", "tr", "c")
MARKER_KINDS = ("chapter", "highlight", "note", "oops")
THUMB_TPLS = ("bold", "split", "emoji", "minimal", "news")
MODES = ("screen_cam", "screen", "cam", "file")
BOX_KINDS = ("blur", "spot", "box")
CAPTION_STYLES = ("clean", "karaoke", "bold", "box")
CAPTION_POS = ("bottom", "middle", "top")
BEATS = ("", "lofi", "upbeat", "chill", "techno")
VOICE_FX = ("off", "clean", "broadcast", "warm")
LUTS = ("none", "studio", "news", "warm", "cool", "teal", "film", "golden", "airy", "moody", "neon", "green", "vintage", "bleach", "bw",
        "noir", "cube")
LOOK_TARGETS = ("cam", "all")
FRAME_STYLES = ("desk", "ticker", "breaking", "bug", "live", "studio", "panel", "glass", "sport", "minimal", "headline", "quote", "rec")
FRAME_TRANS = ("none", "fade", "slide_l", "slide_r", "slide_u", "slide_d", "wipe", "split", "zoom", "pop", "blur", "flip", "drop")
FRAME_FONTS = ("condensed", "anton", "bebas", "roboto", "serif", "mono")
FRAME_POS = ("bl", "br", "tl", "tr")
PRESET_KINDS = ("frame", "look")
MAX_FRAMES = 12
WORD_SOURCES = ("whisper", "script", "sample", "typed")
PRIVACY = ("private", "unlisted", "public")

MAX_SCENES = 60
MAX_CUTS = 300
MAX_ZOOMS = 120
MAX_TEXTS = 40
MAX_MARKERS = 400
MAX_CLICKS = 4000
MAX_BOXES = 30
MAX_SHOTS = 40
MAX_HIDES = 40
MAX_PATH = 450
MAX_FIXES = 40
MAX_CHAPTERS = 60
MAX_SCREENS = 10
HIDE_KINDS = ("area", "email", "key", "phone", "card", "name")
FIX_SHOWS = ("keep", "zoom", "still")
SHOT_KINDS = ("left", "right", "table", "orbit", "push", "float")
MAX_WORDS = 12000
MAX_SECONDS = 4 * 3600


def _lst(x) -> list:
    """x if it is a list, else an empty list (typed for Anvil's validator)."""
    return x if isinstance(x, list) else []


def _dct(x) -> dict:
    """x if it is a dict, else an empty dict (typed for Anvil's validator)."""
    return x if isinstance(x, dict) else {}


def num(v, lo, hi, default=0.0, digits=3):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if f != f:  # NaN
        return default
    return round(min(hi, max(lo, f)), digits)


def pick(v, allowed, default):
    return v if v in allowed else default


def s(v, limit, multiline=False):
    out = "" if v is None else str(v)
    out = out.replace("\r\n", "\n")
    if not multiline:
        out = re.sub(r"\s+", " ", out)
    return out.strip()[:limit]


def ident(v):
    v = s(v, 40)
    return v if re.match(r"^[A-Za-z0-9_-]{1,40}$", v) else None


def color(v, default="#cc181e"):
    v = s(v, 9)
    return v if re.match(r"^#[0-9a-fA-F]{6}$", v) else default


def pairs(v, limit, hi=MAX_SECONDS):
    out = []
    for p in (v if isinstance(v, list) else [])[:limit]:
        if isinstance(p, (list, tuple)) and len(p) == 2:
            a, b = num(p[0], 0, hi), num(p[1], 0, hi)
            if b - a >= 0.05:
                out.append([a, b])
    out.sort()
    return out


def cam(v, partial=False):
    """Camera bubble settings. partial=True: a per-scene override (only the keys given)."""
    v = v if isinstance(v, dict) else {}
    out = {}
    if not partial or "pos" in v:
        out["pos"] = pick(v.get("pos"), CAM_POS, "br")
    if not partial or "size" in v:
        out["size"] = num(v.get("size"), 0.1, 0.5, 0.24)
    if not partial or "shape" in v:
        out["shape"] = pick(v.get("shape"), CAM_SHAPES, "circle")
    if not partial or "border" in v:
        out["border"] = v.get("border") is not False
    if not partial or "hidden" in v:
        out["hidden"] = bool(v.get("hidden"))
    return out


def zooms(v):
    out = []
    for z in (v if isinstance(v, list) else [])[:MAX_ZOOMS]:
        if not isinstance(z, dict):
            continue
        a, b = num(z.get("s"), 0, MAX_SECONDS), num(z.get("e"), 0, MAX_SECONDS)
        if b - a < 0.2:
            continue
        pts = []
        for p in (z.get("pts") if isinstance(z.get("pts"), list) else [])[:40]:
            if isinstance(p, (list, tuple)) and len(p) == 3:
                pts.append([num(p[0], 0, MAX_SECONDS), num(p[1], 0, 1, 0.5, 4), num(p[2], 0, 1, 0.5, 4)])
        if not pts:
            pts = [[a, 0.5, 0.5]]
        out.append({"s": a, "e": b, "z": num(z.get("z"), 1.1, 3, 1.6, 2), "pts": pts, "auto": bool(z.get("auto"))})
    out.sort(key=lambda z: z["s"])
    return out


def shots(v):
    """3D shots of a take: [{s, e, k}], in order, never overlapping."""
    out = []
    for q in sorted((x for x in _lst(v) if isinstance(x, dict)), key=lambda x: num(x.get("s"), 0, MAX_SECONDS))[:MAX_SHOTS]:
        a, b = num(q.get("s"), 0, MAX_SECONDS), num(q.get("e"), 0, MAX_SECONDS)
        if out:
            a = max(a, out[-1]["e"])
        if b - a >= 0.8 and q.get("k") in SHOT_KINDS:
            out.append({"s": a, "e": b, "k": q["k"]})
    return out


def texts(v):
    out = []
    for t in (v if isinstance(v, list) else [])[:MAX_TEXTS]:
        if not isinstance(t, dict):
            continue
        body = s(t.get("text"), 140)
        if not body:
            continue
        a, b = num(t.get("s"), 0, MAX_SECONDS), num(t.get("e"), 0, MAX_SECONDS)
        if b - a < 0.2:
            b = a + 3
        out.append({"id": ident(t.get("id")) or "t%d" % len(out), "s": a, "e": b, "text": body, "sub": s(t.get("sub"), 140),
                    "style": pick(t.get("style"), TEXT_STYLES, "lower"), "pos": pick(t.get("pos"), TEXT_POS, "bl")})
    return out


def boxes(v):
    """Spotlight / red box regions (and hide boxes made before New Dawn) / / red box regions on the screen, in screen coordinates (0..1)."""
    out = []
    for b in (v if isinstance(v, list) else [])[:MAX_BOXES]:
        if not isinstance(b, dict):
            continue
        a, e = num(b.get("s"), 0, MAX_SECONDS), num(b.get("e"), 0, MAX_SECONDS)
        if e - a < 0.2:
            continue
        x, y = num(b.get("x"), 0, 0.98, 0.4, 4), num(b.get("y"), 0, 0.98, 0.4, 4)
        w, h = num(b.get("w"), 0.02, 1 - x, 0.2, 4), num(b.get("h"), 0.02, 1 - y, 0.15, 4)
        out.append({"id": ident(b.get("id")) or "b%d" % len(out), "s": a, "e": e, "x": x, "y": y, "w": w, "h": h,
                    "kind": pick(b.get("kind"), BOX_KINDS, "blur")})
    return out


def hides(v, take_ids):
    """Private data covered for a whole take: [{id, take, label, kind, x, y, w, h, t, s, e, path, lost}] (VB.covers in
    vb-hide.js). Nothing is ever cut off quietly here: a path that is too long becomes one cover over all of it."""
    out = []
    for h in _lst(v)[:MAX_HIDES]:
        if not isinstance(h, dict) or h.get("take") not in take_ids:
            continue
        x, y = num(h.get("x"), 0, 0.995, 0, 4), num(h.get("y"), 0, 0.995, 0, 4)
        w, hh = num(h.get("w"), 0.003, 1 - x, 0.1, 4), num(h.get("h"), 0.003, 1 - y, 0.05, 4)
        a, e = num(h.get("s"), 0, MAX_SECONDS, 0), num(h.get("e"), 0, MAX_SECONDS, MAX_SECONDS)
        path = None
        if isinstance(h.get("path"), list):
            path = []
            for r in h["path"]:
                if isinstance(r, (list, tuple)) and len(r) >= 6:
                    px, py = num(r[2], 0, 1, 0, 4), num(r[3], 0, 1, 0, 4)
                    row = [num(r[0], 0, MAX_SECONDS), num(r[1], 0, MAX_SECONDS), px, py, num(r[4], 0, 1 - px, 0, 4), num(r[5], 0, 1 - py, 0, 4)]
                    path.append(row + [1] if len(r) > 6 and r[6] else row)
            if len(path) > MAX_PATH:
                x, y = min(r[2] for r in path), min(r[3] for r in path)
                w, hh = max(r[2] + r[4] for r in path) - x, max(r[3] + r[5] for r in path) - y
                path = None
        lost = [[num(r[0], 0, MAX_SECONDS), num(r[1], 0, MAX_SECONDS), 1 if len(r) > 2 and r[2] else 0]
                for r in _lst(h.get("lost"))[:200] if isinstance(r, (list, tuple)) and len(r) >= 2]
        out.append({"id": ident(h.get("id")) or "h%d" % len(out), "take": h["take"], "label": s(h.get("label"), 60),
                    "kind": pick(h.get("kind"), HIDE_KINDS, "area"), "x": x, "y": y, "w": w, "h": hh,
                    "t": num(h.get("t"), 0, MAX_SECONDS), "s": a, "e": max(e, a), "path": path, "lost": lost})
    return out


def fixes(v):
    """Sentences recorded again: [{id, key, a, b, len, text, words, show}] in take seconds, never overlapping."""
    out = []
    for f in sorted((x for x in _lst(v) if isinstance(x, dict)), key=lambda x: num(x.get("a"), 0, MAX_SECONDS))[:MAX_FIXES]:
        a, b, key = num(f.get("a"), 0, MAX_SECONDS), num(f.get("b"), 0, MAX_SECONDS), s(f.get("key"), 140)
        if b - a < 0.1 or not re.match(r"^fix:[A-Za-z0-9_-]{1,40}:[A-Za-z0-9_-]{1,40}$", key) or (out and a < out[-1]["b"]):
            continue
        length = num(f.get("len"), 0.1, 120, b - a)
        said = words({"words": f.get("words")})
        out.append({"id": ident(f.get("id")) or "x%d" % len(out), "key": key, "a": a, "b": b, "len": length, "text": s(f.get("text"), 500),
                    "words": said["words"][:200] if said else [], "show": pick(f.get("show"), FIX_SHOWS, "keep")})
    return out


def chapters(v):
    """[{s: scene id, t: take second or None, label}], in the order the maker gave them."""
    out = []
    for c in _lst(v)[:MAX_CHAPTERS]:
        if isinstance(c, dict) and ident(c.get("s")):
            out.append({"s": ident(c.get("s")), "t": None if c.get("t") is None else num(c.get("t"), 0, MAX_SECONDS, 0, 2), "label": s(c.get("label"), 80)})
    return out


def recipe(v):
    """The app demo recipe: {parts: [{k, title, say, show, secs}]}. Empty = this video has no recipe."""
    out = []
    for p in _lst(_dct(v).get("parts"))[:9]:
        if isinstance(p, dict) and ident(p.get("k")):
            out.append({"k": ident(p.get("k")), "title": s(p.get("title"), 60), "say": s(p.get("say"), 600, multiline=True),
                        "show": s(p.get("show"), 140), "secs": int(num(p.get("secs"), 3, 180, 15, 0))})
    return {"parts": out} if out else {}


def screens(v):
    """The app's screens this video shows: [{id, label, pic, scene, t, state, at}]. pic is a small still."""
    out = []
    for q in _lst(v)[:MAX_SCREENS]:
        if not isinstance(q, dict):
            continue
        pic = thumb(q.get("pic"))
        if pic is None or len(pic) > 60000:
            continue
        out.append({"id": ident(q.get("id")) or "p%d" % len(out), "label": s(q.get("label"), 60) or "Screen %d" % (len(out) + 1), "pic": pic,
                    "scene": ident(q.get("scene")) or "", "t": num(q.get("t"), 0, MAX_SECONDS, 0, 2),
                    "state": pick(q.get("state"), ("", "same", "small", "changed"), ""), "at": s(q.get("at"), 30)})
    return out


def captions(v):
    v = v if isinstance(v, dict) else {}
    return {"on": bool(v.get("on")), "style": pick(v.get("style"), CAPTION_STYLES, "karaoke"), "pos": pick(v.get("pos"), CAPTION_POS, "bottom"),
            "size": num(v.get("size"), 0.6, 1.8, 1, 2), "upper": bool(v.get("upper")), "color": color(v.get("color"), "#ffde00")}


def words(v):
    """A take's transcript: {src, lang, words: [[start, end, word], ...]} (seconds of the take)."""
    v = v if isinstance(v, dict) else {}
    out = []
    for w in _lst(v.get("words"))[:MAX_WORDS]:
        if isinstance(w, (list, tuple)) and len(w) >= 3:
            word = s(w[2], 40)
            if not word:
                continue
            a = num(w[0], 0, MAX_SECONDS, 0, 2)
            out.append([a, max(a + 0.02, num(w[1], 0, MAX_SECONDS, a, 2)), word])
    out.sort(key=lambda w: w[0])
    if not out:
        return None
    return {"src": pick(v.get("src"), WORD_SOURCES, "typed"), "lang": s(v.get("lang"), 12) or "en", "words": out}


def look(v):
    """The colour look: a LUT (built in, or a .cube kept in the browser), light and colour fixes, key light, reframe."""
    v = v if isinstance(v, dict) else {}
    light = _dct(v.get("light"))
    crop = _dct(v.get("crop"))
    out = {"on": bool(v.get("on")), "target": pick(v.get("target"), LOOK_TARGETS, "cam"), "lut": pick(v.get("lut"), LUTS, "none"),
           "amt": num(v.get("amt"), 0, 1, 1, 2), "cube": s(v.get("cube"), 60), "exposure": num(v.get("exposure"), -2, 2, 0, 2)}
    for k in ("contrast", "highlights", "shadows", "temp", "tint", "sat", "vib"):
        out[k] = num(v.get(k), -1, 1, 0, 2)
    for k in ("fade", "sharpen", "smooth", "grain", "vignette"):
        out[k] = num(v.get(k), 0, 1, 0, 2)
    out["light"] = {"on": bool(light.get("on")), "x": num(light.get("x"), 0, 1, 0.5, 3), "y": num(light.get("y"), 0, 1, 0.38, 3),
                    "size": num(light.get("size"), 0.08, 1, 0.35, 2), "power": num(light.get("power"), 0, 1, 0.4, 2),
                    "warm": num(light.get("warm"), -1, 1, 0.3, 2)}
    out["crop"] = {"z": num(crop.get("z"), 1, 2.5, 1, 2), "x": num(crop.get("x"), 0, 1, 0.5, 3), "y": num(crop.get("y"), 0, 1, 0.5, 3),
                   "mirror": bool(crop.get("mirror"))}
    if out["lut"] == "cube" and not out["cube"]:
        out["lut"] = "none"
    return out


def frame(v, index=0, design_only=False):
    """One on-screen frame (a newsroom graphic). design_only: a layer of a saved preset (no id)."""
    if not isinstance(v, dict) or v.get("style") not in FRAME_STYLES:
        return None
    a, e = num(v.get("s"), 0, MAX_SECONDS, 0, 2), num(v.get("e"), 0, MAX_SECONDS, 8, 2)
    if e - a < 0.3:
        e = a + 3
    out = {"style": v.get("style"), "tag": s(v.get("tag"), 24), "title": s(v.get("title"), 90), "sub": s(v.get("sub"), 240, multiline=True),
           "ticker": s(v.get("ticker"), 500), "logo": s(v.get("logo"), 24), "color": color(v.get("color"), "#cc181e"),
           "accent": color(v.get("accent"), "#ffc400"), "font": pick(v.get("font"), FRAME_FONTS, "condensed"),
           "pos": pick(v.get("pos"), FRAME_POS, "bl"), "size": num(v.get("size"), 0.6, 1.6, 1, 2), "clock": bool(v.get("clock")),
           "speed": num(v.get("speed"), 0.3, 3, 1, 2), "all": v.get("all") is not False, "s": a, "e": e, "cards": bool(v.get("cards")),
           "tin": pick(v.get("tin"), FRAME_TRANS, "fade"), "tout": pick(v.get("tout"), FRAME_TRANS, "fade"),
           "din": num(v.get("din"), 0.1, 3, 0.6, 2), "dout": num(v.get("dout"), 0.1, 3, 0.5, 2)}
    if not design_only:
        out["id"] = ident(v.get("id")) or "f%d" % index
    return out


def frames(v):
    out, seen = [], set()
    for i, f in enumerate((v if isinstance(v, list) else [])[:MAX_FRAMES]):
        c = frame(f, i)
        if c:
            if c["id"] in seen:
                c["id"] = "f%d" % i
                while c["id"] in seen:
                    c["id"] += "x"
            seen.add(c["id"])
            out.append(c)
    return out


def preset(kind, v):
    """What a saved preset keeps: a frame set {layers: [...]} or a look."""
    v = v if isinstance(v, dict) else {}
    if kind == "look":
        return look(dict(v, on=True))
    raw: list = _lst(v.get("layers"))
    return {"layers": [f for f in (frame(x, i, design_only=True) for i, x in enumerate(raw[:MAX_FRAMES])) if f]}


def scene(v, take_ids):
    if not isinstance(v, dict):
        return None
    sid = ident(v.get("id"))
    if not sid:
        return None
    if v.get("type") == "card":
        return {"id": sid, "type": "card", "style": pick(v.get("style"), CARD_STYLES, "classic"), "title": s(v.get("title"), 90),
                "sub": s(v.get("sub"), 140), "dur": num(v.get("dur"), 1, 20, 3, 2), "color": color(v.get("color")),
                "emoji": s(v.get("emoji"), 8)}
    take = v.get("take")
    if take not in take_ids:
        return None
    a, b = num(v.get("in"), 0, MAX_SECONDS), num(v.get("out"), 0, MAX_SECONDS)
    if b - a < 0.2:
        return None
    out = {"id": sid, "type": "take", "take": take, "in": a, "out": b, "cuts": pairs(v.get("cuts"), MAX_CUTS),
           "speed": num(v.get("speed"), 0.5, 2, 1, 2), "layout": pick(v.get("layout"), LAYOUTS + ("",), ""),
           "zooms": zooms(v.get("zooms")), "shots": shots(v.get("shots")), "texts": texts(v.get("texts")), "boxes": boxes(v.get("boxes")),
           "fixes": fixes(v.get("fixes")), "mute": bool(v.get("mute"))}
    if isinstance(v.get("cam"), dict) and v.get("cam"):
        out["cam"] = cam(v.get("cam"), partial=True)
    return out


def edit(v, take_ids):
    """The editor's whole state for one video."""
    v = v if isinstance(v, dict) else {}
    scenes = []
    for sc in _lst(v.get("scenes"))[:MAX_SCENES]:
        c = scene(sc, take_ids)
        if c:
            scenes.append(c)
    music = _dct(v.get("music"))
    zoom = _dct(v.get("zoom"))
    sfx = _dct(v.get("sfx"))
    return {"v": 1, "aspect": pick(v.get("aspect"), ASPECTS, "16:9"), "layout": pick(v.get("layout"), LAYOUTS, "pip"),
            "bg": pick(v.get("bg"), BGS, "red"), "pad": num(v.get("pad"), 0, 0.16, 0.05), "radius": num(v.get("radius"), 0, 40, 14, 0),
            "cam": cam(v.get("cam")), "zoom": {"auto": zoom.get("auto") is not False, "level": num(zoom.get("level"), 1.2, 3, 1.7, 2),
                     "lead": num(zoom.get("lead"), 0, 3, 0.7, 2), "hold": num(zoom.get("hold"), 0.8, 8, 2.4, 2),
                     "travel": num(zoom.get("travel"), 0.2, 1.5, 0.55, 2)},
            "transition": pick(v.get("transition"), TRANSITIONS, "fade"), "voice": num(v.get("voice"), 0, 2, 1, 2),
            "music": {"vol": num(music.get("vol"), 0, 1, 0.25, 2), "name": s(music.get("name"), 120), "duck": music.get("duck") is not False,
                      "gen": pick(music.get("gen"), BEATS, "")},
            "sfx": {"clicks": bool(sfx.get("clicks")), "whoosh": bool(sfx.get("whoosh")), "vol": num(sfx.get("vol"), 0, 1, 0.6, 2)},
            "voice_fx": pick(v.get("voice_fx"), VOICE_FX, "off"), "captions": captions(v.get("captions")),
            "watermark": s(v.get("watermark"), 40), "progress": bool(v.get("progress")), "look": look(v.get("look")),
            "frames": frames(v.get("frames")), "hides": hides(v.get("hides"), take_ids), "scenes": scenes}


def publish(v):
    v = v if isinstance(v, dict) else {}
    titles = [s(t, 100) for t in _lst(v.get("titles"))[:6] if s(t, 100)]
    checks = _dct(v.get("checks"))
    return {"title": s(v.get("title"), 100), "titles": titles, "description": s(v.get("description"), 5000, multiline=True),
            "tags": s(v.get("tags"), 500), "hashtags": s(v.get("hashtags"), 300), "pinned": s(v.get("pinned"), 1000, multiline=True),
            "caption": s(v.get("caption"), 2200, multiline=True), "chapters": chapters(v.get("chapters")),
            "checks": {ident(k): bool(x) for k, x in list(checks.items())[:30] if ident(k)}, "yt": yt(v.get("yt"))}


def yt(v):
    """What the direct YouTube upload returned: the video id, privacy and when."""
    v = v if isinstance(v, dict) else {}
    vid = s(v.get("id"), 20)
    if not re.match(r"^[A-Za-z0-9_-]{6,20}$", vid):
        return {}
    return {"id": vid, "privacy": pick(v.get("privacy"), PRIVACY, "private"), "at": s(v.get("at"), 30), "publish_at": s(v.get("publish_at"), 30),
            "captions": bool(v.get("captions")), "thumb": bool(v.get("thumb"))}


def thumb(v):
    """A small JPEG/PNG/WebP data URL for the library card (at most ~120 KB)."""
    v = "" if v is None else str(v)
    if not v:
        return ""
    if len(v) > 160000 or not re.match(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", v):
        return None
    return v


def thumb_design(v):
    v = v if isinstance(v, dict) else {}
    return {"tpl": pick(v.get("tpl"), THUMB_TPLS, "bold"), "text": s(v.get("text"), 60), "text2": s(v.get("text2"), 60),
            "color": color(v.get("color"), "#ffde00"), "bg": color(v.get("bg"), "#cc181e"), "emoji": s(v.get("emoji"), 8),
            "take": s(v.get("take"), 40), "t": num(v.get("t"), 0, MAX_SECONDS), "face": v.get("face") is not False,
            "arrow": bool(v.get("arrow"))}


def markers(v):
    out = []
    for m in (v if isinstance(v, list) else [])[:MAX_MARKERS]:
        if isinstance(m, (list, tuple)) and len(m) >= 2:
            out.append([num(m[0], 0, MAX_SECONDS, 0, 2), pick(m[1], MARKER_KINDS, "chapter"), s(m[2] if len(m) > 2 else "", 80)])
    out.sort(key=lambda m: m[0])
    return out


def clicks(v):
    out = []
    for c in (v if isinstance(v, list) else [])[:MAX_CLICKS]:
        if isinstance(c, (list, tuple)) and len(c) >= 3:
            out.append([num(c[0], 0, MAX_SECONDS, 0, 2), num(c[1], 0, 1, 0.5, 4), num(c[2], 0, 1, 0.5, 4)])
    out.sort(key=lambda c: c[0])
    return out


def track(v):
    """Facts about one recorded track: {w, h, type, surface}."""
    v = v if isinstance(v, dict) else {}
    if not v:
        return None
    return {"w": int(num(v.get("w"), 0, 8192, 0, 0)), "h": int(num(v.get("h"), 0, 8192, 0, 0)), "type": s(v.get("type"), 60),
            "surface": pick(v.get("surface"), ("browser", "window", "monitor", "camera", "file", "sample", ""), ""),
            "audio": bool(v.get("audio"))}
