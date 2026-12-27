#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gx-webfetch: Sandkasten fuer Hilfsprozesse, die fremde Dateien und fremdes HTML lesen (Audit N4, S6, S8).

Drei Schichten, alle unumkehrbar und an Kindprozesse vererbt:
1. Speicher- und Dateigrenze (RLIMIT_AS, RLIMIT_FSIZE).
2. Netz: der strenge Filter aus netzsperre.py - socket() ganz gesperrt, auch AF_UNIX (kein D-Bus, kein lokaler Dienst).
3. Dateien (Landlock, Linux ab 5.13): lesen nur Programm, Bibliotheken und die genannten Pfade; schreiben nur in genannte Ordner.
Netz und Filter sind Pflicht (Ausnahme, Aufrufer verweigert); fehlt Landlock im Kernel, bleibt es bei den ersten beiden.

Als Vorspann fuer Programme (Poppler, Tesseract):
  python -I -B einsperren.py [--speicher MIB] [--datei MIB] [--lesen PFAD]... [--schreiben ORDNER]... -- /pfad/programm args...
Scheitert das Einsperren, startet das Programm nicht (Exit 97).
  python -I -B einsperren.py --selbsttest   -> eine JSON-Zeile: was ein eingesperrter Helfer noch darf (Soll: nichts davon)
