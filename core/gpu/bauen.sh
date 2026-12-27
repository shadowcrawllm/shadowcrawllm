#!/bin/sh
# gx-webfetch M20.2: baut die GPU-Namensmaske (egl-maske.c) in die Ablage - Standard ~/.local/share/shadowcrawllm/gpu,
# sonst GX_WEBFETCH_GPU oder das erste Argument. Braucht gcc und eine System-libEGL.so.1 (glvnd); keine Rechte noetig.
# Legt an: libEGL.so.1 (Maske) und libEGL_gxecht.so.1 (Verweis auf die System-libEGL). Ordner 0700.
set -eu
hier=$(cd "$(dirname "$0")" && pwd)
ziel=${1:-${GX_WEBFETCH_GPU:-$HOME/.local/share/shadowcrawllm/gpu}}
case $(uname -m) in aarch64) arch=AArch64 ;; x86_64) arch=x86-64 ;; *) arch= ;; esac
# Eintrag der eigenen Architektur (Multiarch), Soname-Pfad statt versionierter Datei (uebersteht glvnd-Updates).
echt=$(/sbin/ldconfig -p 2>/dev/null | awk -v a="$arch" '$1 == "libEGL.so.1" && index($0, a) { print $NF; exit }')
[ -n "$echt" ] && [ -f "$echt" ] || { echo "bauen.sh: keine System-libEGL.so.1 ($arch) gefunden" >&2; exit 1; }
case $ziel in /*) ;; *) ziel=$(pwd)/$ziel ;; esac
case $ziel in *[:\;\$]*) echo "bauen.sh: Pfad mit : ; oder \$ geht nicht (LD_LIBRARY_PATH)" >&2; exit 1 ;; esac
mkdir -p "$ziel" && chmod 700 "$ziel"
gcc -shared -fPIC -O2 -Wall -Wno-builtin-declaration-mismatch -Wl,-soname,libEGL.so.1 -Wl,-rpath,'$ORIGIN' \
  -o "$ziel/libEGL.so.1.neu" "$hier/egl-maske.c" -ldl
chmod 755 "$ziel/libEGL.so.1.neu"
mv -f "$ziel/libEGL.so.1.neu" "$ziel/libEGL.so.1"
ln -sfn "$echt" "$ziel/libEGL_gxecht.so.1"
echo "GPU-Maske gebaut: $ziel (echte libEGL: $echt)"
