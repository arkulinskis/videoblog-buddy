from anvil import *

from ._anvil_designer import ShotDemoTemplate
from ... import vb


class ShotDemo(ShotDemoTemplate):
    """The six 3D shots on the example recording (VB.shotDemo). Starts on show, stops on hide."""

    def __init__(self, **properties):
        self._stop = None
        super().__init__(**properties)

    @handle("", "show")
    def form_show(self, **event_args):
        self._halt()
        self._stop = vb.VB.shotDemo(self.dom_nodes["box"])

    @handle("", "hide")
    def form_hide(self, **event_args):
        self._halt()

    def _halt(self):
        if self._stop is not None:
            stop, self._stop = self._stop, None
            stop()
