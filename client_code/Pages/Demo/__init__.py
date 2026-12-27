import anvil.server
from anvil import *

from ._anvil_designer import DemoTemplate
from ... import state, vb


class Demo(DemoTemplate):
    """#demo/<slug>: a maker's public demo page (server_code/DemoPages.py): the video, up to three lines, one button.
    Anybody can open it; a draft only opens for its owner. YouTube is loaded after a click (VB.demoVideo in vb-keep.js).
    The button always shows the website it goes to, and visitors can report the page. Search engines are asked not to list it."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.slug = args[0] if args else ""
        self.page: dict = {}
        r = anvil.server.call("demo_page_get", self.slug)
        found = bool(r and r.get("ok"))
        self.page_part.visible = found
        self.gone_part.visible = not found
        if not found:
            return
        self.page = p = r["page"]
        state.heading(self.title_label, 1)
        self.title_label.text = p["title"]
        self.draft_part.visible = bool(r.get("draft"))
        for label, text in zip((self.line_1, self.line_2, self.line_3), list(p["lines"]) + ["", "", ""]):
            label.text = text
            label.visible = bool(text)
        self.go_part.visible = bool(p["url"])
        if p["url"]:
            self.go_text.text = p["button"]
            self.go_domain.text = "Opens " + p["domain"]
            state.set_attr(self.go_link, "href", p["url"])

    @handle("", "show")
    def form_show(self, **event_args):
        vb.VB.noindex(True)
        if self.page:
            vb.window.document.title = self.page["title"]
            vb.VB.demoVideo(self.dom_nodes["video"], self.page["youtube"], self.page["poster"], self.page["title"], self.page["color"])

    @handle("", "hide")
    def form_hide(self, **event_args):
        self.leave()

    def leave(self):
        vb.VB.noindex(False)
        self.dom_nodes["video"].innerHTML = ""

    @handle("report_button", "click")
    def report_button_click(self, **event_args):
        box = TextArea(placeholder="What is wrong with this page? (optional)", height="90px")
        if not alert(box, title="Report this page", buttons=[("Cancel", False), ("Send the report", True)], role="app-dialog"):
            return
        if state.call("demo_page_report", self.slug, box.text or ""):
            state.toast("Thank you. Somebody will look at this page.", "ok")
            self.report_button.visible = False
