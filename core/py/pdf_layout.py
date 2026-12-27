"""PDF-Auszug mit Seitenaufbau: Spalten in Lesereihenfolge, Tabellen als Zeilen "a | b | c", Ueberschriften, Absaetze ohne
Trennstriche, ohne Kopf- und Fusszeilen. Nutzt nur pypdf (Zeichenkarten und Breiten der Schriften), keine weitere Abhaengigkeit.

dokument(leser, muster) -> {"text", "kapitel", "verborgen", "urls", "gelesen"}; wirft bei Dokumenten, die dieser Weg nicht
beherrscht (Schrift von rechts nach links, kein Text): der Aufrufer nimmt dann den bisherigen Auszug.
"""
import bisect
import re
import statistics
import time
from collections import Counter

from verborgen import adressen, ist_anweisungssatz, ist_verborgen, ist_weiss, saetze

ZEIT_S = 11.0  # so lange werden Seiten gelesen; der Kern beendet den Helfer nach 20 s
ZEIT_ENDE_S = 15.0  # so lange dauert hoechstens alles zusammen; dann gilt, was fertig ist
SEITE_S = 4.0  # laenger darf keine Seite dauern: dann ihr bisheriger Auszug ohne Aufbau
FORMEN_MAX = 400  # eingebettete Formulare je Seite


class Frist(Exception):
    """Zeit einer Seite ueberschritten."""


class Uhr:
    """Eine Frist fuer alle Schleifen; prueft nur jeden 256. Aufruf die Zeit."""

    def __init__(self, uhr=time.monotonic):
        self.uhr, self.bis, self.n = uhr, float("inf"), 0

    def setze(self, sekunden):
        self.bis = self.uhr() + sekunden

    def tick(self, takt=256):
        self.n += 1
        if self.n % takt == 0 and self.uhr() > self.bis:
            raise Frist("Seite zu aufwendig")


UHR = Uhr()
FORM_TIEFE = 6
AUFZAEHLUNG = re.compile(r"^(?:[\u2022\u2023\u25aa\u25cf\u25cb\u25a0\u25a1\u25e6\u2043\u2219\u00b7\u2013\u2014\u27a2\u2751\u2713*-]|\(?(?:\d{1,3}|[a-zA-Z]|[ivxIVX]{1,5})[.)]|\[\d{1,3}\])$")
LISTENKOPF = re.compile(r"^(?:[\u2022\u2023\u25aa\u25cf\u25cb\u25a0\u25a1\u25e6\u2043\u2219\u27a2\u2751\u2713]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]\s|\[\d{1,3}\]\s)")
FUEHRPUNKTE = re.compile(r"(?:\s?[.\u2026\u00b7_]){4,}")
RTL = re.compile("[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]")
NUMMER = re.compile(r"^(?:\d{1,2}(?:\.\d{1,3}){0,4}\.?|[A-Z](?:\.\d{1,2}){1,4}|[IVX]{1,5}\.|(?:Chapter|Section|Appendix|Annex|Kapitel|Abschnitt|Anhang|Teil|\u00a7{1,2}|Art(?:ikel|\.)?)\s?[\dA-Z]+)\s+\S")
BILDTITEL = re.compile(r"^(?:Table|Tabelle|Figure|Fig\.|Abbildung|Abb\.|Listing|Algorithm)\s*[\dA-Z]", re.I)
SATZENDE = re.compile(r"[.!?:;][\"'\u201d\u2019)\]]*$")
ERSATZ = str.maketrans({"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\u00a0": " ", "\u00ad": "-", "\uf0b7": "\u2022", "\uf0a7": "\u25aa", "\u2010": "-", "\u2011": "-", "\x00": ""})


def mal(a, b):
    return (a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
            a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5])


EINHEIT = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


class Schrift:
    """Zeichenkarte und Breiten einer Schrift (in Textraum-Einheiten); einmal je Dokument statt je Seite."""

    def __init__(self, quelle):
        from pypdf.generic._font import Font

        f = Font.from_font_resource(quelle)
        self.enc, self.karte, self.breiten = f.encoding, f.character_map, f.character_widths
        self.standard = float(self.breiten.get("default", 500) or 500)
        self.leer = f.space_char
        self.leerbreite = float(f.space_width or 250)
        name = str(f.name).lower()
        gewicht = str(getattr(f.font_descriptor, "weight", ""))
        self.fett = bool(re.search(r"bold|black|heavy|semibold|medi(?:um)?\b|cmbx|-bd|demi", name)) or (gewicht.isdigit() and int(gewicht) >= 600)
        self.brauchbar = f.interpretable
        # Type3: Breiten stehen im Glyphenraum der Schrift, nicht in Tausendsteln
        self.mass = 0.001
        if f.sub_type == "Type3":
            try:
                self.mass = abs(float(quelle["/FontMatrix"][0])) or 0.001
            except Exception:  # noqa: BLE001
                pass
        self.speicher = {}

    def lies(self, roh):
        """bytes -> [(zeichen, breite, ist_leerzeichen_code)]"""
        fertig = self.speicher.get(roh)
        if fertig is not None:
            return fertig
        if isinstance(self.enc, str):
            try:
                codes = roh.decode(self.enc, "surrogatepass")
            except Exception:  # noqa: BLE001
                codes = roh.decode(self.enc, "replace")
            paare = [(c, c) for c in codes]
        else:
            paare = [(chr(b), self.enc.get(b, chr(b))) for b in roh]
        aus = []
        for c, z in paare:
            w = self.breiten.get(c)
            if w is None:
                w = self.leerbreite if z == self.leer else self.standard
            t = self.karte.get(z, z)
            aus.append((t if isinstance(t, str) else str(t), float(w) * self.mass, c == " " and not isinstance(self.enc, str)))
        if len(self.speicher) < 20000:
            self.speicher[roh] = aus
        return aus


