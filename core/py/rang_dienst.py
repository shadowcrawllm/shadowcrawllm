#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gx-webfetch M19.1: Bedeutungssuche fuer den Frage-Modus, dauerhafter Prozess (vorher x10-Versuch M23).

Aufruf: <python> rang_dienst.py --ordner <modellOrdner> [--liste <json>] [--threads <n>] [--ohne-vorstufe] [--nachsort]

Reihenfolge (Datenschutz zuerst):
1. Netzsperre im Kernel (netzsperre.sperren: seccomp, nur AF_UNIX-Sockets, vererbt). Scheitert sie: Bereit-Satz mit
   e5 "netzsperre-fehlt", Ende (fail-closed).
2. Pruefung jeder Modelldatei gegen die Liste (Groesse und sha256) - vor dem Import schwerer Bibliotheken.
3. Import von numpy/onnxruntime/tokenizers und Laden der Modelle ausschliesslich aus dem lokalen Ordner.
Erste Zeile auf stdout: {"bereit", "netzsperre", "e5", "vorstufe"}; bei bereit false Exit 2. Danach je Zeile auf stdin
{"id", "frage", "passagen": [...], "vorstufe"?: n, "leeren"?: true} -> je Zeile {"id", "ok": true, "werte": [...]}
(Kosinus je Passage) oder {"id", "ok": false, "grund"}; Ende bei EOF.
Mit --nachsort (M22) laedt der Dienst zusaetzlich einen Cross-Encoder (Eintrag "nachsort" der Liste, sonst aus
py/modelle-nachsort.json; gleiche Pruefung); der
Bereit-Satz nennt dann "nachsort": "ok" | "modell-fehlt" | "modell-pruefsumme" | "dienst-fehler" (sonst "aus"), und
ein Auftrag mit "art": "nachsort" liefert je Passage die Relevanz des Paars (Frage, Passage) als Logit. Fehlt der
Cross-Encoder, bleibt die Bedeutungssuche bereit (kein Abbruch); Auftraege "nachsort" enden dann mit ok false.
"""
import argparse
import hashlib
import json
import os
import sys

# Keine Telemetrie-Ablage: onnxruntime legt sie schon beim Import unter ~/.cache/Microsoft an (Geraetekennung, Programm-
# pfad), disable_telemetry_events() kaeme zu spaet. Muss vor dem Import stehen.
os.environ["ORT_DISABLE_TELEMETRY"] = "1"

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HIER = os.path.dirname(os.path.abspath(__file__))
ZWISCHEN_MAX = 20000  # eingebettete Texte im LRU-Zwischenspeicher (~30 MB bei 384 float32)


def melde(satz):
    sys.stdout.write(json.dumps(satz) + "\n")
    sys.stdout.flush()


def sha256_datei(pfad):
    h = hashlib.sha256()
    with open(pfad, "rb") as f:
        for stueck in iter(lambda: f.read(1 << 20), b""):
            h.update(stueck)
    return h.hexdigest()


PFLICHT = {"e5": ("model_quantized.onnx", "tokenizer.json"), "vorstufe": ("model.safetensors", "tokenizer.json"),
           "nachsort": ("model_qint8_arm64.onnx", "tokenizer.json")}
NACHSORT_MAXLEN = 160  # Tokens je Paar (Frage + Passage); gemessen: 128 -> 160 +1..3 Fakten, 256 kaum mehr


def pruefe(ordner, modell, pflicht=()):
    """"ok" | "modell-fehlt" | "modell-pruefsumme" fuer ein Modell der Liste. Die Dateien, die der Dienst laedt
    (pflicht), muessen in der Liste stehen (sonst modell-pruefsumme) - geladen wird nur, was geprueft ist."""
    if not isinstance(modell, dict) or not modell.get("dateien"):
        return "modell-fehlt"
    basis = os.path.join(ordner, str(modell.get("ordner", "")))
    gelistet = {os.path.normpath(str(d.get("pfad", ""))) for d in modell["dateien"] if isinstance(d, dict)}
    for name in pflicht:
        if name not in gelistet:
            return "modell-fehlt" if not os.path.isfile(os.path.join(basis, name)) else "modell-pruefsumme"
    for d in modell["dateien"]:
        p = os.path.join(basis, str(d.get("pfad", "")))
        if not os.path.isfile(p):
            return "modell-fehlt"
    for d in modell["dateien"]:
        p = os.path.join(basis, str(d["pfad"]))
        try:
            if os.path.getsize(p) != int(d.get("bytes", -1)) or sha256_datei(p) != str(d.get("sha256", "")).lower():
                return "modell-pruefsumme"
        except OSError:
            return "modell-fehlt"
    return "ok"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ordner", required=True)
    ap.add_argument("--liste", default=os.path.join(HIER, "modelle.json"))
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--ohne-vorstufe", action="store_true")
    ap.add_argument("--nachsort", action="store_true")
    a = ap.parse_args()

    sys.path.insert(0, HIER)
    try:
        import grenzen
        import netzsperre
        grenzen.speicher(12288)  # Audit S11: Adressraum (Modelle eingeblendet, Speicherbereiche je Thread), nicht belegter Speicher
        sperre = netzsperre.sperren()
    except Exception:  # noqa: BLE001
        melde({"bereit": False, "netzsperre": None, "e5": "netzsperre-fehlt", "vorstufe": "aus"})
        return 2

    try:  # Audit S8: auch kein Unix-Socket, Dateien nur Programm und Modelle; ohne Landlock bleibt die Netzsperre
        import einsperren

        einsperren.ohne_abbild()
        netzsperre.sperren(streng=True)
        if einsperren.verlangt():
            einsperren.dateien([*einsperren.python_pfade(), a.ordner, a.liste])
    except ImportError:  # Kopie ohne einsperren.py: es bleibt bei der Netzsperre
        pass
    except Exception:  # noqa: BLE001 - die Sperre liess sich nicht setzen: nicht ohne sie weiterarbeiten
        melde({"bereit": False, "netzsperre": sperre, "e5": "dateisperre-fehlt", "vorstufe": "aus"})
        return 2

    try:
        with open(a.liste, encoding="utf-8") as f:
            modelle = json.load(f).get("modelle", {})
    except Exception:  # noqa: BLE001
        modelle = {}
    e5 = pruefe(a.ordner, modelle.get("e5"), PFLICHT["e5"])
    vorstufe = "aus" if a.ohne_vorstufe else pruefe(a.ordner, modelle.get("vorstufe"), PFLICHT["vorstufe"])
    if a.nachsort and "nachsort" not in modelle:
        # M22: der Cross-Encoder steht in einer eigenen Liste neben modelle.json (py/modelle-nachsort.json)
        try:
            with open(os.path.join(HIER, "modelle-nachsort.json"), encoding="utf-8") as f:
                ns_eintrag = json.load(f).get("modelle", {}).get("nachsort")
            if ns_eintrag:
                modelle = dict(modelle, nachsort=ns_eintrag)
        except Exception:  # noqa: BLE001
            pass
    nachsort = pruefe(a.ordner, modelle.get("nachsort"), PFLICHT["nachsort"]) if a.nachsort else "aus"
    if e5 != "ok":
        melde({"bereit": False, "netzsperre": sperre, "e5": e5, "vorstufe": vorstufe})
        return 2
    # onnxruntime (ab 1.2x) legt sonst unter $XDG_CACHE_HOME bzw. ~/.cache/Microsoft/DeveloperTools/.onnxruntime eine
    # Geraetekennung und eine Telemetrie-Datenbank an (Befund 21.12.2026). Ein nicht beschreibbarer Ort laesst es bei einer
    # Kennung im Arbeitsspeicher; die Netzsperre oben verhindert ohnehin jedes Senden.
    os.environ["XDG_CACHE_HOME"] = "/proc/self/kein-cache"
    try:
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer
    except Exception:  # noqa: BLE001
        melde({"bereit": False, "netzsperre": sperre, "e5": "abhaengigkeit-fehlt", "vorstufe": vorstufe})
        return 2
    # Audit C1: ausserhalb des Imports - ein Paketstand ohne diese Aufrufe ist kein fehlendes Paket. Senden kann der Dienst
    # auch ohne sie nicht (Netzsperre), schreiben auch nicht (XDG_CACHE_HOME oben).
    for aufruf, werte in (("disable_telemetry_events", ()), ("set_default_logger_severity", (3,))):  # 3: Warnung zur Kennung nicht ins Log
        try:
            getattr(ort, aufruf)(*werte)
        except Exception:  # noqa: BLE001
            pass
    e5_ordner = os.path.join(a.ordner, modelle["e5"]["ordner"])
    try:
        tk = Tokenizer.from_file(os.path.join(e5_ordner, "tokenizer.json"))
        tk.enable_truncation(128)
        tk.enable_padding()
        so = ort.SessionOptions()
        so.intra_op_num_threads = max(1, min(16, a.threads))
        sess = ort.InferenceSession(os.path.join(e5_ordner, "model_quantized.onnx"), so, providers=["CPUExecutionProvider"])
    except Exception:  # noqa: BLE001
        melde({"bereit": False, "netzsperre": sperre, "e5": "dienst-fehler", "vorstufe": vorstufe})
        return 2
    namen = [i.name for i in sess.get_inputs()]

    import threading
    import time
    from collections import OrderedDict

    zwischen = OrderedDict()  # Text -> Vektor, LRU; Folgefragen an dieselbe Seite betten nur die Frage neu ein

    def roh_einbetten(texte, bs=64):
        aus = []
        for i in range(0, len(texte), bs):
            enc = tk.encode_batch(texte[i:i + bs])
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            maske = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": maske}
            if "token_type_ids" in namen:
                feed["token_type_ids"] = np.zeros_like(ids)
            h = sess.run(None, feed)[0]
            v = (h * maske[..., None]).sum(1) / maske.sum(1, keepdims=True)
            aus.append(v / np.linalg.norm(v, axis=1, keepdims=True))
        return np.vstack(aus) if aus else np.zeros((0, 384))

    def einbetten(texte):
        if not texte:
            return np.zeros((0, 384))
        offen = [t for t in dict.fromkeys(texte) if t not in zwischen]
        if offen:
            for t, v in zip(offen, roh_einbetten(offen)):
                zwischen[t] = v
        for t in texte:
            zwischen.move_to_end(t)
        ergebnis = np.vstack([zwischen[t] for t in texte])  # erst lesen, dann kappen (Auftrag groesser als die Kappe)
        while len(zwischen) > ZWISCHEN_MAX:
            zwischen.popitem(last=False)
        return ergebnis

    # Vorstufe (potion-multilingual-128M, model2vec): statische Einbettung = Mittel der Token-Vektoren, ~1000x schneller
    # als e5; waehlt die besten `vorstufe` Passagen, nur die bewertet e5. Die Matrix wird direkt aus der geprueften
    # safetensors-Datei per mmap gelesen (keine abgeleitete Datei, kein Zusatzpaket); Laden im Hintergrund, bis dahin
    # arbeitet der Dienst ohne Vorstufe.
    m2v = None

    def m2v_laden():
        nonlocal m2v
        try:
            v_ordner = os.path.join(a.ordner, modelle["vorstufe"]["ordner"])
            datei = os.path.join(v_ordner, "model.safetensors")
            with open(datei, "rb") as f:
                n = int.from_bytes(f.read(8), "little")
                kopf = json.loads(f.read(n))
            name = next(k for k in kopf if k != "__metadata__")
            info = kopf[name]
            typ = {"F32": np.float32, "F16": np.float16}[info["dtype"]]
            matrix = np.memmap(datei, dtype=typ, mode="r", offset=8 + n + info["data_offsets"][0], shape=tuple(info["shape"]))
            mtk = Tokenizer.from_file(os.path.join(v_ordner, "tokenizer.json"))
            mtk.no_padding()
            mtk.no_truncation()
            m2v = (matrix, mtk)
        except Exception:  # noqa: BLE001
            m2v = None

    if vorstufe == "ok":
        threading.Thread(target=m2v_laden, daemon=True).start()

    m2v_zwischen = {}

    def m2v_einbetten(texte):
        matrix, mtk = m2v
        offen = [t for t in dict.fromkeys(texte) if t not in m2v_zwischen]
        for t, enc in zip(offen, mtk.encode_batch(offen, add_special_tokens=False) if offen else []):
            ids = [i for i in enc.ids[:512] if i < matrix.shape[0]]
            v = np.asarray(matrix[ids], dtype=np.float32).mean(0) if ids else np.zeros(matrix.shape[1], dtype=np.float32)
            m2v_zwischen[t] = v / (np.linalg.norm(v) or 1.0)
        if len(m2v_zwischen) > ZWISCHEN_MAX * 2:
            m2v_zwischen.clear()
            return m2v_einbetten(texte)
        return np.vstack([m2v_zwischen[t] for t in texte])

    # Nach einer Antwort mit Vorstufe die uebrigen Passagen im Hintergrund einbetten (Folgefragen an dieselbe Site dann
    # ohne neue Einbettung). Ein neuer Auftrag hat Vorrang: kleine Stapel, erst nach 1 s Ruhe.
    sperre_auftrag = threading.Lock()
    laeuft = threading.Event()
    fuell_liste = []
    zuletzt = [time.monotonic()]

    def fueller():
        while True:
            laeuft.wait()
            while fuell_liste:
                ruhe = time.monotonic() - zuletzt[0]
                if ruhe < 1.0:
                    time.sleep(1.0 - ruhe)
                    continue
                with sperre_auftrag:
                    stapel = [t for t in fuell_liste[:32] if t not in zwischen]
                    del fuell_liste[:32]
                    if stapel:
                        for t, v in zip(stapel, roh_einbetten(stapel)):
                            zwischen[t] = v
            laeuft.clear()

    threading.Thread(target=fueller, daemon=True).start()

    def nachfuellen(texte):
        fuell_liste[:] = [t for t in dict.fromkeys(texte) if t not in zwischen]
        laeuft.set()

    # M22: Cross-Encoder (nur aus dem geprueften lokalen Ordner); ein Fehler beim Laden schaltet nur ihn ab.
    ce = None
    if nachsort == "ok":
        try:
            c_ordner = os.path.join(a.ordner, modelle["nachsort"]["ordner"])
            ctk = Tokenizer.from_file(os.path.join(c_ordner, "tokenizer.json"))
            ctk.enable_truncation(NACHSORT_MAXLEN)
            ctk.enable_padding()
            csess = ort.InferenceSession(os.path.join(c_ordner, PFLICHT["nachsort"][0]), so, providers=["CPUExecutionProvider"])
            ce = (ctk, csess, [i.name for i in csess.get_inputs()])
        except Exception:  # noqa: BLE001
            nachsort = "dienst-fehler"

    def ce_werte(frage, passagen, bs=32):
        ctk, csess, cnamen = ce
        aus = []
        for i in range(0, len(passagen), bs):
            enc = ctk.encode_batch([(frage, p) for p in passagen[i:i + bs]])
            feed = {"input_ids": np.array([e.ids for e in enc], dtype=np.int64),
                    "attention_mask": np.array([e.attention_mask for e in enc], dtype=np.int64)}
            if "token_type_ids" in cnamen:
                feed["token_type_ids"] = np.array([e.type_ids for e in enc], dtype=np.int64)
            out = csess.run(None, feed)[0]
            aus.extend(float(x) for x in out.reshape(len(enc), -1)[:, -1])
        return aus

    melde({"bereit": True, "netzsperre": sperre, "e5": "ok", "vorstufe": vorstufe, "nachsort": nachsort})

    vb = {"frage": None, "werte": {}}  # frageVorbetten: Vorstufen-Werte der Stuecke der laufenden Frage
    for zeile in sys.stdin:
        antwort = {}
        sperre_auftrag.acquire()
        try:
            auftrag = json.loads(zeile)
            antwort["id"] = auftrag.get("id")
            if auftrag.get("leeren"):  # Messung: Zwischenspeicher leeren (neue Site bei warmem Modell)
                del fuell_liste[:]
                zwischen.clear()
                m2v_zwischen.clear()
            passagen = [str(p) for p in auftrag.get("passagen", [])]
            frage = str(auftrag.get("frage", ""))
            n_vor = int(auftrag.get("vorstufe") or 0)
            if auftrag.get("art") == "vorbetten":
                # Tempo 21.12. (frageVorbetten): waehrend des Crawls kommen die Stuecke jeder neuen Seite; der Dienst haelt je
                # Frage die Vorstufen-Werte aller bisherigen Stuecke und bettet von den aktuell besten n_vor die noch fehlenden
                # mit e5 in den Zwischenspeicher (hoechstens "max" je Auftrag, beste zuerst). Die spaetere Frage findet sie dort.
                # Antwort: werte = [Zahl der noch offenen Stuecke unter den besten n_vor].
                if auftrag.get("neu") or vb["frage"] != frage:
                    vb["frage"], vb["werte"] = frage, {}
                if m2v is None or not n_vor:
                    antwort.update({"ok": True, "werte": [0]})
                else:
                    neu = [p for p in dict.fromkeys(passagen) if p not in vb["werte"]]
                    if neu:
                        q2 = m2v_einbetten([frage])[0]
                        for p, w in zip(neu, m2v_einbetten(neu) @ q2):
                            vb["werte"][p] = float(w)
                    beste = sorted(vb["werte"], key=lambda p: -vb["werte"][p])[:n_vor]
                    fehlt = [p for p in beste if "passage: " + p not in zwischen]
                    n_max = max(1, min(256, int(auftrag.get("max") or 48)))
                    if fehlt:
                        einbetten(["passage: " + p for p in fehlt[:n_max]])  # Frage nicht im selben Stapel (Quantisierung je Stapel)
                    antwort.update({"ok": True, "werte": [max(0, len(fehlt) - n_max)]})
            elif auftrag.get("art") == "nachsort":
                if ce is None:
                    antwort.update({"ok": False, "grund": "nachsort-" + nachsort})
                else:
                    antwort.update({"ok": True, "werte": [round(x, 5) for x in ce_werte(frage, passagen)] if passagen else []})
            elif m2v is not None and n_vor and len(passagen) > n_vor:
                # nur die besten n_vor Passagen der Vorstufe mit e5; die uebrigen bekommen ihren Vorstufen-Wert minus 2
                # (immer unter jedem Kosinuswert von e5)
                grob = m2v_einbetten(passagen) @ m2v_einbetten([frage])[0]
                wahl = np.argsort(-grob)[:n_vor]
                werte = grob - 2.0
                q = einbetten(["query: " + frage])[0]
                werte[wahl] = einbetten(["passage: " + passagen[i] for i in wahl]) @ q
                antwort.update({"ok": True, "werte": [round(float(x), 5) for x in werte], "vorstufe": len(wahl)})
                nachfuellen(["passage: " + p for p in passagen])
            else:
                q = einbetten(["query: " + frage])[0]
                d = einbetten(["passage: " + p for p in passagen])
                antwort.update({"ok": True, "werte": [round(float(x), 5) for x in (d @ q)] if len(passagen) else []})
        except Exception as e:  # noqa: BLE001
            antwort.update({"ok": False, "grund": "%s: %s" % (type(e).__name__, e)})
        finally:
            zuletzt[0] = time.monotonic()
            sperre_auftrag.release()
        melde(antwort)
    return 0


if __name__ == "__main__":
    sys.exit(main())
