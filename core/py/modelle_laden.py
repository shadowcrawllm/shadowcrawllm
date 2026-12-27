#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gx-webfetch M19.1: Modelle des Frage-Modus einmalig einrichten (nie zur Laufzeit des Plugins).

python modelle_laden.py --ordner <modellOrdner> [--liste <json>] [--modell e5|vorstufe|alle]
                        [--basis https://huggingface.co] [--status-datei <tailscale-status.json>]

Ablauf je Datei aus der Liste (Standard: modelle.json neben dem Skript): liegt sie mit richtiger Groesse und sha256
schon da -> nichts tun. Sonst nur bei bestandener Tunnelpruefung (Tailscale-Exit-Knoten gesetzt und online, lesend
ueber `tailscale status --json` wie egress.js; fail-closed) von <basis>/<repo>/resolve/<revision>/<quelle> laden, in
eine Teildatei neben dem Ziel schreiben, Groesse und sha256 pruefen und erst dann atomar an den Zielort legen.
Abweichung -> Teildatei weg, Ziel unberuehrt, Exit 3. Ohne Tunnel -> Exit 2, kein Abruf. Ausgabe: eine JSON-Zeile.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import urllib.request

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HIER = os.path.dirname(os.path.abspath(__file__))
TAILSCALE = ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/usr/sbin/tailscale"]


def tunnel(status_datei=None):
    """(ok, exit|grund) - wie egressAusStatus in egress.js."""
    try:
        if status_datei:
            with open(status_datei, encoding="utf-8") as f:
                st = json.load(f)
        else:
            binar = next((p for p in TAILSCALE if os.path.isfile(p)), None)
            if not binar:
                return False, "tailscale nicht gefunden"
            st = json.loads(subprocess.run([binar, "status", "--json"], capture_output=True, timeout=10, check=True).stdout)
    except Exception as e:  # noqa: BLE001
        return False, "kein Status (%s)" % type(e).__name__
    if not isinstance(st, dict) or st.get("BackendState") != "Running":
        return False, "tailscale nicht verbunden"
    es = st.get("ExitNodeStatus")
    if not isinstance(es, dict) or es.get("Online") is not True:
        return False, "kein Exit-Knoten aktiv"
    peers = list((st.get("Peer") or {}).values()) if isinstance(st.get("Peer"), dict) else []
    k = next((p for p in peers if isinstance(p, dict) and p.get("ExitNode") is True and ("ID" not in es or p.get("ID") == es.get("ID"))), None)
    if not k or k.get("Online") is False:
        return False, "Exit-Knoten nicht online"
    return True, (str(k.get("DNSName") or "").split(".")[0] or str(k.get("HostName") or "")) or None


def sha256_datei(pfad):
    h = hashlib.sha256()
    with open(pfad, "rb") as f:
        for stueck in iter(lambda: f.read(1 << 20), b""):
            h.update(stueck)
    return h.hexdigest()


def stimmt(pfad, d):
    try:
        return os.path.getsize(pfad) == d["bytes"] and sha256_datei(pfad) == d["sha256"]
    except OSError:
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ordner", required=True)
    ap.add_argument("--liste", default=os.path.join(HIER, "modelle.json"))
    ap.add_argument("--modell", default="alle", choices=["e5", "vorstufe", "nachsort", "alle"])
    ap.add_argument("--basis", default="https://huggingface.co")
    ap.add_argument("--status-datei", default=None)
    ap.add_argument("--nur-tunnel", action="store_true", help="nur die Tunnelpruefung (Exit 0/2), z. B. vor pip")
    a = ap.parse_args()
    if a.nur_tunnel:
        ok, info = tunnel(a.status_datei)
        print(json.dumps({"ok": ok, "tunnel": ok, "detail": info}))
        return 0 if ok else 2
    with open(a.liste, encoding="utf-8") as f:
        modelle = json.load(f)["modelle"]
    zusatz = os.path.join(HIER, "modelle-nachsort.json")  # M22: Cross-Encoder in eigener Liste
    if "nachsort" not in modelle and os.path.abspath(a.liste) == os.path.join(HIER, "modelle.json") and os.path.isfile(zusatz):
        with open(zusatz, encoding="utf-8") as f:
            modelle = dict(modelle, **json.load(f)["modelle"])
    namen = list(modelle) if a.modell == "alle" else [a.modell]
    fehlend = []
    for n in namen:
        m = modelle[n]
        for d in m["dateien"]:
            ziel = os.path.join(a.ordner, m["ordner"], d["pfad"])
            if not stimmt(ziel, d):
                fehlend.append((m, d, ziel))
    if not fehlend:
        print(json.dumps({"ok": True, "geladen": 0}))
        return 0
    ok, info = tunnel(a.status_datei)
    if not ok:
        print(json.dumps({"ok": False, "grund": "tunnel", "detail": info, "fehlend": len(fehlend)}))
        return 2
    geladen = 0
    for m, d, ziel in fehlend:
        os.makedirs(os.path.dirname(ziel), exist_ok=True)
        teil = ziel + ".teil"
        url = "%s/%s/resolve/%s/%s" % (a.basis.rstrip("/"), m["repo"], m["revision"], d["quelle"])
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            oeffner = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # nie ueber Proxy-Variablen
            with oeffner.open(req, timeout=60) as r, open(teil, "wb") as f:
                while True:
                    stueck = r.read(1 << 20)
                    if not stueck:
                        break
                    f.write(stueck)
                    if f.tell() > d["bytes"]:
                        break
        except Exception as e:  # noqa: BLE001
            if os.path.exists(teil):
                os.remove(teil)
            print(json.dumps({"ok": False, "grund": "abruf", "datei": d["pfad"], "detail": type(e).__name__}))
            return 4
        if not stimmt(teil, d):
            os.remove(teil)
            print(json.dumps({"ok": False, "grund": "pruefsumme", "datei": d["pfad"]}))
            return 3
        os.replace(teil, ziel)
        geladen += 1
    print(json.dumps({"ok": True, "geladen": geladen, "exit": info}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