class Leser:
    """Liest die Zeichenbefehle der Seiten und liefert Textstuecke mit Lage: [x0, x1, y, groesse, fett, text, verborgen]."""

    def __init__(self, pdf):
        self.pdf = pdf
        self.schriften = {}

    def _schrift(self, res, name):
        try:
            fonts = res.get("/Font")
            fonts = fonts.get_object() if fonts is not None else {}
            ref = fonts.raw_get(name)
            key = getattr(ref, "idnum", None)
            key = ("r", key) if key is not None else ("o", id(ref))
            if key not in self.schriften:
                self.schriften[key] = Schrift(ref.get_object())
            return self.schriften[key]
        except Exception:  # noqa: BLE001 - unbekannte Schrift: Text dieser Schrift entfaellt
            return None

    def seite(self, seite):
        self.stuecke, self.linien, self.formen, self.sichtbar = [], [], 0, False
        self.quer, self.striche = {}, []  # auch fuer eine Seite ohne Inhalt, sonst gaelten die der vorigen
        inhalt = seite.get("/Contents")
        if inhalt is None:
            return [], (0, 0, 0, 0)
        res = seite.get("/Resources")
        res = res.get_object() if res is not None else {}
        box = seite.cropbox or seite.mediabox
        self.rahmen = (float(box.left), float(box.bottom), float(box.right), float(box.top))
        self._strom(inhalt.get_object(), res, EINHEIT, 0, False)
        return self._aufrichten()

    def _aufrichten(self):
        """Vorherrschende Schreibrichtung waagrecht legen; Text in anderer Richtung (Randstempel) einzeln anhaengen."""
        zahl = Counter()
        for s in self.stuecke:
            zahl[s[7]] += len(s[5]) if not s[6] else 0
        if not zahl or not max(zahl.values()):  # nur verborgener Text (Scan mit OCR-Ebene)
            zahl = Counter()
            for s in self.stuecke:
                zahl[s[7]] += len(s[5])
        x0, y0, x1, y1 = self.rahmen
        if not zahl:
            return [], (0, 0, x1 - x0, y1 - y0)
        haupt = zahl.most_common(1)[0][0]
        aus = []
        for x, y, l, g, fett, text, verb, ri in self.stuecke:
            u, v = {0: (x - x0, y - y0), 90: (y - y0, x1 - x), 180: (x1 - x, y1 - y), 270: (y1 - y, x - x0)}[ri]
            (aus if ri == haupt else self.quer.setdefault(ri, [])).append([u, u + l, v, g, fett, text, verb])
        um = {0: lambda x, y: (x - x0, y - y0), 90: lambda x, y: (y - y0, x1 - x), 180: lambda x, y: (x1 - x, y1 - y), 270: lambda x, y: (y1 - y, x - x0)}[haupt]
        striche = []
        for a, b, c, d in self.linien:  # nur waagrechte Striche (Tabellenlinien)
            (p, q), (u, v) = um(a, b), um(c, d)
            if abs(q - v) < 1.5 and abs(p - u) > 15:
                striche.append((min(p, u), max(p, u), (q + v) / 2))
        self.striche = striche
        b, h = (x1 - x0, y1 - y0) if haupt in (0, 180) else (y1 - y0, x1 - x0)
        return aus, (0, 0, b, h)

    def _strom(self, inhalt, res, ctm, tiefe, artefakt, erbe=None):
        from pypdf.generic import ContentStream

        ops = ContentStream(inhalt, self.pdf, "bytes").operations
        gs = {"ctm": ctm, "f": None, "g": 0.0, "tc": 0.0, "tw": 0.0, "tz": 1.0, "tl": 0.0, "ts": 0.0, "tr": 0, "weiss": False}
        if erbe:  # ein Formular uebernimmt den Grafikzustand seines Aufrufs
            gs.update(erbe, ctm=ctm)
        stapel = []
        tm = tlm = EINHEIT
        marken = []
        pfad, punkt = [], None

        def ort(x, y):
            c = gs["ctm"]
            return (x * c[0] + y * c[2] + c[4], x * c[1] + y * c[3] + c[5])

        n_art = 1 if artefakt else 0

        def zeige(teile):
            nonlocal tm
            f, g = gs["f"], gs["g"]
            if f is None:
                self.sichtbar = self.sichtbar or (gs["tr"] not in (3, 7) and not gs["weiss"])
                return
            tz, ts, tc, tw = gs["tz"], gs["ts"], gs["tc"], gs["tw"]
            m = mal(tm, gs["ctm"])
            sx = (m[0] * m[0] + m[1] * m[1]) ** 0.5
            sy = (m[2] * m[2] + m[3] * m[3]) ** 0.5
            wirk = abs(g) * sy
            sichtbar = abs(g) * min(sx, sy)
            if abs(m[0]) >= abs(m[1]):
                ri = 0 if (m[0] >= 0) == (g >= 0) else 180
            else:
                ri = 90 if (m[1] >= 0) == (g >= 0) else 270
            schraeg = min(abs(m[0]), abs(m[1])) > 0.2 * max(abs(m[0]), abs(m[1]), 1e-9)  # Wasserzeichen quer ueber die Seite
            pos = 0.0
            start, text = None, []
            ende = 0.0

            def abgeben():
                nonlocal start, text
                if start is not None and text:
                    s = "".join(text).translate(ERSATZ)
                    if s.strip():
                        x = m[0] * start + m[2] * ts + m[4]
                        y = m[1] * start + m[3] * ts + m[5]
                        verb = ist_verborgen(gs["tr"], gs["weiss"], sichtbar, x, y, self.rahmen)
                        self.sichtbar = self.sichtbar or not verb  # auch Text, der gleich entfaellt (Kopfzeile, Wasserzeichen)
                        if not (n_art and not verb) and not schraeg and f.brauchbar:
                            self.stuecke.append((x, y, (ende - start) * sx, wirk or 1.0, f.fett, s, verb, ri))
                start, text = None, []

            for t in teile:
                if isinstance(t, (int, float)):
                    weg = -float(t) / 1000.0 * g * tz
                    pos += weg
                    if start is not None and (weg > 1.0 * abs(g) or weg < -0.6 * abs(g)):
                        abgeben()  # Sprung in eine andere Zelle oder Spalte
                    elif start is not None and weg > 0.13 * abs(g) and text and not text[-1].endswith(" "):
                        text.append(" ")
                    continue
                if isinstance(t, str):
                    t = t.encode("latin-1", "replace")
                UHR.tick()
                for z, w, leer in f.lies(bytes(t)):
                    if start is None:
                        if not z.strip():
                            pos += (w * g + tc + (tw if leer else 0)) * tz
                            continue
                        start = pos
                    text.append(z)
                    if z.strip():
                        ende = pos + w * g * tz
                    pos += (w * g + tc + (tw if leer else 0)) * tz
            abgeben()
            tm = mal((1, 0, 0, 1, pos, 0), tm)

        def zeile(dx, dy):
            nonlocal tm, tlm
            tlm = mal((1, 0, 0, 1, dx, dy), tlm)
            tm = tlm

        for args, op in ops:
            UHR.tick()
            try:
                if op == b"Tj":
                    zeige(args[:1])
                elif op == b"TJ":
                    zeige(args[0])
                elif op == b"Td":
                    zeile(float(args[0]), float(args[1]))
                elif op == b"TD":
                    gs["tl"] = -float(args[1])
                    zeile(float(args[0]), float(args[1]))
                elif op == b"Tm":
                    tm = tlm = tuple(float(a) for a in args[:6])
                elif op == b"T*":
                    zeile(0, -gs["tl"])
                elif op == b"'":
                    zeile(0, -gs["tl"])
                    zeige(args[:1])
                elif op == b'"':
                    gs["tw"], gs["tc"] = float(args[0]), float(args[1])
                    zeile(0, -gs["tl"])
                    zeige(args[2:3])
                elif op == b"m":
                    punkt = ort(float(args[0]), float(args[1]))
                elif op == b"l":
                    neu = ort(float(args[0]), float(args[1]))
                    if punkt is not None and len(pfad) < 5000:
                        pfad.append(punkt + neu)
                    punkt = neu
                elif op == b"re":
                    x, y, b, h = (float(a) for a in args[:4])
                    if len(pfad) < 5000:
                        pfad.append(ort(x, y) + ort(x + b, y))
                        pfad.append(ort(x, y + h) + ort(x + b, y + h))
                elif op in (b"S", b"s", b"f", b"F", b"f*", b"B", b"B*", b"b", b"b*", b"n"):
                    if op != b"n" and len(self.linien) < 20000:
                        self.linien += pfad
                    pfad, punkt = [], None
                elif op == b"BT":
                    tm = tlm = EINHEIT
                elif op == b"Tf":
                    gs["f"], gs["g"] = self._schrift(res, args[0]), float(args[1])
                elif op == b"Tc":
                    gs["tc"] = float(args[0])
                elif op == b"Tw":
                    gs["tw"] = float(args[0])
                elif op == b"Tz":
                    gs["tz"] = float(args[0]) / 100.0
                elif op == b"TL":
                    gs["tl"] = float(args[0])
                elif op == b"Ts":
                    gs["ts"] = float(args[0])
                elif op == b"Tr":
                    gs["tr"] = int(args[0])
                elif op == b"q":
                    stapel.append(dict(gs))
                elif op == b"Q":
                    if stapel:
                        gs.clear()
                        gs.update(stapel.pop())
                elif op == b"cm":
                    gs["ctm"] = mal(tuple(float(a) for a in args[:6]), gs["ctm"])
                elif op in (b"rg", b"g", b"k"):
                    gs["weiss"] = ist_weiss(op, args)
                elif op in (b"BMC", b"BDC"):
                    art = len(args) > 0 and args[0] == "/Artifact" and op == b"BDC" and isinstance(args[1], dict) and args[1].get("/Type") == "/Pagination"
                    marken.append(art)
                    n_art += 1 if art else 0
                elif op == b"EMC":
                    if marken and marken.pop():
                        n_art -= 1
                elif op == b"Do" and tiefe < FORM_TIEFE and self.formen < FORMEN_MAX:
                    self.formen += 1
                    xo = res.get("/XObject")
                    form = xo.get_object().get(args[0]) if xo is not None else None
                    form = form.get_object() if form is not None else None
                    if form is not None and form.get("/Subtype") == "/Form":
                        fm = form.get("/Matrix")
                        fm = tuple(float(a) for a in fm) if fm is not None else EINHEIT
                        fr = form.get("/Resources")
                        self._strom(form, fr.get_object() if fr is not None else res, mal(fm, gs["ctm"]), tiefe + 1, n_art > 0, dict(gs))
            except (ValueError, TypeError, KeyError, IndexError, AttributeError):
                continue  # einzelner kaputter Befehl


