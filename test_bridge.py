import tempfile
import unittest
from pathlib import Path
from bridge import pack, receive, verify, digest, wait_for_reply


class BridgeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.folder = self.root / "pack"
        self.file = self.root / "reply.txt"
        self.spec = Path("demo/checks.json")
        self.inputs = [Path("demo/brief.md")]
        self.head = pack(self.spec, self.inputs, self.folder)
        self.good = self.head + "\nA01: PASS — 有日期\nA02: FAIL — 缺雨備"

    def test_accept_and_repeat(self):
        self.file.write_bytes(self.good.encode())
        state, report = receive(self.folder, self.file)
        self.assertEqual((state, report["failures"]), ("received", ["A02"]))
        self.assertEqual(receive(self.folder, self.file)[0], "duplicate")
        self.file.write_bytes((self.good + "資訊").encode())
        self.assertEqual(receive(self.folder, self.file)[0], "received")
        self.assertEqual(len(list((self.folder / "received").iterdir())), 2)

    def test_bad_returns(self):
        for bad in [self.good.replace("r1", "r2"), self.good[:-14],
                    self.good.replace("A02", "A01"), self.good.replace("A02", "A09"),
                    self.good.replace("PASS", "OK"), self.good + "\nnoise", ""]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                verify(self.folder, bad.encode())

    def test_wait(self):
        raw = self.good.encode()
        (self.root / ("orchard-r1-" + "0"*64 + ".txt")).write_bytes(b"partial")
        (self.root / ("orchard-r1-" + digest(raw) + ".txt")).write_bytes(raw)
        self.assertEqual(wait_for_reply(self.folder, self.root, 2)[0], "received")
        with self.assertRaisesRegex(ValueError, "timeout"):
            wait_for_reply(self.folder, self.root, 1)

    def test_evidence_changed(self):
        (self.folder / "send/brief.md").write_text("other")
        with self.assertRaises(ValueError):
            verify(self.folder, self.good.encode())

    def test_no_overwrite_or_duplicates(self):
        with self.assertRaises(ValueError):
            pack(self.spec, self.inputs, self.folder)
        with self.assertRaises(ValueError):
            pack(self.spec, self.inputs * 2, self.root / "second")

    def test_corrupt_receipt(self):
        self.file.write_bytes(self.good.encode())
        receive(self.folder, self.file)
        next(self.folder.glob("received/*/receipt.json")).write_bytes(b"")
        with self.assertRaises(ValueError):
            receive(self.folder, self.file)
