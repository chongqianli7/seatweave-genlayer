"""Contract unit tests using an isolated host stub."""
import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path

owner = "0x" + "1" * 40
reviewer = "0x" + "2" * 40

class Rejection(Exception):
    pass

gl = types.SimpleNamespace(
    Contract=object,
    message_raw={"datetime": "2026-12-02T00:00:00+00:00"},
    vm=types.SimpleNamespace(UserError=Rejection),
    message=types.SimpleNamespace(sender_address=owner),
    public=types.SimpleNamespace(write=lambda f:f, view=lambda f:f),
    eq_principle=types.SimpleNamespace(strict_eq=lambda f:f()),
    nondet=types.SimpleNamespace(web=types.SimpleNamespace()),
)
sdk = types.ModuleType("genlayer")
sdk.gl, sdk.u256, sdk.TreeMap, sdk.Address = gl, int, dict, str
sdk.u32 = int
prior = sys.modules.get("genlayer")
sys.modules["genlayer"] = sdk
spec = importlib.util.spec_from_file_location("main", Path(__file__).resolve().parents[1] / "contracts/main.py")
module = importlib.util.module_from_spec(spec)
try:
    spec.loader.exec_module(module)
finally:
    if prior is None:
        del sys.modules["genlayer"]
    else:
        sys.modules["genlayer"] = prior


class CouncilTest(unittest.TestCase):
    def setUp(self):
        self.council = module.Seatweave()
        self.council.plans = {}
        gl.message.sender_address = owner
        self.council.draft("KEN", "UGA", 2022, 5, reviewer)
        gl.message.sender_address = reviewer
        gl.eq_principle.strict_eq = lambda fn: fn()

    def test_tie_and_replay(self):
        gl.eq_principle.strict_eq = lambda fn: "[10,10]"
        self.council.ratify(1)
        self.assertEqual(json.loads(self.council.record(1))["allocation"], [2, 3])
        with self.assertRaisesRegex(Rejection, "PLAN_FINAL"):
            self.council.ratify(1)

    def test_missing_and_outage(self):
        for status in (503, 200):
            gl.nondet.web.get = lambda url: types.SimpleNamespace(status=status, body=b"header\nKenya,KEN,2022,100")
            with self.assertRaises(Rejection):
                self.council.ratify(1)
            self.assertEqual(json.loads(self.council.record(1))["status"], "DRAFT")

    def test_disagreement(self):
        def disagree(fn):
            raise Rejection("NO_CONSENSUS")
        gl.eq_principle.strict_eq = disagree
        with self.assertRaises(Rejection):
            self.council.ratify(1)
        self.assertEqual(json.loads(self.council.record(1))["status"], "DRAFT")