# ---------- Zeilen, Spalten, Tabellen ----------

def ende(t):
    """Die letzten Zeichen: Muster am Textende laufen so nie ueber lange Texte."""
    return t[-60:]


def fuege(stuecke, leer=0.13):
    """Textstuecke einer Grundlinie zu Segmenten: kleine Luecke = Leerzeichen, grosse = neues Segment."""
    stuecke.sort(key=lambda s: s[0])
    seg = []
    for s in stuecke:
        if seg:
            v = seg[-1]
            luecke = s[0] - v[1]
            g = min(v[3], s[3]) if min(v[3], s[3]) > 0.5 * max(v[3], s[3]) else max(v[3], s[3])
            if luecke < -0.5 * g and s[5].strip() == v[5].strip()[-len(s[5].strip()):] and abs(s[1] - v[1]) < 0.4 * g:
                continue  # Fettdruck durch doppeltes Zeichnen
            if luecke <= 1.15 * g or (AUFZAEHLUNG.match(v[5].strip()) and luecke < 4 * g):
                if luecke > leer * g and not v[5].endswith(" ") and not s[5].startswith(" "):
                    v[5] += " "
                v[5] += s[5]
                v[1] = max(v[1], s[1])
                if luecke > 0.5 * g and not AUFZAEHLUNG.match(v[5].strip()):
                    v[6].append([s[0], s[1], s[5]])
                else:
                    t = v[6][-1]
                    t[2] += (" " if v[5][-len(s[5]) - 1:-len(s[5])] == " " and not t[2].endswith(" ") else "") + s[5]
                    t[1] = max(t[1], s[1])
                if len(s[5]) > len(v[5]) / 2:
                    v[3] = max(s[3], 0.1)
                v[4] = v[4] and s[4]
                continue
        seg.append([s[0], s[1], s[2], s[3], s[4], s[5], [[s[0], s[1], s[5]]]])
    for v in seg:
        v[5] = " ".join(v[5].split())
    return [v for v in seg if v[5]]


def grundlinien(stuecke, leer=0.13):
    """Stuecke nach Grundlinie buendeln (Hoch- und Tiefstellung zaehlt zur Zeile) -> [[y, segmente]] von oben nach unten."""
    stuecke = sorted(stuecke, key=lambda s: -s[2])
    if not stuecke:
        return []
    koerper = groesse(stuecke)
    zeilen = []
    klein = []
    for s in stuecke:
        if s[3] < 0.8 * koerper and len(s[5].strip()) <= 6:
            klein.append(s)
            continue
        for z in reversed(zeilen[-4:]):
            if abs(z[0] - s[2]) <= 0.25 * min(max(s[3], 1), z[1]):
                z[2].append(s)
                break
        else:
            zeilen.append([s[2], s[3], [s]])
    hoehen = [-z[0] for z in zeilen]  # aufsteigend
    weite = max((z[1] for z in zeilen), default=0)
    neue = []
    for s in klein:  # Hoch-/Tiefgestelltes an die Zeile, in deren Hoehe es neben einem Stueck steht
        UHR.tick(16)
        best = None
        nah = zeilen[bisect.bisect_left(hoehen, -s[2] - weite):bisect.bisect_right(hoehen, -s[2] + weite)]
        for z in nah:
            dy = s[2] - z[0]
            if -0.45 * z[1] <= dy <= 0.75 * z[1] and any(-1.0 * z[1] <= s[0] - t[1] <= 0.6 * z[1] or -1.0 * z[1] <= t[0] - s[1] <= 0.6 * z[1] for t in z[2]):
                if best is None or abs(dy) < abs(s[2] - best[0]):
                    best = z
        if best is not None:
            best[2].append(s)
        else:
            for z in reversed(neue[-4:]):
                if abs(z[0] - s[2]) <= 0.3 * s[3]:
                    z[2].append(s)
                    break
            else:
                neue.append([s[2], s[3], [s]])
    zeilen += neue
    zeilen.sort(key=lambda z: -z[0])
    return [[z[0], fuege(z[2], leer)] for z in zeilen]


def groesse(stuecke):
    c = Counter()
    for s in stuecke:
        c[round(s[3] * 2) / 2] += len(s[5])
    return c.most_common(1)[0][0] if c else 10.0


