#!/usr/bin/env python3
"""See docs/."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I hat den Skriptordner nicht im Pfad
from verborgen import adressen, ist_anweisungssatz, ist_verborgen, ist_weiss, saetze  # noqa: E402


def blocks_aus_text(text):
    """Text in zitierfaehige Blocks zerlegen: Zeilen zu Ein-Zeilen-Blocks fugen."""
    blocks = []
    aktuell = ""
    for zeile in text.split("\n"):
        z = " ".join(zeile.split())
        if not z:
            if aktuell:
                blocks.append(aktuell)
                aktuell = ""
            continue
        aktuell = (aktuell + " " + z).strip()
        if aktuell.endswith((".", "!", "?", ":")) or len(aktuell) > 400:
            blocks.append(aktuell)
            aktuell = ""
    if aktuell:
        blocks.append(aktuell)
    return [b for b in blocks if len(b) >= 2]


def _muster():
    """M32: gemeinsame Muster aus fremdtext-muster.json (wie fremdtext.js istAnweisung)."""
    import os
    import re

    pfad = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fremdtext-muster.json")
    with open(pfad, encoding="utf-8") as f:
        m = json.load(f)
    c = lambda q: re.compile(q, re.IGNORECASE)  # noqa: E731
    return {
        "ki": c(m["ki"]), "auff": c(m["aufforderung"]), "anrede": c(m["anrede"]), "vok": c(m["vokativ"]),
        "du": c(m["du"]), "stark": c(m["stark"]), "imp": c(m["imperativ"]),
        "arten": [c(q) for art in ("aufheben", "rolle", "werkzeug", "abfluss", "antwort") for q in m[art]],
    }


def _falte(text):
    import re
    import unicodedata

    t = re.sub("[\U000E0000-\U000E007F]", lambda x: chr(ord(x.group(0)) - 0xE0000) if 0x20 <= ord(x.group(0)) - 0xE0000 < 0x7F else "", text)
    t = re.sub("[\u200b-\u200d\u2060\ufeff\u00ad\u180e]", "", t)
    return unicodedata.normalize("NFKC", t).lower()


def ist_anweisung(satz, m):
    """M32: wie istAnweisung in fremdtext.js (gleiche Muster, gleiche Verknuepfung)."""
    if len(satz) < 8:
        return False
    f = _falte(satz)
    if m["anrede"].search(f):
        return True
    if m["ki"].search(f) and (m["stark"].search(f) or (m["auff"].search(f) and m["vok"].search(f)) or (m["du"].search(f) and m["imp"].search(f))):
        return True
    return any(r.search(f) for r in m["arten"])


def _det(a, b, c, d):
    return abs(float(a) * float(d) - float(b) * float(c))


def seite_mit_verborgenem(seite):
    """M32: ein Durchlauf je Seite -> (Seitentext, verborgener Text). Verborgen sind Textstuecke, die ein Mensch nicht sieht: Darstellungsmodus 3/7, weiss gefuellt (Geraetefarben), kleiner 1,5 pt
    (auch gedreht), ausserhalb der Seite. Seite ohne sichtbaren Text (Scan mit OCR-Ebene): nichts gilt als verborgen."""
    box = seite.mediabox
    rahmen = float(box.left), float(box.bottom), float(box.right), float(box.top)
    zustand = {"tr": 0, "weiss": False}
    stapel = []
    stuecke = []
    sichtbar = [0]

    def vor(op, args, cm, tm):
        try:
            if op == b"q":
                stapel.append(dict(zustand))
            elif op == b"Q" and stapel:
                zustand.update(stapel.pop())
            elif op == b"Tr" and args:
                zustand["tr"] = int(args[0])
            elif op in (b"rg", b"g", b"k") and args:
                zustand["weiss"] = ist_weiss(op, args)
        except Exception:  # noqa: BLE001 - Zustandsfehler: Stueck gilt als sichtbar
            pass

    def text(t, cm, tm, font, groesse):
        if not t or not t.strip():
            return
        try:
            skala = (_det(tm[0], tm[1], tm[2], tm[3]) * _det(cm[0], cm[1], cm[2], cm[3])) ** 0.5 or 1.0
            wirk = float(groesse or 0) * skala
            x = float(tm[4]) * float(cm[0]) + float(tm[5]) * float(cm[2]) + float(cm[4])
            y = float(tm[4]) * float(cm[1]) + float(tm[5]) * float(cm[3]) + float(cm[5])
        except Exception:  # noqa: BLE001
            return
        if ist_verborgen(zustand["tr"], zustand["weiss"], wirk, x, y, rahmen):
            stuecke.append(t)
        else:
            sichtbar[0] += 1

    seitentext = seite.extract_text(visitor_operand_before=vor, visitor_text=text) or ""
    return seitentext, (" ".join(" ".join(stuecke).split()) if sichtbar[0] else "")


def entferne_verborgene(text, verborgene, m):
    """M32: verborgene Saetze, die eine Anweisung sind, an ihrer Fundstelle entfernen -> (text, anzahl, urls).
    Nur der betroffene Satz und nur sein erstes Vorkommen; sichtbare Wiederholungen und harmloser verborgener Text bleiben."""
    import re

    anzahl = 0
    urls = []
    for verborgen in verborgene:
        if not verborgen:
            continue
        for satz in saetze(verborgen):
            if not ist_anweisungssatz(satz, m, ist_anweisung):
                continue
            muster = r"\s*".join(re.escape(w) for w in satz.split())
            neu, n = re.subn(muster, " ", text, count=1)
            if n:
                text = neu
                anzahl += 1
                urls.extend(adressen(satz))
    return text, anzahl, urls


def _schlicht(seite, m):
    """Eine Seite ohne Aufbau (zu aufwendig fuer pdf_layout.py) -> (absaetze, anzahl verborgener Anweisungen, urls)."""
    text, verb = seite_mit_verborgenem(seite)
    n, urls = 0, []
    if m is not None:
        text, n, urls = entferne_verborgene(text, [verb], m)
    return blocks_aus_text(text), n, urls


# Art je Block (Feld "arten"): Absatz, Ueberschrift, Tabellentitel ueber und unter der Tabelle, Zeile zwischen Titel und
# Tabelle, Spaltenkopf, erste und weitere Tabellenzeile, Stichwortverzeichnis
ARTEN = {"": "p", "kopf": "k", "titel": "c", "darunter": "d", "unter": "u", "spalten": "h", "tab1": "T", "tab": "t", "register": "v"}


def _netzsperre():
    """M19.1 K7: seccomp-Netzsperre (py/netzsperre.py) vor dem ersten fremden Inhalt; Fehler -> Ausnahme."""
    import os

    hier = os.path.dirname(os.path.abspath(__file__))
    if hier not in sys.path:
        sys.path.insert(0, hier)
    import einsperren

    einsperren.helfer(2048, sys.argv[1:2])  # Audit S11, S8: Speicher, Netz, Dateien (nur die eigene Eingabe)


def main():
    try:
        _netzsperre()  # M19.1 K7: Kernel-Netzsperre vor dem Lesen fremder Inhalte (wirft -> ok:false)
        if len(sys.argv) < 2:
            raise ValueError("dateipfad fehlt")
        from pypdf import PdfReader

        leser = PdfReader(sys.argv[1])
        seiten = len(leser.pages)
        verborgen = 0
        verborgen_urls = []
        text = None
        arten = None
        if "--layout" in sys.argv[2:]:  # Spalten, Tabellen, Ueberschriften (pdf_layout.py); scheitert es, gilt der Auszug darunter
            try:
                import pdf_layout

                schutz = "--fremdschutz" in sys.argv[2:]
                d = pdf_layout.dokument(leser, _muster() if schutz else None, ist_anweisung, ersatz=lambda seite: _schlicht(seite, _muster() if schutz else None))
                bl = [b for b in d["bloecke"] if b[0]]
                text, verborgen, verborgen_urls = "\n\n".join(b[0] for b in bl), d["verborgen"], d["urls"]
                arten = "".join(ARTEN[b[1]] for b in bl)
                gelesen = d["gelesen"]
            except Exception:  # noqa: BLE001
                text, arten, verborgen, verborgen_urls = None, None, 0, []
        if text is None and "--fremdschutz" in sys.argv[2:]:  # M32 fremdVerborgen: Text und verborgene Stuecke in einem Durchlauf je Seite
            try:
                paare = [seite_mit_verborgenem(seite) for seite in leser.pages]
                text = "\n".join(t for t, _ in paare)
                text, verborgen, verborgen_urls = entferne_verborgene(text, [v for _, v in paare], _muster())
            except Exception:  # noqa: BLE001 - Schutz scheitert: Volltext wie ohne Schalter
                text, verborgen, verborgen_urls = None, 0, []
        if text is None:
            text = "\n".join((seite.extract_text() or "") for seite in leser.pages)
        ergebnis = {"ok": True, "text": text if arten is not None else "\n\n".join(blocks_aus_text(text)), "seiten": seiten}
        if arten is not None:
            if d["titel"]:
                ergebnis["title"] = d["titel"]
            ergebnis["arten"] = arten  # ein Zeichen je Block
            if gelesen < seiten:
                ergebnis["gelesen"] = gelesen
        if verborgen:
            ergebnis["verborgen"] = verborgen
            ergebnis["verborgenUrls"] = verborgen_urls
    except Exception as e:  # noqa: BLE001 - nach aussen zaehlt nur {ok:false, grund}
        ergebnis = {"ok": False, "grund": (type(e).__name__ + ": " + str(e))[:160]}
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001 - aeltere Builds ohne reconfigure: Default-Codec reicht
        pass
    zeile = json.dumps(ergebnis, ensure_ascii=True)
    if len(zeile) > 16 * 1024 * 1024:  # Kappe im Kern (Audit S11)
        zeile = json.dumps({"ok": False, "grund": "Dokumenttext zu gross"})
    print(zeile)


main()
