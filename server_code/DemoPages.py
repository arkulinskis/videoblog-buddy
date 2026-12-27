"""Demo pages (New Dawn, round 2): one public link per video, #demo/<slug>, with the video (a YouTube link), up to
three lines and one button. Private until the owner publishes it; the owner can take it down at any time, and an admin
can take a page down for good (`blocked`).

Care against phishing: the button only takes an https link to a normal domain name (no login names in it, no bare IP
numbers, no look-alike letters, no link shorteners, no link inside the link), the page always shows the domain under
the button, and every public page has a Report link. The page never shows who made it: no name, no email.
"""
import re
import secrets
from urllib.parse import urlsplit

import anvil.server
import anvil.tables as tables
from anvil.tables import app_tables

from . import common as C
from . import Clean

MAX_PAGES = 40
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"
SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rebrand.ly", "shorturl.at", "rb.gy",
              "t.ly", "tiny.cc", "lnkd.in", "s.id", "v.gd", "shorte.st", "adf.ly", "bl.ink", "qrco.de")
HOST = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$")


def check_link(raw):
    """(link, domain, problem): the button's link if it is safe to show, or why not."""
    u = C.text(raw, 400)
    if not u:
        return "", "", "Add the link the button opens."
    if re.search(r"[\s\\<>\"'`\x00-\x1f]", u) or not u.isascii():
        return "", "", "That link has characters in it that links to websites don't have."
    if not u.lower().startswith("https://"):
        return "", "", "The button's link has to start with https://"
    try:
        p = urlsplit(u)
        host, port, user = (p.hostname or "").lower(), p.port, p.username
    except ValueError:
        return "", "", "That link doesn't look right."
    if user is not None or "@" in p.netloc:
        return "", "", "Links with an @ before the domain aren't allowed: they hide where the link goes."
    if port not in (None, 443):
        return "", "", "Links with a port number aren't allowed on a public page."
    if not HOST.match(host):
        return "", "", "Use a link to a normal website, such as https://yourapp.com"
    if "xn--" in host:
        return "", "", "Domains with special letters aren't allowed here: they can look like another site."
    bare = host[4:] if host.startswith("www.") else host
    if bare in SHORTENERS:
        return "", "", "Use the full link instead of a short one, so visitors can see where the button goes."
    if re.search(r"(https?:|%3a)(//|%2f%2f)", u[8:], re.I):
        return "", "", "That link has another link inside it. Use the page's own address."
    return u, bare, None


def youtube_id(raw):
    """The video id in a YouTube link (or a bare id), or ''."""
    t = C.text(raw, 300)
    m = re.match(r"^https?://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?(?:[^#]*&)?v=|shorts/|embed/|live/)|youtu\.be/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])", t)
    if m:
        return m.group(1)
    return t if re.match(r"^[A-Za-z0-9_-]{11}$", t) else ""


def _public(r):
    v = r["video"]
    p = v["product"] if v is not None else None
    link, domain, problem = check_link(r["button_url"])  # checked again on the way out
    return {"slug": r["slug"], "title": r["title"] or "", "lines": [str(x) for x in (r["lines"] or [])][:3],
            "button": "" if problem else (r["button"] or "Try it"), "url": "" if problem else link, "domain": "" if problem else domain,
            "youtube": r["youtube"] or "", "poster": r["poster"] or "",
            "color": (p["color"] if p is not None else "") or "#cc181e"}


def _mine(r):
    out = _public(r)
    out.update({"button": r["button"] or "", "url": r["button_url"] or "", "published": bool(r["published"]), "blocked": bool(r["blocked"]),
                "updated": C.iso(r["updated"])})
    return out


def _video(video_id, me):
    v = C.row_by_id(app_tables.videos, video_id)
    return v if v is not None and v["owner"] == me else None


def _page_of(v, me):
    for r in app_tables.demo_pages.search(tables.order_by("created"), video=v, owner=me):
        return r
    return None


@anvil.server.callable(require_user=True)
def demo_page_mine(video_id):
    """The owner's page for one video (page: None when there is none yet)."""
    me = C.require_user()
    v = _video(video_id, me)
    if v is None:
        return C.fail("That video isn't in your library.")
    r = _page_of(v, me)
    return C.ok(page=_mine(r) if r is not None else None)