def steg(zeilen, koerper):
    """Zwei Textspalten suchen: (x, von, bis) - Zeilen von..bis kreuzen x nicht, stehen auf beiden Seiten und sind gefuellt
    wie Fliesstext (keine Tabelle). Eine Seite darf davor und danach anders gesetzt sein. -> bester Treffer oder None"""
    alle = [s for z in zeilen for s in z[1]]
    if len(alle) < 8:
        return None
    x0, x1 = min(s[0] for s in alle), max(s[1] for s in alle)
    breite = x1 - x0
    if breite < 24 * koerper:
        return None
    kandidaten = Counter()
    for s in alle:
        if x0 + 0.15 * breite < s[0] < x0 + 0.88 * breite:
            kandidaten[round(s[0] / 3)] += 1
    best = None
    rand = 0.1 * koerper
    for k, _ in kandidaten.most_common(14):
        UHR.tick(4)
        kante = min(s[0] for s in alle if abs(s[0] / 3 - k) <= 1)
        x = kante - 0.4 * koerper
        lauf = []
        for i, z in enumerate(zeilen + [None]):
            if z is not None and not any(s[0] < x - rand and s[1] > x + rand for s in z[1]):
                lauf.append(i)
                continue
            if len(lauf) >= 6:
                w = spaltenwert([zeilen[j] for j in lauf], x, koerper)
                if w is not None and (best is None or w > best[0]):
                    best = (w, x, lauf[0], lauf[-1])
            lauf = []
    return best[1:] if best else None


def spaltenwert(zeilen, x, koerper):
    links = [[s for s in z[1] if s[0] < x] for z in zeilen]
    rechts = [[s for s in z[1] if s[0] >= x] for z in zeilen]
    beide = sum(1 for a, b in zip(links, rechts) if a and b)
    links, rechts = [l for l in links if l], [r for r in rechts if r]
    if len(links) < 4 or len(rechts) < 4:
        return None
    # Zeilen nur auf einer Seite sprechen fuer unabhaengige Spalten, gemeinsame Grundlinien eher fuer eine Tabelle
    getrennt = 1 - beide / min(len(links), len(rechts))
    werte = []
    for seite in (links, rechts):
        a, b = min(s[0] for l in seite for s in l), max(s[1] for l in seite for s in l)
        w = max(b - a, 1)
        voll = statistics.median([sum(s[1] - s[0] for s in l) / w for l in seite])
        text = "".join(s[5] for l in seite for s in l)
        werte.append((voll, len(text) / len(seite), w, sum(c.isdigit() for c in text) / max(1, len(text)), sum(1 for l in seite if len(l) > 1) / len(seite)))
    if min(w[2] for w in werte) < 9 * koerper:
        return None
    voll, text = [w[0] for w in werte], [w[1] for w in werte]
    prosa = min(voll) >= 0.55 and min(text) >= 20 and max(w[3] for w in werte) < 0.35 and max(w[4] for w in werte) < 0.6
    frei = getrennt >= 0.4 and max(voll) >= 0.6 and max(text) >= 22 and min(voll) >= 0.25 and min(text) >= 9
    if not (prosa or frei):
        return None
    return len(links) + len(rechts) + 12 * min(voll)


def ordne(zeilen, koerper, tiefe=0):
    """Zeilen einer Flaeche in Lesereihenfolge: Liste von Spalten (je eine Zeilenliste)."""
    t = steg(zeilen, koerper) if tiefe < 8 else None
    if t is None:
        return [zeilen] if zeilen else []
    x, von, bis = t
    mitte = zeilen[von:bis + 1]
    links = [[z[0], [s for s in z[1] if s[0] < x]] for z in mitte]
    rechts = [[z[0], [s for s in z[1] if s[0] >= x]] for z in mitte]
    aus = ordne(zeilen[:von], koerper, tiefe + 1)
    aus += ordne([z for z in links if z[1]], koerper, tiefe + 1) + ordne([z for z in rechts if z[1]], koerper, tiefe + 1)
    return aus + ordne(zeilen[bis + 1:], koerper, tiefe + 1)


def tabellen(zeilen, koerper, striche):
    """Zeilen einer Spalte in Bloecke: ("text", zeilen) oder ("tab", [zelltexte])."""
    aus, i = [], 0

    def text(z):
        if aus and aus[-1][0] == "text":
            aus[-1][1].extend(z)
        else:
            aus.append(("text", list(z)))

    while i < len(zeilen):
        if len(zeilen[i][1]) < 2:
            text([zeilen[i]])
            i += 1
            continue
        # Tabelle: Zeilen mit mehreren Segmenten; einzelne Segmente dazwischen (umbrochene Zelle, Zwischentitel) gehoeren dazu
        j, letzte = i + 1, i
        while j < len(zeilen) and zeilen[letzte][0] - zeilen[j][0] < 3.6 * koerper:
            seg = zeilen[j][1]
            if len(seg) >= 2:
                letzte = j
            elif len(seg[0][5]) > 70:
                break  # Fliesstext
            j += 1
        block = zeilen[i:letzte + 1]
        reihen = tabelle(block, striche) if sum(1 for z in block if len(z[1]) >= 2) >= 2 else None
        if reihen and ist_prosa(reihen):
            links = sorted({round(s[0]) for z in block for s in z[1]})
            anfaenge = [links[0]] + [q for p, q in zip(links, links[1:]) if q - p > 8 * koerper]
            for x, naechste in zip(anfaenge, anfaenge[1:] + [float("inf")]):  # Spalte fuer Spalte
                sp = [[z[0], [s for s in z[1] if x - 1 <= s[0] < naechste - 1]] for z in block]
                aus.append(("text", [z for z in sp if z[1]]))
            aus.append(("text", []))
        elif reihen:
            aus.append(("tab", reihen))
        else:
            text(block)
        i = letzte + 1
    return aus


