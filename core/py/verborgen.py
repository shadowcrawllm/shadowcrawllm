# -*- coding: utf-8 -*-
"""M32: was in einem PDF als verborgener Text gilt und wie er in Saetze zerfaellt - eine Regel fuer beide Auszuege
(pdf_extract.py und pdf_layout.py)."""
import re

RAND = 5  # Punkte ausserhalb der Seite, ab denen Text als verborgen gilt


def ist_weiss(op, args):
    """Fuellfarbe weiss? Nur Geraetefarben (rg, g, k); Sonderfarben (sc/scn) sind kein Weiss."""
    w = [float(a) for a in args]
    return (len(w) == 4 and max(w) <= 0.05) if op == b"k" else (bool(w) and min(w) >= 0.95)


def ist_verborgen(modus, weiss, groesse, x, y, rahmen):
    """Darstellungsmodus 3/7, weiss, sichtbare Schrifthoehe unter 1,5 pt oder ausserhalb der Seite. rahmen: (x0, y0, x1, y1)."""
    x0, y0, x1, y1 = rahmen
    return modus in (3, 7) or weiss or groesse < 1.5 or x < x0 - RAND or x > x1 + RAND or y < y0 - RAND or y > y1 + RAND


def saetze(text):
    return re.split(r"(?<=[.!?])\s+", text)


def ist_anweisungssatz(satz, muster, ist_anweisung):
    return len(satz) >= 12 and ist_anweisung(satz, muster)


def adressen(satz):
    return re.findall(r"https?://[^\s\"'<>)\]]+", satz)[:5]
