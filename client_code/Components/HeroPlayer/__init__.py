from anvil import *

from ._anvil_designer import HeroPlayerTemplate
from ... import vb


class HeroPlayer(HeroPlayerTemplate):
    """The example video taken apart in 3D (VB.layersDemo). Starts on show, stops on hide."""

    def __init__(self, **properties):
        self._stop = None
        super().__init__(**properties)

    @handle("", "show")
    def form_show(self, **event_args):
        self._halt()
        self._stop = vb.VB.layersDemo(self.dom_nodes["box"])

    @handle("", "hide")
    def form_hide(self, **event_args):
        self._halt()

    def _halt(self):
        if self._stop is not None:
            stop, self._stop = self._stop, None
            stop()