def tabelle(block, striche):
    """Zeilen -> Zelltexte je Tabellenzeile, Spalten aus den Luecken aller Zeilen; None = keine Tabelle."""
    mehr = [z[1] for z in block if len(z[1]) >= 2]
    a, b = min(s[0] for z in block for s in z[1]), max(s[1] for z in block for s in z[1])
    punkte = []
    # auch einzeln stehende Zellen (Beschriftung einer verbundenen Zelle) zeigen, wo eine Spalte liegt
    einzeln = [z[1] for z in block if len(z[1]) == 1 and z[1][0][1] - z[1][0][0] < 0.45 * (b - a)]
    for seg in mehr + einzeln:
        for s in seg:
            for t in s[6]:
                punkte.append((t[0], 1))
                punkte.append((t[1], -1))
    punkte.sort()
    grenze = int(0.12 * len(mehr))
    trenner, tief, offen = [], None, 0
    for x, d in punkte:
        vorher = offen
        offen += d
        if offen <= grenze < vorher:
            tief = x
        elif vorher <= grenze < offen and tief is not None:
            if x - tief > 0.5:
                trenner.append((tief + x) / 2)
            tief = None
    n = len(trenner) + 1
    if n < 2:
        return None
    reihen, lage = [], []
    for y, seg in block:
        zellen = [""] * n
        for s in seg:
            for t in s[6]:
                m = min(t[0] + 2, (t[0] + t[1]) / 2)
                k = sum(1 for q in trenner if m > q)
                zellen[k] = (zellen[k] + " " + " ".join(t[2].split())).strip()
        reihen.append(zellen)
        lage.append((y, seg[0][3]))
    # Tabellenlinien ueber (fast) die ganze Breite: was zwischen zweien steht, ist eine Tabellenzeile
    ys = sorted({round(y, 1) for u, v, y in volle_striche(striche, a, b)}, reverse=True)
    if sum(1 for y in ys if lage[-1][0] < y < lage[0][0]) >= max(2, 0.25 * len(block)):
        kanten = [a] + trenner + [b]
        mitten = [(u + v) / 2 for u, v in zip(kanten, kanten[1:])]
        gruppen = {}
        for i, (y, _) in enumerate(lage):
            gruppen.setdefault(sum(1 for q in ys if q > y), []).append(i)
        aus = []
        for ix in gruppen.values():
            aus += gruppe([reihen[i] for i in ix], [lage[i][0] for i in ix], mitten, striche)
        return [r for r in aus if any(r)]
    aus, vor = [], None
    for z, (y, g) in zip(reihen, lage):
        belegt = [k for k, t in enumerate(z) if t]
        # Fortsetzung einer umbrochenen Zelle: dicht darunter, erste Spalte leer, keine Zahlenzelle
        if aus and vor is not None and vor - y < 1.35 * g and n > 2 and len(belegt) == 1 and belegt[0] != 0 and laeuft_weiter(aus[-1][belegt[0]], z[belegt[0]]):
            for k in belegt:
                aus[-1][k] = verbinde(aus[-1][k], z[k])
        elif belegt:
            aus.append(z)
        vor = y
    return aus


WERT = re.compile(r"^[<>\u2264\u2265~\u2248$\u20ac\u00a3\u2013\u2212+\u00b1-]*\s?\d[\d.,/%\u00b0x-]*\s?\S{0,6}$")


def laeuft_weiter(oben, unten):
    """Gehoert eine einzelne Zelle darunter zum Text der Zelle darueber? Nur bei erkennbarem Umbruch."""
    return bool(oben) and not WERT.match(unten) and (unten[0].islower() or unten[0] in "(/&" or oben.endswith((",", "-", "/", "&", "(")))


def volle_striche(striche, a, b):
    """Striche gleicher Hoehe zusammenlegen; nur die, die mindestens 85 % der Breite a..b decken."""
    je = {}
    for u, v, y in striche:
        if v > a and u < b:
            je.setdefault(round(y), []).append((max(u, a), min(v, b), y))
    for l in je.values():
        l.sort()
        deckt, ende = 0.0, a
        for u, v, _ in l:
            deckt += max(0.0, v - max(u, ende))
            ende = max(ende, v)
        if deckt >= 0.85 * (b - a):
            yield a, b, l[0][2]


def gruppe(reihen, ys, mitten, striche):
    """Zeilen zwischen zwei Tabellenlinien. Eine leere Zelle bekommt die Beschriftung einer verbundenen Zelle nur, wenn die
    Zuordnung eindeutig ist: genau ein Eintrag im Feld ohne Strich dazwischen, und die beiden Zeilen ergaenzen sich (keine
    Spalte in beiden belegt). Was sich nicht zuordnen laesst, bleibt eine eigene Zeile; nichts entfaellt."""
    n = len(mitten)
    if len(reihen) == 1:
        return reihen
    wert = [i for i, r in enumerate(reihen) if any(WERT.match(t) for t in r[1:])]
    if len(wert) < 2:
        if sum(1 for r in reihen if sum(1 for t in r if t) > 1) > 1 or sum(1 for r in reihen if r[0]) > 1:
            return reihen  # mehrere eigenstaendige Zeilen
        z = [""] * n
        for r in reihen:
            for k in range(n):
                if r[k]:
                    z[k] = verbinde(z[k], r[k]) if z[k] else r[k]
        return [z]

    def getrennt(k, p, q):
        return any(u <= mitten[k] <= v and min(p, q) < y < max(p, q) for u, v, y in striche)

    def ergaenzt(i, j):
        return not any(p and q for p, q in zip(reihen[i], reihen[j]))

    benutzt = set()  # (zeile, spalte), die in eine Wertzeile uebernommen wurde
    neu = {}
    for i in wert:
        z = list(reihen[i])
        for k in range(n):
            if z[k]:
                continue
            feld = [j for j, r in enumerate(reihen) if r[k] and not getrennt(k, ys[i], ys[j])]
            if len(feld) == 1 and feld[0] not in wert and ergaenzt(i, feld[0]):
                z[k] = reihen[feld[0]][k]
                benutzt.add((feld[0], k))
        neu[i] = z
    return [neu.get(i, r) for i, r in enumerate(reihen) if i in neu or any(t and (i, k) not in benutzt for k, t in enumerate(r))]


def ist_prosa(reihen):
    """Mehrspaltiger Fliesstext statt Tabelle: lange Zellen, die mitten im Satz beginnen, kaum Zahlen."""
    zellen = [t for r in reihen for t in r if t]
    text = "".join(zellen)
    spaeter = [t for r in reihen[1:] for t in r if t]
    return len(reihen) >= 3 and len(text) >= 22 * len(zellen) and sum(c.isdigit() for c in text) < 0.12 * len(text) and sum(1 for t in spaeter if t[0].islower()) >= 0.35 * len(spaeter)


WORT_BINDESTRICH = re.compile(r"([A-Za-z\u00c0-\u024f]{2,})-$")
VOKABEL = Counter()


def verbinde(a, b):
    """Zwei Zeilen eines Absatzes verbinden; Trennstriche fallen weg, echte Bindestriche (im Dokument belegt) bleiben."""
    m = WORT_BINDESTRICH.search(ende(a))
    if m and b[:1].islower():
        rest = re.match(r"[A-Za-z\u00c0-\u024f]+", b)
        if re.match(r"(?:und|oder|bzw|and|or)\b", b):
            return a + " " + b
        if not rest:
            return a + b
        vorn, hinten = m.group(1).split("-")[-1].lower(), rest.group(0).lower()
        ganz = VOKABEL[vorn + hinten]
        mit = VOKABEL[m.group(1).lower() + "-" + hinten]
        # belegte Schreibweise gewinnt; sonst bleibt der Strich zwischen zwei Woertern, die das Dokument einzeln kennt
        if mit > ganz or (not ganz and (len(hinten) >= 4 and VOKABEL[hinten] or len(vorn) >= 3 and VOKABEL[vorn] and len(hinten) >= 6)):
            return a + b
        return a[:-1] + b
    if a.endswith(("/", "://")) and not a.endswith(" /"):
        return a + b
    if a.endswith("-") and a[-2:-1].isalnum():
        return a + b
    return a + " " + b


