#!/usr/bin/env python3
"""
Build the two extension zips from extension/.

    python scripts/package_extension.py [--src extension] [--out dist]

  dist/applytic-extension.zip        manual install (Developer mode) and the GitHub release asset.
                                     manifest.json is byte-for-byte the one in the repo, `key` included,
                                     so an unpacked copy gets the same extension ID as the store listing.
  dist/applytic-extension-store.zip  what you upload to the Chrome Web Store dashboard. Identical,
                                     except `key` is removed from manifest.json (the store assigns and
                                     owns the ID itself, which is why the key is only needed outside it).

Files sit at the zip root (manifest.json is the first level), as both Chrome and the store expect.
Output is deterministic: fixed timestamps and sorted entries, so the same source gives the same bytes.
"""
import argparse
import base64
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

SKIP_NAMES = {".DS_Store", "Thumbs.db"}
SKIP_DIRS = {"node_modules", "__pycache__", ".git"}
FIXED_TIME = (2026, 1, 1, 0, 0, 0)


def extension_id(key_b64: str) -> str:
    digest = hashlib.sha256(base64.b64decode(key_b64)).hexdigest()[:32]
    return "".join(chr(ord("a") + int(c, 16)) for c in digest)


def collect(src: Path):
    files = []
    for path in sorted(src.rglob("*")):
        rel = path.relative_to(src)
        if path.is_dir() or path.name in SKIP_NAMES or any(part in SKIP_DIRS for part in rel.parts):
            continue
        files.append(path)
    return files


def write_zip(target: Path, src: Path, files, manifest_bytes: bytes):
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for path in files:
            rel = path.relative_to(src).as_posix()
            info = zipfile.ZipInfo(rel, date_time=FIXED_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, manifest_bytes if rel == "manifest.json" else path.read_bytes())


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", default="extension")
    ap.add_argument("--out", default="dist")
    args = ap.parse_args()

    src, out = Path(args.src), Path(args.out)
    manifest_path = src / "manifest.json"
    if not manifest_path.is_file():
        print(f"error: {manifest_path} not found", file=sys.stderr)
        return 1

    original = manifest_path.read_bytes()
    manifest = json.loads(original)
    version = manifest.get("version", "")
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        print(f"error: manifest version {version!r} is not x.y.z", file=sys.stderr)
        return 1
    if not manifest.get("key"):
        print("error: manifest.json has no `key`; the manual zip would get a different extension ID", file=sys.stderr)
        return 1

    store_manifest = {k: v for k, v in manifest.items() if k != "key"}
    store_bytes = (json.dumps(store_manifest, indent=2, ensure_ascii=False) + "\n").encode()

    files = collect(src)
    out.mkdir(parents=True, exist_ok=True)
    manual_zip = out / "applytic-extension.zip"
    store_zip = out / "applytic-extension-store.zip"
    write_zip(manual_zip, src, files, original)
    write_zip(store_zip, src, files, store_bytes)

    # verify what was written, not what we meant to write
    for target, expect_key in ((manual_zip, True), (store_zip, False)):
        with zipfile.ZipFile(target) as z:
            names = z.namelist()
            assert "manifest.json" in names, f"{target.name}: manifest.json is not at the zip root"
            assert not any(n.startswith(("node_modules/", "extension/")) or n.endswith("package.json") for n in names), \
                f"{target.name}: unexpected files"
            m = json.loads(z.read("manifest.json"))
            assert ("key" in m) == expect_key, f"{target.name}: `key` {'missing' if expect_key else 'present'}"
            assert m["version"] == version

    print(f"extension {version}   id {extension_id(manifest['key'])}")
    for target in (manual_zip, store_zip):
        print(f"  {target}  {target.stat().st_size / 1024:.1f} KB  {len(files)} files")
    print("  upload the -store zip to the Chrome Web Store; attach the other one to the GitHub release")
    return 0


if __name__ == "__main__":
    sys.exit(main())
