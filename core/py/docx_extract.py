#!/usr/bin/env python3
"""M6.1: DOCX-Volltext fuer gx-webfetch (pdf:-Pfad, typ docx).

Bewusst OHNE zusaetzliches pip-Paket (AGENTS-M6-Festlegung): nur Python-stdlib.
DOCX ist ein ZIP mit word/document.xml; die Absatzenden (</w:p>) sind die
natuerliche Blockgrenze. Tab-Elemente werden zu Leerzeichen, Formatierungs-Tags
fallen weg. Aufruf: python3 -I -B docx_extract.py <datei>
Stdout: GENAU eine JSON-Zeile, ASCII-escapes ({ok:true, text}) oder
        {ok:false, grund}. Wirft nie nach aussen (Exit 0 in beiden Faellen).

Block-Normalisierung wie bei pdf_extract.py: jeder block eine Zeile (ohne
Zeilenumbruch, istZitatQuelle-Hausregel), Blocks durch \n\n getrennt, Woerter
und Interpunktion unveraendert (woertliche Zitate).
"""
import json
import re
import sys
import zipfile


XML_MAX = 64 * 1024 * 1024  # entpackte Groesse von word/document.xml (Audit S11: 138 KB Datei wurden zu 64 MB Text)
AUSGABE_MAX = 16 * 1024 * 1024  # Zeichen der JSON-Zeile (Kappe im Kern: 16 MiB)


def text_aus_docx(datei):
    with zipfile.ZipFile(datei) as z:
        eintrag = z.getinfo("word/document.xml")
        if eintrag.file_size > XML_MAX:
            raise ValueError("Dokument entpackt zu gross")
        with z.open(eintrag) as f:  # die Angabe im Verzeichnis kann luegen: hoechstens XML_MAX lesen
            roh = f.read(XML_MAX + 1)
        if len(roh) > XML_MAX:
            raise ValueError("Dokument entpackt zu gross")
        xml = roh.decode("utf-8", "replace")
        del roh
    # Tabulator-Elemente zu Leerzeichen, dann Absatzenden als Blockmarken setzen.
    xml = xml.replace("<w:tab/>", " ")
    xml = re.sub(r"</w:p>", "\n", xml)
    # Entitaeten wie sie OOXML schreibt (&amp; &lt; &gt; &quot; &apos;).
    xml = (
        xml.replace("&quot;", '"')
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
    )
    blocks = []
    for zeile in xml.split("\n"):
        ohne_tags = re.sub(r"<[^>]+>", "", zeile)
        b = " ".join(ohne_tags.split())
        if len(b) >= 2:
            blocks.append(b)
    return blocks


def _netzsperre():
    """M19.1 K7: seccomp-Netzsperre (py/netzsperre.py) vor dem ersten fremden Inhalt; Fehler -> Ausnahme."""
    import os

    hier = os.path.dirname(os.path.abspath(__file__))
    if hier not in sys.path:
        sys.path.insert(0, hier)
    import einsperren

    einsperren.helfer(1024, sys.argv[1:2])  # Audit S11, S8: Speicher, Netz, Dateien (nur die eigene Eingabe)


def main():
    try:
        _netzsperre()  # M19.1 K7: Kernel-Netzsperre vor dem Lesen fremder Inhalte (wirft -> ok:false)
        if len(sys.argv) < 2:
            raise ValueError("dateipfad fehlt")
        blocks = text_aus_docx(sys.argv[1])
        ergebnis = {"ok": True, "text": "\n\n".join(blocks)}
    except Exception as e:  # noqa: BLE001 - nach aussen zaehlt nur {ok:false, grund}
        ergebnis = {"ok": False, "grund": (type(e).__name__ + ": " + str(e))[:160]}
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001 - aeltere Builds ohne reconfigure: Default-Codec reicht
        pass
    zeile = json.dumps(ergebnis, ensure_ascii=True)
    if len(zeile) > AUSGABE_MAX:
        zeile = json.dumps({"ok": False, "grund": "Dokumenttext zu gross"})
    print(zeile)


main()
