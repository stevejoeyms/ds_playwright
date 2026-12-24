"""Compose the pinned Windows team release without executing inputs (Python 3.11+)."""
import base64
import hashlib
import json
import re
import tarfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

SAFE_NAME_RE = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]+')

def digest(path, algo='sha256'):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, algo).digest()

def collect_skill_assets(here: Path):
    skill = here / 'SKILL.md'
    if b'\x00' in skill.read_bytes():
        raise ValueError('Bad text encoding: SKILL.md')
    skill_hash = digest(skill).hex()
    pack_items = [(skill, 'team-browser-workflow.md', skill_hash)]
    refs_meta = []
    refs_dir = here / 'references'
    if refs_dir.is_dir():
        for ref in sorted(refs_dir.glob('*.md')):
            if not SAFE_NAME_RE.fullmatch(ref.name):
                raise ValueError(f'Invalid reference filename: {ref.name}')
            if b'\x00' in ref.read_bytes():
                raise ValueError(f'Bad text encoding: {ref.name}')
            ref_hash = digest(ref).hex()
            arc_file = f'team-browser-workflow-ref-{ref.name}'
            if not SAFE_NAME_RE.fullmatch(arc_file):
                raise ValueError(f'Invalid archive filename: {arc_file}')
            pack_items.append((ref, arc_file, ref_hash))
            refs_meta.append({'file': arc_file, 'target': ref.name, 'sha256': ref_hash})
    meta = {'id': 'skill', 'version': '1.2.0', 'file': 'team-browser-workflow.md', 'sha256': skill_hash}
    if refs_meta:
        meta['references'] = refs_meta
    return pack_items, meta

def main():
    lock = json.loads((HERE / 'release.lock.json').read_text(encoding='utf-8'))
    assert [c['id'] for c in lock['components']] == ['desktop', 'browser', 'plugin']
    rows = []
    for row in lock['components']:
        src = ROOT / row['path']
        if digest(src).hex() != row['sha256']:
            raise ValueError(f'Hash mismatch: {src}')
        if row['id'] == 'desktop':
            if base64.b64encode(digest(src, 'sha512')).decode() != row['vendor_sha512']:
                raise ValueError('Vendor SHA-512 mismatch')
        elif row['id'] == 'plugin':
            with tarfile.open(src) as t:
                files = {x.name for x in t if x.isfile()}
                if files != {'package/package.json', 'package/cordis.patch.yml', 'package/client.js', 'package/lib/index.js', 'package/lib/controls.js', 'package/lib/policy.js', 'package/lib/site.js', 'package/lib/notices.js', 'package/README.md', 'package/locale/en.json', 'package/locale/zh.json'}:
                    raise ValueError('Unexpected plugin contents')
                pkg = json.load(t.extractfile('package/package.json'))
                if (pkg['name'], pkg['version'], pkg['dsh']['bundle']['patch']) != (row['package'], row['version'], './cordis.patch.yml') or pkg.get('dependencies') or pkg.get('optionalDependencies') or pkg.get('scripts'):
                    raise ValueError('Unexpected npm manifest')
        else:
            with zipfile.ZipFile(src) as z:
                required = {'node/node.exe', 'start.mjs', 'vendor/node_modules/@playwright/mcp/cli.js'}
                if not required.issubset(z.namelist()) or z.testzip():
                    raise ValueError('Browser archive invalid')
        if not SAFE_NAME_RE.fullmatch(src.name):
            raise ValueError('Invalid filename')
        metadata = {k: v for k, v in row.items() if k != 'path'}
        rows.append((src, dict(metadata, file=src.name)))
    skill_items, skill_meta = collect_skill_assets(HERE)
    release = dict(lock, components=[meta for _, meta in rows] + [skill_meta])
    pack_entries = [(file, meta['file'], meta['sha256']) for file, meta in rows] + skill_items
    outdir = HERE / 'dist'
    outdir.mkdir(exist_ok=True)
    dest = outdir / f"dsh-team-win-x64-v{lock['version']}.zip"
    check = dest.with_suffix('.zip.sha256')
    if dest.exists() or check.exists():
        raise FileExistsError('Do not overwrite a released candidate')
    with dest.open('xb') as output, zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_STORED) as z:
        for name in ('Install-Team.cmd', 'Install-Team.ps1', 'README.md'):
            data = (HERE / name).read_bytes()
            if b'\x00' in data:
                raise ValueError(f'Bad text encoding: {name}')
            z.writestr(zipfile.ZipInfo(name), data)
        z.writestr(zipfile.ZipInfo('release.json'), json.dumps(release, indent=2) + '\n')
        for file, arc_name, expected_sha in pack_entries:
            h = hashlib.sha256()
            with file.open('rb') as source, z.open(zipfile.ZipInfo('components/' + arc_name), 'w') as target:
                for chunk in iter(lambda: source.read(1024 * 1024), b''):
                    h.update(chunk)
                    target.write(chunk)
            if h.hexdigest() != expected_sha:
                raise ValueError(f'Input changed while packaging: {file}')
    with zipfile.ZipFile(dest) as z:
        if z.testzip():
            raise ValueError('ZIP CRC failure')
    with check.open('x', encoding='ascii') as stream:
        print(f'{digest(dest).hex()}  {dest.name}', file=stream)
    print(dest)
    print(check.read_text(encoding='ascii').strip())

if __name__ == '__main__':
    main()
