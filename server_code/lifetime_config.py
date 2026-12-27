"""What lifetime access means in THIS app (Lifetime.py is the same in every app; this file is the app's own).

    APP_NAME   shown on the offer and on the Stripe receipt
    FREE       what everyone gets (shown on the offer, so people see what they keep)
    PAID       what the one-time price unlocks (shown on the offer); keep each line short
    PRICE      the one-time price in US dollars
    CAPS       fair-use limits for lifetime buyers per month, e.g. {"scans": 20} (check with Lifetime.within_cap)
    FREE_CAPS  the same limits for free users, e.g. {"scans": 3}
Everything that was free before New Dawn (2026-12-25) stays free, for everyone. The paid list is new work only.
Checked where: 3D shots on the server (Studio._video_patch) and in the editor. The other three run entirely in the
browser, on recordings the server never sees, so they are a page check (vb-screens.js: pay, UI.paid).
"""
APP_NAME = "VideoBlog Buddy"
FREE = [
    "Recording, with no limit and no watermark",
    "The whole editor: cuts, zooms, captions, the Look tab, frames, music",
    "1080p export and direct YouTube upload",
    "Find the action on takes up to 2 minutes",
    "One 3D shot in every video",
    "Private data covered, clean-up, chapters and the app demo recipe",
]
PAID = [
    "YouTube and vertical versions exported in one go",
    "As many 3D shots as you like",
    "Find the action on takes of any length",
    "4K export",
]
PRICE = 49
CAPS = {}
FREE_CAPS = {}