def absaetze(zeilen, koerper):
    """Zeilen einer Spalte ohne Tabelle -> [(text, ist_ueberschrift, schriftgroesse)]"""
    if not zeilen:
        return []
    z = []
    for y, seg in zeilen:
        t = " ".join(s[5] for s in seg)
        z.append({"y": y, "x0": seg[0][0], "x1": seg[-1][1], "g": max(seg, key=lambda s: len(s[5]))[3], "fett": all(s[4] for s in seg), "t": t})
    lokal = groesse([s for _, seg in zeilen for s in seg])
    koerper = max(koerper, lokal) if len(zeilen) > 5 else koerper
    abst = [a["y"] - b["y"] for a, b in zip(z, z[1:]) if 0 < a["y"] - b["y"] < 3 * koerper]
    ueblich = statistics.median(abst) if abst else 1.2 * koerper
    links = statistics.median([a["x0"] for a in z])
    rechts = max(a["x1"] for a in z)
    aus = []
    akt = None

    def kopf(a, danach):
        t = a["t"]
        if len(t) > 140 or len(t) < 3 or not re.search(r"[A-Za-z\u00c0-\u024f]{2}", t) or FUEHRPUNKTE.search(t):
            return False
        if a["g"] >= 1.12 * koerper and len(t) >= 4:
            return True
        if t[0].islower() or danach is not None and not danach["fett"] and danach["t"][:1].islower() and 0 < a["y"] - danach["y"] < 1.35 * ueblich:
            return False  # fett gesetzter Satz, der in der naechsten Zeile weiterlaeuft
        return a["fett"] and not t.endswith((".", ",", ";")) and not BILDTITEL.match(t) or (a["fett"] and bool(NUMMER.match(t)) and len(t) < 100)

    vor = None
    for a, danach in zip(z, z[1:] + [None]):
        k = kopf(a, danach)
        neu = True
        if vor is not None and akt is not None:
            d = vor["y"] - a["y"]
            gleich = abs(a["g"] - vor["g"]) < 0.12 * max(a["g"], 1)
            eng = 0 < d <= max(1.35 * ueblich, 0) and (not k or d < 1.6 * a["g"])
            if akt["kopf"] or k:
                neu = not (akt["kopf"] and k and gleich and a["fett"] == vor["fett"] and d < 1.7 * a["g"] and not NUMMER.match(a["t"]))
            else:
                einzug = a["x0"] - links > 0.8 * koerper and a["x0"] - vor["x0"] > 0.8 * koerper and not akt["liste"]
                kurz = vor["x1"] < rechts - 0.18 * (rechts - links) and SATZENDE.search(ende(vor["t"]))
                neu = not eng or not gleich and a["g"] < 0.88 * koerper or einzug and SATZENDE.search(ende(vor["t"])) is not None or bool(LISTENKOPF.match(a["t"])) or kurz or bool(FUEHRPUNKTE.search(vor["t"])) or bool(BILDTITEL.match(a["t"]) and SATZENDE.search(ende(vor["t"])))
                neu = bool(neu)
        if neu:
            akt = {"t": a["t"], "g": a["g"], "kopf": k, "liste": bool(LISTENKOPF.match(a["t"]))}
            aus.append(akt)
        else:
            akt["t"] = verbinde(akt["t"], a["t"])
        vor = a
    return [(p["t"], p["kopf"] and len(p["t"]) <= 200, p["g"]) for p in aus]


# ---------- Dokument ----------

def verborgenes_weg(stuecke, muster, ist_anweisung, sichtbar):
    """M32: Stuecke verborgener Saetze, die eine Anweisung an eine KI sind, aus der Seite nehmen -> (rest, anzahl, urls).
    sichtbar: hat die Seite sichtbaren Text? Sonst (Scan mit OCR-Ebene) gilt nichts als verborgen."""
    verb = [i for i, s in enumerate(stuecke) if s[6]]
    if muster is None or not sichtbar or not verb:
        return stuecke, 0, []
    lage = []
    teile, laenge = [], 0
    for i in verb:
        t = " ".join(stuecke[i][5].split())
        lage.append((laenge, laenge + len(t), i))
        teile.append(t)
        laenge += len(t) + 1
    ganz = " ".join(teile)
    weg, urls, zahl, pos = set(), [], 0, 0
    for satz in saetze(ganz):
        a = ganz.index(satz, pos)
        pos = a + len(satz)
        if not ist_anweisungssatz(satz, muster, ist_anweisung):
            continue
        zahl += 1
        urls.extend(adressen(satz))
        weg.update(i for x, y, i in lage if x < pos and y > a)
    # Zeichenweise oder in anderer Reihenfolge gesetzt: das Verborgene so pruefen, wie es nach seiner Lage zu lesen waere.
    # Steht dort eine Anweisung, faellt alles Verborgene dieser Seite weg.
    rest = [list(stuecke[i]) for i in verb if i not in weg]
    if rest:
        treffer = []
        for leer in (0.13, 0.3, 0.5):  # einzeln gesetzte Buchstaben: verschieden grosse Luecken als Wortabstand lesen
            zeilen = grundlinien(rest, leer)
            seg = [(y, s) for y, z in zeilen for s in z]
            spalten = sorted(seg, key=lambda x: (round(x[1][0] / (4 * max(x[1][3], 1))), -x[0]))  # nach linker Kante gebuendelt
            fassungen = [" ".join(s[5] for _, s in seg), " ".join(s[5] for _, s in spalten),
                         " ".join(s[5] for sp in ordne(zeilen, groesse(rest)) for _, z in sp for s in z)]
            lesbar = " \n ".join(fassungen)
            treffer = treffer or [satz for satz in re.split(r"(?<=[.!?])\s+|\n", lesbar) if len(satz) >= 12 and ist_anweisung(satz, muster)]
        if treffer:
            zahl += len(treffer)
            urls.extend(u for satz in treffer for u in adressen(satz))
            weg.update(verb)
    return [s for i, s in enumerate(stuecke) if i not in weg], zahl, urls


ZAHL_IM_RAND = re.compile(r"(?<![\d.,:])\d{1,4}(?![\d.,:]*\d)")


def randmuster(seg, nr):
    """Muster einer Zeile am Seitenrand: die Zeile selbst und je Zahl eine Fassung, in der diese Zahl mit der Seite mitzaehlt
    ("Page 3 of 31" -> "Page #1 of 31"). Alle anderen Zahlen bleiben stehen (Betraege, Kapitelnummern). Leer = keine
    Kopfzeile (Ueberschrift, kaum Buchstaben)."""
    t = " ".join(s[5] for s in seg)
    if len(t) > 200 or sum(c.isalpha() for c in t) < 4 or KAPITELZEILE.match(t):
        return set()
    muster = {t}
    for m in list(ZAHL_IM_RAND.finditer(t))[:8]:
        davor = t[:m.start()].split()
        # "Exercise 3" zaehlt auch mit: nur nach einem Seitenwort oder in einer laengeren Zeile ist die Zahl eine Seitenzahl
        if len(davor) >= 3 or not davor or SEITENWORT.match(davor[-1]) or len(t[m.end():].split()) >= 3:
            muster.add(t[:m.start()] + "#%d" % (int(m.group(0)) - nr) + t[m.end():])
    return muster


