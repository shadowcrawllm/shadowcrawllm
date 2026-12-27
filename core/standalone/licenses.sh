#!/bin/sh
# Print name, version and license of every installed third-party component (to compare with NOTICE).
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
brand() { node --input-type=module -e "import * as b from '$HERE/lib/brand.mjs'; process.stdout.write(b.$1)"; }
CMD=$(brand CMD); ENV=$(brand ENV)
eval "H=\${${ENV}_HOME:-}"; H=${H:-${XDG_DATA_HOME:-$HOME/.local/share}/$CMD}
for d in "$H/node" "$H/steuerung"; do
  [ -d "$d/node_modules" ] || continue
  find "$d/node_modules" -maxdepth 3 -name package.json -path '*node_modules/*/package.json' | while read -r f; do
    node -e 'const p=require(process.argv[1]); if (p.name && p.version) console.log("npm  "+p.name+" "+p.version+"  "+(p.license||"?"))' "$f"
  done
done | sort -u
for v in "$H/venv" "$H/venv-frage"; do
  [ -x "$v/bin/python" ] || continue
  "$v/bin/python" -I -c '
import importlib.metadata as m
for d in sorted(m.distributions(), key=lambda d: d.metadata["Name"].lower()):
    md = d.metadata
    lic = md.get("License-Expression") or "; ".join(c.split(" :: ")[-1] for c in (md.get_all("Classifier") or []) if c.startswith("License ::")) or (md.get("License") or "?").splitlines()[0][:60]
    if md["Name"] not in ("pip", "setuptools"): print("pypi", md["Name"], d.version, " ", lic)'
done
