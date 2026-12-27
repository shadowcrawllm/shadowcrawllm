#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gx-webfetch M8 extraktorDienst: dauerhafter Extraktor-Prozess (SPEC M8).

Je Zeile auf stdin ein JSON-Auftrag {"html", "url"}, je Zeile auf stdout eine Antwort
{"ok": true, "ergebnis": {...}} oder {"ok": false, "code": n, "grund": "..."}; Ende bei EOF.
Die Extraktion selbst ist dieselbe wie in extract.py (gemeinsame Funktion verarbeite).
--vorwaermen (M17.4 Korrektur 2, nur fuer zu Crawlbeginn vorgestartete Prozesse): bis zum ersten Auftrag
trafilatura importieren und die Tabellen bauen, die sonst die erste Seite baut (extract.vorwaermen).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I hat den Skriptordner nicht im Pfad
from extract import dienst  # noqa: E402

if __name__ == "__main__":
    sys.exit(dienst(warm="--vorwaermen" in sys.argv[1:]))
