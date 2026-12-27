#!/usr/bin/env python3
"""Install the pinned Chromium headless shell (Chrome for Testing, stable channel) into <dir>/<version>/.

    python3 -I get_browser.py <dir>

Version, address and SHA-256 come from browser.json next to this file. The archive is checked before anything is unpacked;
an installed copy of the same version is kept, older ones are removed after a successful installation. No cookies, no
account, one request to the download host.
"""
import hashlib
import json
import os
import platform
import shutil
import sys
import tempfile
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))


def main(target):
    with open(os.path.join(HERE, "browser.json"), encoding="utf-8") as f:
        want = json.load(f)
    build = want["builds"][platform.machine()]
    name = "chrome-headless-shell-" + build["platform"]
    home = os.path.join(target, want["version"])
    program = os.path.join(home, name, "chrome-headless-shell")
    if os.access(program, os.X_OK):
        print("browser " + want["version"] + " already installed")
        return 0
    os.makedirs(target, mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target, prefix=".new-") as tmp:
        archive = os.path.join(tmp, "browser.zip")
        url = "/".join((want["source"], want["version"], build["platform"], name + ".zip"))
        # no proxy variables, like the model download: the VPN check looked at the direct way
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(url, timeout=60) as r, open(archive, "wb") as f:
            shutil.copyfileobj(r, f)
        with open(archive, "rb") as f:
            digest = hashlib.file_digest(f, "sha256").hexdigest()
        if digest != build["sha256"]:
            print("checksum of " + url + " does not match, nothing installed", file=sys.stderr)
            return 3
        with zipfile.ZipFile(archive) as z:
            for i in z.infolist():
                path = z.extract(i, tmp)
                if not i.is_dir():
                    os.chmod(path, 0o755 if (i.external_attr >> 16) & 0o111 else 0o644)
        os.remove(archive)
        shutil.rmtree(home, ignore_errors=True)
        os.mkdir(home, 0o755)
        os.rename(os.path.join(tmp, name), os.path.join(home, name))
    for old in os.listdir(target):
        if old != want["version"] and os.path.isdir(os.path.join(target, old)):
            shutil.rmtree(os.path.join(target, old), ignore_errors=True)
    print("browser " + want["version"] + " installed")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
