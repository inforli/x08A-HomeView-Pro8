import json, os, shutil, subprocess, unittest
from pathlib import Path

class LegacyFetch(unittest.TestCase):
    def test_authenticated_polling_and_control_with_legacy_defaults(self):
        node = os.environ.get('HOMEVIEW_TEST_NODE') or shutil.which('node')
        if not node:
            self.skipTest('Node.js is needed for the JavaScript HTTP fixture')
        root = Path(__file__).resolve().parents[1]
        result = subprocess.run([node, str(root/'scripts/tests/legacy-fetch.cjs')], cwd=root,
                                capture_output=True, text=True, encoding='utf-8', timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertTrue(report['ok'])
        self.assertGreaterEqual(report['checks'], 10)
