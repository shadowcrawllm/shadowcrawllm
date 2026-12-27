#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gx-webfetch M7: strukturierte Daten nach JSON-Schema, deterministisch und belegt.

Protokoll:
  stdin  : eine JSON-Zeile {"html": "...", "url": "...", "schema": {...}}
  stdout : eine JSON-Zeile {"daten": {feld: wert|null}, "belege": {feld: {"quelle", "zitat"}}}
  Fehler : Exit != 0 + Grund auf stderr

Quellen in fester Rangfolge: jsonld > microdata > meta > tabelle > dl > text.
Ein Feld passt, wenn der normalisierte Schluessel der Quelle gleich dem normalisierten
Feldnamen, der Feldbeschreibung oder einem eingebauten Synonym ist. Nichts wird geraten:
ohne Treffer bleibt das Feld null. Jedes zitat ist ein woertlicher Ausschnitt des HTML.
"""
import json
import re
import sys
import unicodedata

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RANG = ["jsonld", "microdata", "meta", "tabelle", "dl", "text"]
SYNONYME = {
    "preis": ["price", "kosten", "lowprice"],
    "waehrung": ["pricecurrency", "currency"],
    "marke": ["brand", "hersteller", "manufacturer"],
    "hersteller": ["manufacturer", "brand"],
    "beschreibung": ["description", "ogdescription"],
    "titel": ["title", "ogtitle", "headline", "name"],
    "ueberschrift": ["headline", "title"],
    "telefon": ["telephone", "phone", "tel", "fon"],
    "email": ["mail", "emailadresse"],
    "adresse": ["address", "streetaddress", "anschrift"],
    "strasse": ["streetaddress"],
    "plz": ["postalcode", "postleitzahl"],
    "ort": ["addresslocality", "stadt"],
    "verfuegbarkeit": ["availability"],
    "bewertung": ["ratingvalue"],
    "autor": ["author"],
    "datum": ["datepublished", "date"],
    "bild": ["image", "ogimage"],
    "artikelnummer": ["sku", "mpn"],
}
KLAMMER = re.compile(r"\s*\([^)]*\)")
NICHT_ZIFFER = re.compile(r"[^0-9a-z]+")
ZAHL = re.compile(r"[-+]?\d+(?:[.,]\d+)*")


def norm(s):
    s = str(s or "").lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        s = s.replace(a, b)
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    return NICHT_ZIFFER.sub("", s)


def sauber(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def jsonld_kandidaten(doc, roh):
    out = []
    for skript in doc.xpath('//script[@type="application/ld+json"]'):
        text = skript.text or ""
        try:
            daten = json.loads(text)
        except Exception:  # noqa: BLE001
            continue

        def zitat(k, v):
            m = re.search(r'"%s"\s*:\s*"?%s"?' % (re.escape(k), re.escape(str(v))), text)
            if m and m.group(0) in roh:
                return m.group(0)
            return str(v) if str(v) in roh else None

        def lauf(o, eltern):
            if isinstance(o, list):
                for x in o:
                    lauf(x, eltern)
            elif isinstance(o, dict):
                for k, v in o.items():
                    if k == "@graph" and isinstance(v, list):
                        lauf(v, None)
                        continue
                    if k.startswith("@") and k not in ("@value",):
                        continue
                    if isinstance(v, (dict, list)):
                        lauf(v, k)
                    elif v is not None and not isinstance(v, bool):
                        z = zitat(k, v)
                        if z is None:
                            continue
                        if eltern and k in ("name", "value", "@value"):
                            # verschachteltes name (Marke, Haendler) gehoert zum Elternschluessel,
                            # nicht zum Namen der Hauptentitaet (Review M7 W9)
                            out.append((eltern, v, z))
                        else:
                            out.append((k, v, z))

        lauf(daten, None)
    return out


def microdata_kandidaten(doc, roh):
    out = []
    for el in doc.xpath("//*[@itemprop]"):
        attr = el.get("content") or el.get("datetime")
        wert = attr or sauber(el.text_content())
        if not wert or wert not in roh:
            continue
        # Nur Attributwerte sind maschinenlesbar; sichtbarer Text wird wie "text" gedeutet.
        for k in (el.get("itemprop") or "").split():
            out.append((k, wert, wert, attr is not None))
    return out


def meta_kandidaten(doc, roh):
    out = []
    for el in doc.xpath("//meta[@content]"):
        k = el.get("property") or el.get("name") or el.get("itemprop")
        wert = el.get("content")
        if not k or not wert or wert not in roh:
            continue
        out.append((k, wert, wert))
        if ":" in k:
            out.append((k.split(":", 1)[1], wert, wert))
    return out


def tabelle_kandidaten(doc, roh):
    out = []
    for tr in doc.xpath("//tr"):
        zellen = tr.xpath("./th|./td")
        if len(zellen) != 2:
            continue
        k, wert = sauber(zellen[0].text_content()), sauber(zellen[1].text_content())
        if k and wert and wert in roh:
            out.append((k, wert, wert))
    return out


def dl_kandidaten(doc, roh):
    out = []
    for dt in doc.xpath("//dt"):
        dd = dt.getnext()
        if dd is None or dd.tag != "dd":
            continue
        k, wert = sauber(dt.text_content()), sauber(dd.text_content())
        if k and wert and wert in roh:
            out.append((k, wert, wert))
    return out


LABEL = re.compile(r"^\s*([^:\n]{2,40}?)\s*:\s*(\S.{0,200}?)\s*$")


def text_kandidaten(doc, roh):
    out = []
    for br in doc.iter("br"):
        br.tail = "\n" + (br.tail or "")
    for el in doc.xpath("//p|//li|//td|//address|//span|//div[not(.//p|.//div|.//li)]"):
        for zeile in el.text_content().split("\n"):
            m = LABEL.match(zeile)
            if not m:
                continue
            k, wert = sauber(m.group(1)), sauber(m.group(2))
            if wert in roh:
                out.append((k, wert, wert))
    return out


MASCHINE = {"jsonld", "microdata", "meta"}


def wandle(wert, typ, quelle="text"):
    if typ in ("number", "integer"):
        if isinstance(wert, (int, float)) and not isinstance(wert, bool):
            z = wert
        else:
            m = ZAHL.search(str(wert))
            if not m:
                return None
            t = m.group(0)
            if quelle in MASCHINE and t.count(",") == 0:
                pass  # maschinenlesbar: Punkt ist Dezimalpunkt (schema.org)
            elif "," in t and "." in t:
                t = t.replace(".", "").replace(",", ".") if t.rfind(",") > t.rfind(".") else t.replace(",", "")
            elif re.fullmatch(r"[-+]?\d{1,3}[.,]\d{3}", t):
                return None  # "1.299" oder "0,125": Tausender oder Dezimal? Nicht raten (Review M7 W9).
            elif "," in t:
                t = t.replace(",", ".") if t.count(",") == 1 else t.replace(",", "")
            elif t.count(".") > 1:
                t = t.replace(".", "")
            try:
                z = float(t)
            except ValueError:
                return None
        if typ == "integer":
            return int(z) if float(z).is_integer() else None
        return z if isinstance(z, int) else float(z)
    if typ == "boolean":
        s = norm(wert)
        if s in ("true", "ja", "yes", "1", "instock"):
            return True
        if s in ("false", "nein", "no", "0", "outofstock"):
            return False
        return None
    return sauber(wert)


def _netzsperre():
    """M19.1 K7: seccomp-Netzsperre (py/netzsperre.py) vor dem ersten fremden Inhalt; Fehler -> Ausnahme."""
    import os

    hier = os.path.dirname(os.path.abspath(__file__))
    if hier not in sys.path:
        sys.path.insert(0, hier)
    import einsperren

    einsperren.helfer(2048)  # Audit S11, S8: Speicher, Netz, Dateien


def main():
    try:
        _netzsperre()  # M19.1 K7: Kernel-Netzsperre vor dem Lesen fremder Inhalte
    except Exception as e:  # noqa: BLE001
        print("netzsperre-fehlt: %s" % e, file=sys.stderr)
        return 5
    try:
        eingabe = json.loads(sys.stdin.read())
    except Exception as e:  # noqa: BLE001
        print("stdin ist kein JSON: %s" % e, file=sys.stderr)
        return 2
    html, schema = eingabe.get("html"), eingabe.get("schema")
    if not isinstance(html, str) or not html.strip() or not isinstance(schema, dict):
        print("html oder schema fehlt", file=sys.stderr)
        return 2
    from lxml import html as lhtml

    try:
        # Folge-Review M7: der Text kommt als UTF-8-String - Meta-Charset der Seite nicht neu deuten.
        doc = lhtml.document_fromstring(html.encode("utf-8"), parser=lhtml.HTMLParser(encoding="utf-8"))
    except Exception:  # noqa: BLE001 - leeres/kaputtes Dokument: nichts gefunden, nichts geraten
        props = schema.get("properties") or {}
        print(json.dumps({"daten": {f: None for f in props}, "belege": {}}, ensure_ascii=False))
        return 0
    quellen = {
        "jsonld": jsonld_kandidaten(doc, html),
        "microdata": microdata_kandidaten(doc, html),
        "meta": meta_kandidaten(doc, html),
    }
    # Cloud-Vergleich 30.11.: Skript- und Stilinhalte sind kein Seitentext (crates.io lieferte
    # "version: <Zeitstempel>" aus einem Inline-Skript). Nach JSON-LD und Meta entfernen.
    for el in doc.xpath("//script|//style|//noscript|//template"):
        el.drop_tree()
    quellen.update({
        "tabelle": tabelle_kandidaten(doc, html),
        "dl": dl_kandidaten(doc, html),
        "text": text_kandidaten(doc, html),
    })
    daten, belege = {}, {}
    for feld, defi in (schema.get("properties") or {}).items():
        defi = defi if isinstance(defi, dict) else {}
        typ = defi.get("type", "string")
        namen = {norm(feld), norm(feld.replace("_", " "))}
        if isinstance(defi.get("description"), str):
            namen.add(norm(defi["description"]))
        for n in list(namen):
            namen.update(SYNONYME.get(n, []))
        namen.discard("")
        einzel = typ == "array"
        elementtyp = (defi.get("items") or {}).get("type", "string") if einzel else typ
        gefunden, beleg = [], None
        for q in RANG:
            for kand in quellen[q]:
                k, wert, zitat = kand[:3]
                maschine = kand[3] if len(kand) > 3 else q in MASCHINE
                # Zusaetze in Klammern zaehlen nicht ("Price (excl. tax)" passt zu "price").
                if norm(k) not in namen and norm(KLAMMER.sub("", str(k))) not in namen:
                    continue
                w = wandle(wert, elementtyp, q if maschine else "text")
                if w is None or w == "":
                    continue
                if einzel:
                    if w not in gefunden:
                        gefunden.append(w)
                        beleg = beleg or {"quelle": q, "zitat": zitat}
                    continue
                gefunden, beleg = [w], {"quelle": q, "zitat": zitat}
                break
            if gefunden:
                break
        if gefunden:
            daten[feld] = gefunden if einzel else gefunden[0]
            belege[feld] = beleg
        else:
            daten[feld] = None
    print(json.dumps({"daten": daten, "belege": belege}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
