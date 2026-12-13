"""Unit checks for team-edition skill + references packaging and legacy leakage guard."""
import hashlib
import json
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

TEAM_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TEAM_DIR))
import build


class TestTeamSkillPack(unittest.TestCase):
    def test_no_legacy_ds_tmp_leakage(self):
        forbidden = ('dsh-client.example.yml', 'start-mcp.ps1', '启动Harness.cmd', 'tools.cmd python', '0.2.2-rc.1')
        files = [TEAM_DIR / 'SKILL.md'] + sorted((TEAM_DIR / 'references').glob('*.md'))
        self.assertEqual(len(files), 5)
        for path in files:
            text = path.read_text(encoding='utf-8')
            for marker in forbidden:
                self.assertNotIn(marker, text, f'{path.name} leaked legacy marker: {marker}')
            self.assertIn('0.2.2-rc.5', text) if path.name == 'PITFALLS.md' else None

    def test_collect_skill_assets_pins_hashes(self):
        pack_items, meta = build.collect_skill_assets(TEAM_DIR)
        self.assertEqual(meta['id'], 'skill')
        self.assertEqual(meta['file'], 'team-browser-workflow.md')
        targets = [ref['target'] for ref in meta['references']]
        self.assertEqual(targets, ['CLOUD-AND-DATA-QUERY.md', 'PITFALLS.md', 'STATE-AND-ASSERTIONS.md', 'TOOL-RECIPES.md'])
        self.assertEqual(len(pack_items), 5)
        for src, arc_name, sha in pack_items:
            expected = hashlib.sha256(src.read_bytes()).hexdigest()
            self.assertEqual(sha, expected)
            self.assertRegex(arc_name, build.SAFE_NAME_RE)

    def test_rejects_null_byte_and_invalid_reference_name(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'SKILL.md').write_text('# skill\n', encoding='utf-8')
            refs = root / 'references'
            refs.mkdir()
            (refs / 'bad name.md').write_text('# bad\n', encoding='utf-8')
            with self.assertRaises(ValueError):
                build.collect_skill_assets(root)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'SKILL.md').write_text('# skill\n', encoding='utf-8')
            refs = root / 'references'
            refs.mkdir()
            (refs / 'null.md').write_bytes(b'abc\x00def')
            with self.assertRaises(ValueError):
                build.collect_skill_assets(root)

    def test_plugin_tarball_matches_build_contract(self):
        lock = json.loads((TEAM_DIR / 'release.lock.json').read_text(encoding='utf-8'))
        plugin_row = next(row for row in lock['components'] if row['id'] == 'plugin')
        tgz = TEAM_DIR.parent / plugin_row['path']
        self.assertEqual(build.digest(tgz).hex(), plugin_row['sha256'])
        with tarfile.open(tgz) as archive:
            files = {entry.name for entry in archive if entry.isfile()}
            self.assertEqual(files, {
                'package/package.json',
                'package/cordis.patch.yml',
                'package/client.js',
                'package/lib/index.js',
                'package/lib/controls.js',
                'package/lib/policy.js',
                'package/locale/en.json',
                'package/locale/zh.json',
            })
            manifest = json.load(archive.extractfile('package/package.json'))
            self.assertEqual(manifest['version'], plugin_row['version'])
            self.assertEqual(manifest['exports']['./client'], './client.js')
            self.assertEqual(manifest['exports']['./locale/*.json'], './locale/*.json')


if __name__ == '__main__':
    unittest.main()
