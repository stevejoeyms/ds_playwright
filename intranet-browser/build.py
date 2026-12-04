"""Repack pre-fetched, checksum-pinned Windows artifacts. No npm or execution."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import shutil
import stat
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
LOCK = json.loads((ROOT / 'sources.json').read_text(encoding='utf-8'))
NAME = 'intranet-browser-win-x64-v1.0.0.zip'


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def transfer(source, target, prefix, pick, entries):
    for info in sorted(source.infolist(), key=lambda i: i.filename):
        if not info.filename.startswith(prefix):
            continue
        member = info.filename[len(prefix):]
        arc = pick(member)
        if not arc or info.is_dir():
            continue
        p = PurePosixPath(member)
        if (str(p) != member or p.is_absolute() or '..' in p.parts or '\\' in member or ':' in member
                or stat.S_ISLNK(info.external_attr >> 16) or arc.casefold() in entries):
            raise ValueError(f'Unsafe member: {info.filename}')
        entries.add(arc.casefold())
        with source.open(info) as f, target.open(zip_entry(arc), 'w') as out:
            shutil.copyfileobj(f, out)


def zip_entry(name):
    z = ZipInfo(name)
    z.compress_type = ZIP_DEFLATED
    return z


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--playwright', type=Path, default=ROOT / '.inputs/upstream.zip')
    ap.add_argument('--node', type=Path, default=ROOT / '.inputs/node.zip')
    args = ap.parse_args()
    for key in ('node', 'playwright'):
        if digest(getattr(args, key)) != LOCK[key]['sha256']:
            ap.error(f'{key} ZIP digest mismatch')
    out = ROOT / 'dist'
    out.mkdir(exist_ok=True)
    artifact = out / NAME
    check = out / (NAME + '.sha256')
    if check.exists():
        ap.error('existing checksum: keep previous candidate or remove explicitly')
    contents = set()
    with ZipFile(artifact, 'x') as z:
        try:
            node_files = {'node.exe', 'LICENSE', 'README.md'}
            with ZipFile(args.node) as source:
                transfer(source, z, f'node-v{LOCK["node"]["version"]}-win-x64/',
                         lambda s: f'node/{s}' if s in node_files else None, contents)
            with ZipFile(args.playwright) as source:
                transfer(source, z, 'playwright-mcp-offline-win-x64/',
                         lambda s: 'vendor/' + s if s == 'package-lock.json' or s.startswith((
                             'node_modules/@playwright/mcp/', 'node_modules/playwright/',
                             'node_modules/playwright-core/')) else None, contents)
            required = {'node/node.exe', 'node/license', 'vendor/package-lock.json',
                        'vendor/node_modules/@playwright/mcp/cli.js'}
            for n in ('@playwright/mcp', 'playwright', 'playwright-core'):
                required.add(f'vendor/node_modules/{n}/license')
            if required - contents:
                raise ValueError(f'Missing expected members: {sorted(required - contents)}')
            for name in ('README.md', 'start.mjs', 'sources.json', 'dsh-mcp.example.json', 'smoke.mjs'):
                z.writestr(zip_entry(name), (ROOT / name).read_bytes())
        except BaseException:
            z.close()
            artifact.unlink()
            raise
    with ZipFile(artifact) as z:
        if z.testzip():
            raise ValueError('output failed ZIP CRC validation')
    check.write_text(f'{digest(artifact)}  {NAME}\n', encoding='ascii')
    print(artifact)
    print(check.read_text().strip())


if __name__ == '__main__':
    main()