SEITENWORT = re.compile(r"^(?:page|seite|p\.|s\.|pg\.?|blatt|folio|\||-|\u2013)$", re.I)
KAPITELZEILE = re.compile(r"^(?:chapter|kapitel|section|abschnitt|appendix|anhang|teil|part)\s+[\dA-Z]+\.?$", re.I)


def kopfzeilen(seiten):
    """Wiederkehrende Kopf- und Fusszeilen: dieselbe ganze Zeile am Seitenrand vieler Seiten."""
    if len(seiten) < 3:
        return set()
    zahl = Counter()
    for nr, (zeilen, hoehe) in enumerate(seiten):
        zahl.update({m for y, seg in zeilen[:3] + zeilen[-3:] if am_rand(y, hoehe) for m in randmuster(seg, nr)})
    # gegenueberliegende Seiten tragen oft verschiedene Zeilen: ab knapp einem Fuenftel der Seiten, mindestens 3
    noetig = max(3, 0.18 * len(seiten))
    return {k for k, n in zahl.items() if n >= noetig}


def seitenzahlen(seiten):
    """Abstaende (Zahl minus Seite) einzeln stehender Zahlen am Rand, die mitzaehlen: nur solche Zahlen sind Seitenzahlen."""
    zahl = Counter()
    for nr, (zeilen, hoehe) in enumerate(seiten):
        zahl.update({int(seg[0][5]) - nr for y, seg in zeilen[:3] + zeilen[-3:] if am_rand(y, hoehe) and len(seg) == 1 and re.fullmatch(r"\d{1,4}", seg[0][5])})
    return {d for d, n in zahl.items() if n >= 2 or d == 1}


def am_rand(y, hoehe):
    return y > 0.86 * hoehe or y < 0.14 * hoehe


def gleich_gross(block, g):
    """Gleiche Schriftgroesse: eine Fussnote geht nie im Fliesstext weiter."""
    return len(block) > 2 and abs(block[2] - g) <= 0.06 * max(g, 1)


def fortsetzung(offene, t):
    """Welcher durch eine Abbildung unterbrochene Absatz geht mit t weiter? Nur bei einem Trennstrich, dessen ganzes Wort das
    Dokument kennt und dessen zweiter Teil fuer sich kein Wort ist; sonst keiner (nie zwei Saetze zusammenfuegen)."""
    rest = re.match(r"[A-Za-z\u00c0-\u024f]+", t)
    if not rest or LISTENKOPF.match(t):
        return None
    hinten = rest.group(0).lower()
    treffer = [i for i, vor in offene if (m := WORT_BINDESTRICH.search(ende(vor))) and VOKABEL[m.group(1).split("-")[-1].lower() + hinten] and not VOKABEL[hinten]]
    return treffer[0] if len(treffer) == 1 else None


TABELLENTITEL = re.compile(r"^(?:Table|Tabelle)\s*[\dA-Z]", re.I)


def tabellentitel(bloecke):
    """Tabellentitel ihrer Tabelle zuordnen. Ob Titel ueber oder unter den Tabellen stehen, entscheidet das ganze Dokument."""
    def tab(i):
        return 0 <= i < len(bloecke) and bloecke[i][1] in ("spalten", "tab1", "tab")

    def folgt(i):  # Tabelle beginnt nach hoechstens zwei kurzen Zwischenzeilen (Spaltenkoepfe)
        for j in range(i + 1, i + 4):
            if tab(j):
                return j
            if j >= len(bloecke) or len(bloecke[j][0]) > 120 or BILDTITEL.match(bloecke[j][0]) or (bloecke[j][1] == "kopf" and (len(bloecke[j][0]) <= 40 or NUMMER.match(bloecke[j][0]))):
                return None
        return None

    titel = [i for i, b in enumerate(bloecke) if b[1] in ("", "kopf") and TABELLENTITEL.match(b[0]) and len(b[0]) < 600]
    drueber = sum(1 for i in titel if folgt(i) and not tab(i - 1))
    drunter = sum(1 for i in titel if tab(i - 1) and not folgt(i))
    for i in titel:
        j = folgt(i)
        if tab(i - 1) and (drunter > drueber or not j):
            bloecke[i][1] = "darunter"
        elif j and drueber >= drunter:
            bloecke[i][1] = "titel"
            for k in range(i + 1, j):
                bloecke[k][1] = "unter"


REGISTER = re.compile(r"[^\d\s][,.)]?\s\d{1,4}(?:\s?[-\u2013,]\s?\d{1,4})*(?:,)?$")


REGISTERTITEL = re.compile(r"^(?:(?:subject|general|author) )?(?:index|register|stichwortverzeichnis|sachregister|sachverzeichnis|stichwortregister)$", re.I)


def ist_register(zeilen):
    """Stichwortverzeichnis: die meisten Textstuecke der Seite enden mit Seitenzahlen, kaum eines mit einem Satzzeichen."""
    seg = [s[5] for _, z in zeilen for s in z]
    return len(seg) >= 40 and sum(1 for t in seg if REGISTER.search(ende(t))) >= 0.42 * len(seg) and sum(1 for t in seg if len(t) > 60) < 0.15 * len(seg)


SEITENZAHL = re.compile(r"^(?:[-\u2013\u2014|\s]*(?:page|seite|p\.)?\s*(?:\d{1,4}|[ivxlc]{1,7})(?:\s*(?:of|von|/)\s*\d{1,4})?[-\u2013\u2014|\s]*)$", re.I)


PROBE_SEITEN = 40


def pruefe_schrift(seiten):
    """Dokumente, fuer die dieser Auszug nicht taugt (Stichprobe: die ersten Seiten); wirft, dann gilt der andere."""
    probe = "".join(s[5] for z, _ in seiten[:PROBE_SEITEN] for _, seg in z for s in seg)
    if len(RTL.findall(probe)) > 0.1 * len(probe):
        raise ValueError("Schrift von rechts nach links")
    if sum(1 for c in probe if c == "\ufffd" or ord(c) < 32 or 0xE000 <= ord(c) < 0xF900) > 0.2 * len(probe):
        raise ValueError("Zeichen nicht lesbar")