@anvil.server.callable(require_user=True)
def demo_page_save(video_id, fields, publish=None):
    """Save the page. publish: True = put it online, False = take it down, None = leave it as it is.
    Everything that would be online is checked before it is saved."""
    me = C.require_user()
    if C.rate_limited("demo_page", 120, 3600):
        return C.fail("That's a lot of changes in one hour. Please try again a bit later.")
    fields = fields if isinstance(fields, dict) else {}
    raw_lines = fields.get("lines")
    vals = {"title": C.text(fields.get("title"), 90),
            "lines": [x for x in (C.text(y, 140) for y in (raw_lines if isinstance(raw_lines, list) else [])[:3]) if x],
            "button": C.text(fields.get("button"), 30), "button_url": C.text(fields.get("url"), 400),
            "youtube": youtube_id(fields.get("youtube"))}
    return _save(me, video_id, vals, C.text(fields.get("youtube"), 300), publish)


@tables.in_transaction
def _save(me, video_id, vals, typed, publish):
    v = _video(video_id, me)
    if v is None:
        return C.fail("That video isn't in your library.")
    r = _page_of(v, me)
    online = bool(publish) if publish is not None else bool(r is not None and r["published"])
    if online:
        if r is not None and r["blocked"]:
            return C.fail("This page was taken down after a check. Write to support if you think that's a mistake.")
        if len(vals["title"]) < 2:
            return C.fail("Give the page a title.")
        if not vals["youtube"]:
            return C.fail("That isn't a YouTube link." if typed else "Add the video's YouTube link first.")
        problem = check_link(vals["button_url"])[2]
        if problem:
            return C.fail(problem)
        if not vals["button"]:
            return C.fail("Write what the button says, for example: Try it free")
    now = C.now()
    vals.update(published=online, updated=now, poster=v["thumb"] or "")
    if r is None:
        if len(app_tables.demo_pages.search(owner=me)) >= MAX_PAGES:
            return C.fail("You have %d demo pages, the most one account can have." % MAX_PAGES)
        slug = "".join(secrets.choice(LETTERS) for _ in range(9))
        r = app_tables.demo_pages.add_row(owner=me, video=v, slug=slug, blocked=False, reports=0, created=now, **vals)
    else:
        r.update(**vals)
    return C.ok(page=_mine(r))


def _by_slug(slug):
    slug = slug if isinstance(slug, str) else ""
    if not re.match(r"^[a-z0-9]{6,20}$", slug):
        return None
    for r in app_tables.demo_pages.search(slug=slug):
        return r
    return None


@anvil.server.callable
def demo_page_get(slug):
    """The public page. A draft, a page that was taken down and an address that never existed all get the same answer;
    only the owner sees the draft."""
    r, me = _by_slug(slug), C.me()
    if r is not None:
        owner = r["owner"]
        live = bool(r["published"]) and not r["blocked"] and owner is not None and owner["enabled"] is not False
        if live or (me is not None and owner == me):
            return C.ok(page=_public(r), draft=not live, mine=me is not None and owner == me)
    return C.fail("This page isn't here. It may have been taken down.")


@anvil.server.callable
def demo_page_report(slug, why=""):
    """Anybody can report a public page: an admin sees the number and the last reasons. Same answer either way."""
    if C.rate_limited("demo_report", 5, 3600):
        return C.fail("You sent several reports already. Thank you, we'll look at them.")
    r = _by_slug(slug)
    if r is not None and r["published"] and not C.rate_limited("demo_report_" + r["slug"], 1, 86400):
        _count(r, C.text(why, 200))
    return C.ok()


@tables.in_transaction
def _count(r, why):
    said = [x for x in (r["report_notes"] or []) if isinstance(x, str)]
    r.update(reports=int(r["reports"] or 0) + 1, report_notes=([why] + said)[:10] if why else said)


@anvil.server.callable(require_user=True)
def admin_demo_pages():
    C.require_admin()
    rows = [r for r in app_tables.demo_pages.search(tables.order_by("updated", ascending=False)) if r["published"] or r["blocked"] or r["reports"]]
    rows.sort(key=lambda r: -int(r["reports"] or 0))
    return {"pages": [{"slug": r["slug"], "title": r["title"] or "", "domain": check_link(r["button_url"])[1], "reports": int(r["reports"] or 0),
                       "notes": [x for x in (r["report_notes"] or [])], "blocked": bool(r["blocked"]), "published": bool(r["published"])}
                      for r in rows[:200]]}


@anvil.server.callable(require_user=True)
def admin_demo_page_block(slug, flag):
    """Take a page down for good (the owner can't put it back), or allow it again."""
    C.require_admin()
    r = _by_slug(slug)
    if r is None:
        return C.fail("That page no longer exists.")
    r["blocked"] = bool(flag)
    return C.ok()
