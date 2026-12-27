from anvil import *

from ._anvil_designer import DemoPageRowTemplate
from ... import state


class DemoPageRow(DemoPageRowTemplate):
    """Admin -> Demo pages: one public page with its reports; take it down for good, or allow it again."""

    def __init__(self, **properties):
        super().__init__(**properties)
        self._draw()

    def _draw(self):
        p = self.item
        state.set_attr(self.open_link, "href", "#demo/" + p["slug"])
        self.facts.text = "%s, %s, %s" % (p["domain"] or "no button", state.plural(p["reports"], "report"),
                                          "taken down" if p["blocked"] else "online" if p["published"] else "draft")
        self.notes.text = " / ".join(p["notes"])
        self.notes.visible = bool(p["notes"])
        self.block_button.text = "Allow it again" if p["blocked"] else "Take it down"

    @handle("block_button", "click")
    def block_button_click(self, **event_args):
        flag = not self.item["blocked"]
        if state.call("admin_demo_page_block", self.item["slug"], flag):
            self.item["blocked"] = flag
            self._draw()
            state.toast("Taken down" if flag else "Allowed again", "ok")