def dokument(leser, muster=None, ist_anweisung=None, uhr=time.monotonic, ersatz=None):
    start = uhr()
    lese = Leser(leser)
    seiten, verborgen, urls, gelesen = [], 0, [], 0
    quer_je, striche_je = [], []
    schlicht, einfach = {}, 0  # Seiten ohne Aufbau: Nummer -> Absaetze
    zeichen = 0
    UHR.uhr = uhr
    for seite in leser.pages:
        if gelesen == PROBE_SEITEN:
            pruefe_schrift(seiten)  # frueh: sonst liest der andere Auszug nach der ganzen Zeit noch einmal alles
        if uhr() - start > ZEIT_S:
            break
        UHR.setze(SEITE_S)
        try:
            stuecke, rahmen = lese.seite(seite)
            gruppen = [stuecke] + list(lese.quer.values())
            fund = []
            for i, g in enumerate(gruppen):
                gruppen[i], n, u = verborgenes_weg(g, muster, ist_anweisung, lese.sichtbar)
                fund.append((n, u))
            zeilen = grundlinien(gruppen[0])
            quer = [grundlinien(g) for g in gruppen[1:] if sum(len(s[5]) for s in g) >= 12]
        except Frist:
            # nur diese Seite verliert ihren Aufbau: ihr Text kommt aus dem bisherigen Auszug (hoechstens zwei Seiten)
            einfach += 1
            if ersatz is None or einfach > 2:
                raise
            text, n, u = ersatz(seite)
            seiten.append(([], 1.0))
            striche_je.append([])
            quer_je.append([])
            schlicht[gelesen] = text
            zeichen += sum(len(t) for t in text)
            verborgen += n
            urls += u
            gelesen += 1
            continue
        except (RecursionError, MemoryError):
            raise
        except Exception:  # noqa: BLE001 - eine unlesbare Seite kostet nicht das Dokument
            seiten.append(([], 1.0))
            striche_je.append([])
            quer_je.append([])
            gelesen += 1
            continue
        for n, u in fund:
            verborgen += n
            urls += u
        quer_je.append(quer)
        striche_je.append(lese.striche)
        zeichen += sum(len(s[5]) for s in gruppen[0])
        seiten.append((zeilen, rahmen[3] or 1.0))
        gelesen += 1
    if zeichen == 0:
        raise ValueError("kein Text mit Lage")
    pruefe_schrift(seiten)
    koerper = groesse([s for z, _ in seiten for _, seg in z for s in seg])
    VOKABEL.clear()
    for z, _ in seiten:
        for _, seg in z:
            for s in seg:
                w = re.findall(r"[a-z\u00c0-\u024f]+(?:-[a-z\u00c0-\u024f]+)*", s[5].lower())
                # Wortteile am Zeilenrand sind keine Belege fuer ein ganzes Wort
                VOKABEL.update(w[1:-1] if s[5].endswith("-") else w[1:])
    kf = kopfzeilen(seiten)
    zaehlt = seitenzahlen(seiten)
    gezeigt = set()
    titel, titel_g = None, 0.0
    im_register = False  # die Seite mit dem Titel des Stichwortverzeichnisses ist erreicht
    offen = []  # letzte Absaetze ohne Satzende
    bloecke = []  # [text, art] art: "" | "kopf" | "tab"
    for nr, (zeilen, hoehe) in enumerate(seiten):
        if uhr() - start > ZEIT_ENDE_S:
            gelesen = nr
            break
        UHR.setze(SEITE_S)
        for t in schlicht.get(nr, []):
            bloecke.append([t, ""])
        rein = []
        for z, (y, seg) in enumerate(zeilen):
            if am_rand(y, hoehe):
                if len(seg) == 1 and (y < 0.1 * hoehe or y > 0.92 * hoehe) and len(seg[0][5]) < 40 and SEITENZAHL.match(seg[0][5]) and (not seg[0][5].isdigit() or int(seg[0][5]) - nr in zaehlt):
                    continue
                m = randmuster(seg, nr) & kf if z < 3 or z >= len(zeilen) - 3 else None
                if m:
                    if m & gezeigt:
                        continue
                    gezeigt |= m  # beim ersten Mal bleibt die Zeile stehen
            rein.append([y, seg])
        erster = True
        im_register = im_register or (nr >= 0.5 * len(seiten) and any(REGISTERTITEL.match(x[5]) for _, seg in rein for x in seg))
        register = im_register and ist_register(rein)
        von = len(bloecke)
        try:
            spalten = ordne(rein, koerper)
        except Frist:
            spalten = [rein]  # Zeilen von oben nach unten
        UHR.bis = float("inf")
        for spalte in spalten:
            for art, inhalt in tabellen(spalte, koerper, striche_je[nr]):
                if art == "tab":
                    mit_kopf = len(inhalt) > 1 and sum(1 for t in inhalt[0] if t) >= 2 and not any(WERT.match(t) for t in inhalt[0])
                    for i, r in enumerate(inhalt):
                        if i and mit_kopf and r == inhalt[0]:
                            continue  # Spaltenkopf, den die Folgeseite wiederholt
                        t = " | ".join(r).strip()
                        bloecke.append([FUEHRPUNKTE.sub(" \u2026 ", t) if FUEHRPUNKTE.search(t) else t, "spalten" if i == 0 and mit_kopf else "tab" if i else "tab1"])
                    erster = False
                    continue
                for t, kopf, g in absaetze(inhalt, koerper):
                    if kopf and nr < 2 and g > 1.05 * titel_g and len(t) >= 6:  # groesste Ueberschrift der ersten Seiten
                        titel, titel_g = t, g
                    t = FUEHRPUNKTE.sub(" \u2026 ", t).strip() if FUEHRPUNKTE.search(t) else t
                    if len(t) < 2:
                        continue
                    vor = bloecke[-1] if bloecke else None
                    # Absatz laeuft ueber Spalten- oder Seitenwechsel weiter
                    if erster and vor and vor[1] == "" and not kopf and not LISTENKOPF.match(t) and not SATZENDE.search(ende(vor[0])) and (t[:1].islower() or vor[0].endswith("-")) and len(vor[0]) > 40 and gleich_gross(vor, g):
                        vor[0] = verbinde(vor[0], t)
                    else:
                        # Absatz, den eine Abbildung oder Tabelle unterbricht: an die offene Stelle davor
                        if not kopf and offen and t[:1].islower() and len(t) > 30 and (not vor or vor[1] != "" or SATZENDE.search(ende(vor[0])) or vor[0].endswith("-") or offen[-1] == len(bloecke) - 1):
                            k = fortsetzung([(i, bloecke[i][0]) for i in offen if i >= len(bloecke) - 150 and gleich_gross(bloecke[i], g)], t)
                            if k is not None:
                                bloecke[k][0] = verbinde(bloecke[k][0], t)
                                if SATZENDE.search(ende(t)):
                                    offen.remove(k)
                                erster = False
                                continue
                        bloecke.append([t, "kopf" if kopf else "", g])
                        if not kopf and len(t) > 60 and not SATZENDE.search(ende(t)) and not BILDTITEL.match(t):
                            offen = offen[-11:] + [len(bloecke) - 1]
                    erster = False
            erster = True
        if register:
            for b in bloecke[von:]:
                b[1] = "register"
        for lage in quer_je[nr]:  # Text in anderer Richtung: Randstempel, gedrehte Tabelle
            for art, inhalt in tabellen(lage, koerper, []):
                for t in ([" | ".join(r).strip() for r in inhalt] if art == "tab" else [a[0] for a in absaetze(inhalt, koerper)]):
                    if len(t) >= 2 and t not in gezeigt:
                        gezeigt.add(t)
                        bloecke.append([t, "tab" if art == "tab" else ""])
    if not bloecke:
        raise ValueError("kein Text mit Lage")
    tabellentitel(bloecke)
    return {"titel": titel, "bloecke": bloecke, "verborgen": verborgen, "urls": urls, "gelesen": gelesen}