"""
import ctypes
import os
import struct
import sys

_NR = {"erzeugen": 444, "regel": 445, "anwenden": 446}  # auf x86_64 und aarch64 gleich
_AUSFUEHREN, _SCHREIBEN, _LESEN, _ORDNER = 1 << 0, 1 << 1, 1 << 2, 1 << 3
_KUERZEN = 1 << 14
SYSTEM = ("/usr", "/lib", "/lib32", "/lib64", "/bin", "/proc", "/sys", "/var/cache/fontconfig",
          # aus /etc nur, was Lader, Schriften und Zeitzone brauchen: keine Konten, keine Rechnerkennung
          "/etc/ld.so.cache", "/etc/ld.so.conf", "/etc/ld.so.conf.d", "/etc/alternatives", "/etc/fonts", "/etc/localtime", "/etc/locale.alias")
GERAETE = ("/dev/null", "/dev/zero", "/dev/random", "/dev/urandom")


def _libc():
    c = ctypes.CDLL(None, use_errno=True)
    c.syscall.restype = ctypes.c_long
    return c


def _rechte(abi):
    n = 13 if abi == 1 else 14 if abi == 2 else 15 if abi < 5 else 16
    return (1 << n) - 1


def landlock_stufe():
    """Fassung der Landlock-Schnittstelle, 0 ohne Landlock."""
    return max(0, _libc().syscall(ctypes.c_long(_NR["erzeugen"]), None, ctypes.c_size_t(0), ctypes.c_uint32(1)))


def dateien(lesen=(), schreiben=(), ausfuehren=False):
    """Dateizugriff begrenzen; True, wenn die Grenze gilt, False ohne Landlock. Fehlende Pfade fallen weg."""
    abi = landlock_stufe()
    if abi < 1:
        return False
    c = _libc()
    alle = _rechte(abi)
    # fs, ab Stufe 4 net (nichts erlaubt: bind/connect), ab Stufe 6 scoped (abstrakte Unix-Sockets, Signale nach draussen)
    attr = struct.pack("Q", alle) + (struct.pack("Q", 3) if abi >= 4 else b"") + (struct.pack("Q", 3) if abi >= 6 else b"")
    fd = c.syscall(ctypes.c_long(_NR["erzeugen"]), attr, ctypes.c_size_t(len(attr)), ctypes.c_uint32(0))
    if fd < 0:
        raise OSError(ctypes.get_errno(), "landlock: ruleset")
    try:
        nur_lesen = _LESEN | _ORDNER | (_AUSFUEHREN if ausfuehren else 0)
        regeln = [(p, nur_lesen) for p in (*SYSTEM, *lesen)] + [(p, _LESEN | _SCHREIBEN | _KUERZEN) for p in GERAETE]
        regeln += [(p, alle & ~_AUSFUEHREN) for p in schreiben]
        for pfad, recht in regeln:
            try:
                p = os.open(pfad, os.O_PATH | os.O_CLOEXEC)
            except OSError:
                continue
            try:
                if not os.path.isdir(pfad):
                    recht &= _AUSFUEHREN | _SCHREIBEN | _LESEN | _KUERZEN  # an Dateien sind nur Dateirechte zulaessig
                regel = struct.pack("=Qi", recht & alle, p)
                if c.syscall(ctypes.c_long(_NR["regel"]), ctypes.c_int(fd), ctypes.c_int(1), regel, ctypes.c_uint32(0)) != 0:
                    raise OSError(ctypes.get_errno(), "landlock: " + pfad)
            finally:
                os.close(p)
        if c.prctl(38, 1, 0, 0, 0) != 0:  # PR_SET_NO_NEW_PRIVS
            raise OSError(ctypes.get_errno(), "landlock: no_new_privs")
        if c.syscall(ctypes.c_long(_NR["anwenden"]), ctypes.c_int(fd), ctypes.c_uint32(0)) != 0:
            raise OSError(ctypes.get_errno(), "landlock: anwenden")
    finally:
        os.close(fd)
    return True


def python_pfade():
    """Was dieser Interpreter zum Importieren braucht: seine Ordner und der Ordner des Plugins (Muster, Listen)."""
    hier = os.path.dirname(os.path.abspath(__file__))
    return [p for p in {sys.prefix, sys.base_prefix, sys.exec_prefix, os.path.dirname(os.path.realpath(sys.executable)),
                        os.path.dirname(hier), *sys.path} if p and p != "/"]


def ohne_abbild():
    """Kein Speicherabbild auf der Platte, wenn der Prozess abstuerzt (Audit 3, D7); ein exec setzt nur die Grenze fort."""
    import resource

    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if verlangt():
        _libc().prctl(4, 0, 0, 0, 0)  # PR_SET_DUMPABLE: auch kein Abbild ueber einen Kernhelfer


def verlangt():
    """Dateisperre fuer Python-Helfer: index.js verlangt sie bei jedem Start (GX_WEBFETCH_SANDKASTEN=1). Ohne die Vorgabe
    (Helfer von Hand oder von Abnahmetests gestartet, deren Attrappen Protokolle schreiben) gelten Speicher und Netz."""
    return os.environ.get("GX_WEBFETCH_SANDKASTEN") == "1"


def helfer(mib, lesen=()):
    """Python-Helfer einsperren, bevor er Fremdes liest: Speicher, Netz, Dateien. Wirft, wenn die Netzsperre scheitert."""
    import grenzen
    import netzsperre

    ohne_abbild()
    grenzen.speicher(mib)
    netzsperre.sperren(streng=True)
    return dateien([*python_pfade(), *lesen]) if verlangt() else False


def selbsttest():
    """Sperrt sich ein wie ein Helfer und versucht, was ein uebernommener Parser versuchen wuerde -> {"files": bool, "possible": [...]}."""
    import socket
    import tempfile

    heim = os.path.expanduser("~")
    ablage = tempfile.gettempdir()
    versuche = {
        "open an internet connection": lambda: socket.socket(socket.AF_INET),
        "open an IPv6 connection": lambda: socket.socket(socket.AF_INET6),
        "talk to a local service": lambda: socket.socket(socket.AF_UNIX),
        "list the home directory": lambda: os.listdir(heim),
        "write a temporary file": lambda: tempfile.TemporaryFile(dir=ablage),
        "start a program": lambda: os.posix_spawn("/bin/true", ["true"], {}),
    }
    gesperrt = helfer(1024)
    offen = []
    for name, versuch in versuche.items():
        try:
            versuch()
            offen.append(name)
        except OSError:
            pass
    return {"files": gesperrt, "possible": offen}


def main(argv):
    if argv == ["--selbsttest"]:
        import json

        print(json.dumps(selbsttest()))
        return
    lesen, schreiben, mib, datei = [], [], None, None
    i = 0
    while i < len(argv) and argv[i] != "--":
        name, wert = argv[i], argv[i + 1]
        if name == "--lesen":
            lesen.append(wert)
        elif name == "--schreiben":
            schreiben.append(wert)
        elif name == "--speicher":
            mib = int(wert)
        elif name == "--datei":
            datei = int(wert)
        else:
            raise ValueError("unbekannt: " + name)
        i += 2
    befehl = argv[i + 1:]
    if not befehl or not os.path.isabs(befehl[0]):
        raise ValueError("programm fehlt (absoluter Pfad)")
    import resource

    import grenzen
    import netzsperre

    if mib:
        grenzen.speicher(mib)
    if datei:
        resource.setrlimit(resource.RLIMIT_FSIZE, (datei << 20, datei << 20))
    ohne_abbild()
    netzsperre.sperren(streng=True)
    dateien(lesen, schreiben, ausfuehren=True)
    os.execv(befehl[0], befehl)


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I hat den Skriptordner nicht im Pfad
    try:
        main(sys.argv[1:])
    except Exception as e:  # noqa: BLE001
        print("einsperren: %s" % e, file=sys.stderr)
        sys.exit(97)
