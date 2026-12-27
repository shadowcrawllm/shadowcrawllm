#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gx-webfetch M0: HTML rein, Markdown-Absaetze raus (Trafilatura im venv).

Protokoll (SPEC.md "Schnittstellen"):
  stdin  : eine JSON-Zeile {"html": "...", "url": "..."}
  stdout : eine JSON-Zeile {"title": ..., "date": ..., "blocks": [{"text": ..., "pos": ...}]}
  Fehler : Exit != 0 + Grund auf stderr (die Node-Seite baut daraus die Fehlerkarte)

blocks = Absaetze mit >= 40 Zeichen; pos = Zeichenoffset des Absatzes im Markdown.
"""
import json
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

MIN_BLOCK = 40

# M12 (Korrekturrunde 1): "gross" richtet sich nach der Knotenzahl des geparsten Baums (Elemente; Kommentare
# entfernt load_html schon; Knoten unter svg/math zaehlen nicht, trafilatura verwirft sie ohnehin - Nachreview
# 06.12.: 9000 SVG-Pfade machten sonst eine kleine Seite "gross"), nicht nach der HTML-Laenge. Grund: ein grosser Kommentar, ein grosses <script>, JSON-LD, SVG
# oder base64 ist ein einziger Knoten - er macht das HTML lang, aber die Extraktion kaum teurer (voller Weg auf
# so aufgeblaehten Korpus-Seiten ~0,05 s), waehrend fast=True dort Text verliert (zwei Korpus-Seiten: 22 -> 4 und
# 12 -> 4 blocks). Teuer sind viele Knoten. Gemessen 06.12.2026, trafilatura 2.3.1: Korpus-
# Fixtures hoechstens 2 760 Knoten (voller Weg <= 90 ms), synthetische grosse Fixture 22 951 und gespeicherte
# spiegel.de-Startseite 10 866 Knoten (Rueckfall-Extraktoren 0,7-0,8 s, auf spiegel.de 401 statt 22 539
# Zeichen). 8 000 liegt mit Abstand dazwischen (Faktor ~2,9 ueber dem Korpus, ~1,4 unter spiegel.de).
# Zaehlen kostet wenige ms auf den grossen Seiten.
GROSS_AB_KNOTEN = 8000


def knotenzahl(baum):
    """Elemente des Baums ohne die Nachfahren von svg/math (die verwirft trafilatura ohnehin)."""
    gesamt = sum(1 for _ in baum.iter())
    for k in baum.iter("svg", "math"):
        if any(v.tag in ("svg", "math") for v in k.iterancestors()):
            continue  # verschachtelt: schon im aeusseren abgezogen
        gesamt -= sum(1 for _ in k.iterdescendants())
    return gesamt


def titel_und_datum(baum, gross=None):
    """Titel und Datum aus den Metadaten: nur die Schritte von trafilatura.metadata.extract_metadata (2.3.1), die
    title und date bestimmen - Autor, Lizenz, Kategorien und Schlagworte werden nicht gebraucht. Alle Schritte lesen
    den Baum nur. M12 nahm diesen Weg nur fuer grosse Seiten; M19.2 fuer alle (gemessen 14.12.2026: Titel/Datum
    bytegleich auf 220 Seiten, ganzes Ergebnis auf 38, Extraktion 44 -> 34 ms je Seite). Ausnahme -> voller Weg.
    `gross` bleibt nur fuer die Aufrufer-Schnittstelle stehen."""
    from trafilatura import extract_metadata

    try:
        from htmldate import find_date
        from trafilatura.metadata import examine_meta, extract_meta_json, extract_title, extract_url
        from trafilatura.settings import set_date_params

        meta = examine_meta(baum)
        if meta.author and " " not in meta.author:  # wie extract_metadata, vor dem JSON-LD-Schritt
            meta.author = None
        try:
            meta = extract_meta_json(baum, meta)
        except Exception:  # noqa: BLE001 - wie extract_metadata: Fehler im JSON-LD ignorieren
            pass
        if not meta.title:
            meta.title = extract_title(baum)
        if not meta.url:
            meta.url = extract_url(baum, None)
        datum_cfg = set_date_params(True)
        datum_cfg["url"] = meta.url
        meta.date = find_date(baum, **datum_cfg)
        meta.clean_and_trim()  # wie extract_metadata: Laengenkappe, unescape, line_processing
        return meta.title, meta.date
    except Exception:  # noqa: BLE001 - andere trafilatura-Fassung oder Fehler im Teilweg: voller Weg
        meta = extract_metadata(baum)
        return getattr(meta, "title", None), getattr(meta, "date", None)


def verarbeite(eingabe):
    """Ein Auftrag: -> (0, Ergebnis-Dict) oder (Exitcode, Grund). Gemeinsam fuer Einzel- und Dienstbetrieb."""
    html = eingabe.get("html") if isinstance(eingabe, dict) else None
    if not isinstance(html, str) or not html.strip():
        return 2, "kein HTML uebergeben"
    rs = None
    if eingabe.get("extraktor") == "rs":  # M19.1 Schalter extraktor: rs-trafilatura; fehlt es, gilt Trafilatura
        try:
            import rs_trafilatura as rs
        except Exception:  # noqa: BLE001
            rs = None
    if rs is not None:
        try:
            r = rs.extract(html, url=eingabe.get("url") or None, output_markdown=True)
            markdown = r.content_markdown or r.main_content or ""
            title = r.title or None
            date = (r.date or "")[:10] or None  # wie trafilatura: nur JJJJ-MM-TT
        except (KeyboardInterrupt, SystemExit):
            raise
        except BaseException:  # noqa: BLE001 - M19.1 K8/L7: rs scheitert (auch Rust-Panik) -> Trafilatura
            rs = None
    if rs is not None:
        # rs-trafilatura bricht Fliesstext hart um (Quell-Zeilenumbrueche); Absaetze ausser Code/Listen/Tabellen
        # zu einer Zeile zusammenziehen, damit Saetze ganz bleiben (wie bei Trafilatura).
        def glatt(a):
            if a.lstrip().startswith(("```", "|", "- ", "* ", "1. ")) or "\n    " in a:
                return a
            return " ".join(z.strip() for z in a.split("\n"))
        markdown = "\n\n".join(glatt(a) for a in markdown.split("\n\n"))
        return 0, {"title": title, "date": date, "blocks": bloecke(markdown)}
    try:
        import trafilatura
        from trafilatura.utils import load_html

        # M12: HTML nur einmal parsen. extract kopiert einen uebergebenen Baum selbst (bare_extraction:
        # "if tree is filecontent: tree = copy(tree)"), die Metadaten danach sehen also den unveraenderten Baum.
        baum = load_html(html)
        if baum is None:  # wie bisher: extract -> None, extract_metadata -> leeres Document
            return 0, {"title": None, "date": None, "blocks": []}
        gross = knotenzahl(baum) >= GROSS_AB_KNOTEN
        markdown = trafilatura.extract(
            baum,
            output_format="markdown",
            # M7-Fund (30.11.2026): with_metadata=True setzte YAML-Frontmatter ohne Leerzeile vor
            # den Text - der erste Absatz klebte daran und fehlte in jeder Karte. Titel und Datum
            # kommen ohnehin aus den Metadaten unten.
            with_metadata=False,
            include_links=False,
            # M12: grosse Seiten ohne Rueckfall-Extraktoren (readability/justext), s. GROSS_AB_KNOTEN.
            fast=gross,
        ) or ""
        title, date = titel_und_datum(baum, gross)
    except Exception as e:  # noqa: BLE001
        return 3, "Trafilatura-Fehler: %s" % e

    return 0, {"title": title, "date": date, "blocks": bloecke(markdown)}


def bloecke(markdown):
    """Absaetze >= MIN_BLOCK Zeichen mit Markdown-Offset (pos aufsteigend)."""
    blocks = []
    suche = 0
    for absatz in markdown.split("\n\n"):
        t = absatz.strip()
        if len(t) < MIN_BLOCK:
            continue
        idx = markdown.find(t, suche)
        if idx < 0:
            idx = suche
        blocks.append({"text": t, "pos": idx})
        suche = idx + len(t)
    return blocks


def ausgabe(ergebnis):
    return json.dumps(ergebnis, ensure_ascii=False, default=str)


def vorwaermen(auftrag_wartet=lambda: False):
    """M17.4 Korrektur 2 (Schalter extraktorVorwaermen, py/extract_dienst.py --vorwaermen): Vorarbeit eines zu
    Crawlbeginn vorgestarteten Dienst-Prozesses in seiner Leerlaufzeit. Ohne sie erledigt der erste Auftrag das
    nebenbei (gemessen 13.12.2026, trafilatura 2.3.1, je Prozess): Import von trafilatura samt Metadaten- und
    Datumsweg ~0,1 s, alle justext-Stopplisten (external.jt_stoplist_init, sonst beim ersten justext-Rueckfall)
    ~0,07 s, deren klein geschriebene Menge (justext define_stoplist, lru_cache) ~0,09 s, Monatsnamen aller
    dateparser-Sprachen (htmldate month_words, lru_cache) ~0,12 s. Gebaut wird genau das, was trafilatura beim
    ersten Bedarf selbst baut (dieselbe modulweite Stoppliste, Caches reiner Funktionen): Ergebnisse unveraendert.
    Vor jedem Schritt: wartet schon ein Auftrag (auftrag_wartet), endet das Vorwaermen - der Rest kommt wie bisher
    bei Bedarf (sonst bremst es Crawls, deren Seiten sofort da sind: crawl-100 offline 363 -> 458 ms). Fehler sind
    egal - dann holt der erste Auftrag das wie bisher nach."""

    def importe():
        import trafilatura  # noqa: F401
        from trafilatura.metadata import examine_meta, extract_meta_json, extract_title, extract_url  # noqa: F401
        from trafilatura.settings import set_date_params  # noqa: F401
        from trafilatura.utils import load_html  # noqa: F401
        from htmldate import find_date  # noqa: F401

    def stoppliste():
        from trafilatura import external

        if external.JT_STOPLIST is None:
            external.jt_stoplist_init()

    def stoppmenge():
        from trafilatura import external
        from justext.core import define_stoplist

        if external.JT_STOPLIST is not None:
            define_stoplist(external.JT_STOPLIST)  # dasselbe Tupel wie external.try_justext

    def monate():
        from htmldate.extractors import month_words

        month_words()

    for schritt in (importe, stoppliste, stoppmenge, monate):
        if auftrag_wartet():
            return
        try:
            schritt()
        except Exception:  # noqa: BLE001
            if schritt is importe:
                return


def _auftrag_wartet():
    """Liegt auf stdin schon ein Auftrag (oder EOF)? Ohne Lesen, ohne Warten."""
    try:
        import select

        return bool(select.select([sys.stdin], [], [], 0)[0])
    except Exception:  # noqa: BLE001
        return False


def dienst(warm=False) -> int:
    """M8 extraktorDienst (py/extract_dienst.py): je Zeile ein JSON-Auftrag {id,html,url}; je Zeile
    eine Antwort {"id","ok":true,"ergebnis":{...}} oder {"id","ok":false,"code":n,"grund":"..."}. Ende bei EOF.
    warm (M17.4 Korrektur 2): bis zum ersten Auftrag vorwaermen()."""
    if not netzsperre_setzen():
        return 5
    if warm:
        vorwaermen(_auftrag_wartet)
    for zeile in sys.stdin:
        try:
            eingabe = json.loads(zeile)
        except Exception as e:  # noqa: BLE001
            antwort = {"ok": False, "code": 2, "grund": "stdin ist kein JSON: %s" % e}
        else:
            code, wert = verarbeite(eingabe)
            antwort = {"ok": True, "ergebnis": wert} if code == 0 else {"ok": False, "code": code, "grund": wert}
            if isinstance(eingabe, dict) and "id" in eingabe:
                antwort["id"] = eingabe["id"]  # Zuordnung auf der Node-Seite
        sys.stdout.write(ausgabe(antwort) + "\n")
        sys.stdout.flush()
    return 0


def netzsperre_setzen():
    """M19.1: Netzsperre im Kernel vor dem ersten Auftrag (fremdes HTML); False = verweigern (fail-closed)."""
    try:
        import os

        hier = os.path.dirname(os.path.abspath(__file__))
        if hier not in sys.path:
            sys.path.insert(0, hier)  # auch bei python -I (ohne Skriptordner im Pfad)
        import einsperren

        einsperren.helfer(3072)  # Audit S11, S8: Speicher (dauerhafter Dienst: mehr Luft als die Einzelhelfer), Netz, Dateien
        return True
    except Exception as e:  # noqa: BLE001
        print("netzsperre-fehlt: %s" % e, file=sys.stderr)
        return False


def main() -> int:
    if not netzsperre_setzen():
        return 5
    roh = sys.stdin.read()
    try:
        eingabe = json.loads(roh)
    except Exception as e:  # noqa: BLE001
        print("stdin ist kein JSON: %s" % e, file=sys.stderr)
        return 2
    code, wert = verarbeite(eingabe)
    if code != 0:
        print(wert, file=sys.stderr)
        return code
    sys.stdout.write(ausgabe(wert) + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
