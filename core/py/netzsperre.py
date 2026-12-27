# -*- coding: utf-8 -*-
"""gx-webfetch M19.1: Netzsperre im Kernel (seccomp) fuer Python-Hilfsprozesse.

sperren() setzt einen seccomp-Filter: socket()/socketpair() nur mit AF_UNIX, jede andere Adressfamilie (IPv4, IPv6,
Netlink, Packet, ...) und io_uring_setup enden mit EACCES; Systemaufrufe einer fremden Architektur und (x86_64) der
x32-ABI ebenso. Der Filter ist unumkehrbar, gilt fuer alle Threads des Prozesses (TSYNC, auch schon laufende) und
vererbt sich an Kindprozesse (auch an Programme, die per exec starten). Damit kann weder Python-Code noch nativer Code
(onnxruntime, tokenizers, lxml) noch ein Unterprozess eine Netzverbindung oeffnen. Restrisiko: AF_UNIX bleibt erlaubt;
ein lokaler Dienst mit offenem Unix-Socket (z. B. systemd-resolved) waere damit erreichbar - das schliesst sperren(streng=True)
(einsperren.py), normales getaddrinfo ueber DNS scheitert. Ohne Nebenwirkung importierbar; Rueckgabe "seccomp", sonst Ausnahme
(Aufrufer entscheidet fail-closed).
"""
import ctypes
import platform
import struct

_PR_SET_NO_NEW_PRIVS = 38
_LD_ABS_W = 0x20  # BPF_LD | BPF_W | BPF_ABS
_JEQ_K = 0x15  # BPF_JMP | BPF_JEQ | BPF_K
_JGE_K = 0x35  # BPF_JMP | BPF_JGE | BPF_K
_RET_K = 0x06  # BPF_RET | BPF_K
ALLOW = 0x7FFF0000
EACCES = 0x00050000 | 13
_AF_UNIX = 1
_X32_BIT = 0x40000000
# seccomp_data: nr @0, arch @4, args[0] (untere 32 Bit, little endian) @16
_ARCH = {
    "aarch64": (0xC00000B7, 198, 199, 425),  # AUDIT_ARCH_AARCH64, socket, socketpair, io_uring_setup
    "x86_64": (0xC000003E, 41, 53, 425),
}
_NR_SECCOMP = {"aarch64": 277, "x86_64": 317}
_SECCOMP_SET_MODE_FILTER = 1
_SECCOMP_FILTER_FLAG_TSYNC = 1  # auch schon laufende Threads des Prozesses


def _programm(maschine, streng=False):
    """BPF-Befehle als Liste von (code, jt, jf, k) fuer die Architektur `maschine`; streng: socket() auch fuer AF_UNIX gesperrt
    (Audit S8; socketpair bleibt, es erreicht nur den eigenen Prozess und seine Kinder)."""
    arch, nr_socket, nr_pair, nr_uring = _ARCH[maschine]
    p = [
        (_LD_ABS_W, 0, 0, 4),
        (_JEQ_K, 1, 0, arch),
        (_RET_K, 0, 0, EACCES),  # fremde Architektur (z. B. 32-Bit-Aufrufe): alles gesperrt
        (_LD_ABS_W, 0, 0, 0),
    ]
    if maschine == "x86_64":
        p += [(_JGE_K, 0, 1, _X32_BIT), (_RET_K, 0, 0, EACCES)]  # x32-ABI: nr | 0x40000000
    p += [
        (_JEQ_K, 0, 1, nr_uring),
        (_RET_K, 0, 0, EACCES),
        *([(_JEQ_K, 0, 1, nr_socket), (_RET_K, 0, 0, EACCES)] if streng else []),
        (_JEQ_K, 1, 0, nr_socket),
        (_JEQ_K, 0, 3, nr_pair),
        (_LD_ABS_W, 0, 0, 16),
        (_JEQ_K, 1, 0, _AF_UNIX),
        (_RET_K, 0, 0, EACCES),
        (_RET_K, 0, 0, ALLOW),
    ]
    return p


def pruefe_programm(befehle, arch, nr, arg0):
    """Kleiner BPF-Interpreter (nur die hier benutzten Befehle): Rueckgabewert des Filters fuer seccomp_data."""
    daten = {0: nr & 0xFFFFFFFF, 4: arch & 0xFFFFFFFF, 16: arg0 & 0xFFFFFFFF}
    a = 0
    pc = 0
    while 0 <= pc < len(befehle):
        code, jt, jf, k = befehle[pc]
        if code == _LD_ABS_W:
            a = daten.get(k, 0)
        elif code == _RET_K:
            return k
        elif code in (_JEQ_K, _JGE_K):
            wahr = a == k if code == _JEQ_K else a >= k
            pc += jt if wahr else jf
        else:
            raise ValueError("unbekannter BPF-Befehl %#x" % code)
        pc += 1
    raise ValueError("Programm endet ohne RET")


class _Prog(ctypes.Structure):
    _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]


def sperren(streng=False):
    """Filter setzen (streng: siehe _programm; Filter addieren sich); "seccomp" bei Erfolg, sonst OSError/RuntimeError."""
    maschine = platform.machine()
    if platform.system() != "Linux" or maschine not in _ARCH:
        raise RuntimeError("netzsperre: nicht unterstuetzt (%s %s)" % (platform.system(), maschine))
    befehle = _programm(maschine, streng)
    puffer = ctypes.create_string_buffer(b"".join(struct.pack("HBBI", *b) for b in befehle))
    prog = _Prog(len(befehle), ctypes.addressof(puffer))
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(_PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "netzsperre: PR_SET_NO_NEW_PRIVS")
    libc.syscall.restype = ctypes.c_long
    r = libc.syscall(ctypes.c_long(_NR_SECCOMP[maschine]), ctypes.c_long(_SECCOMP_SET_MODE_FILTER),
                     ctypes.c_long(_SECCOMP_FILTER_FLAG_TSYNC), ctypes.byref(prog))
    if r != 0:
        raise OSError(ctypes.get_errno(), "netzsperre: seccomp(SET_MODE_FILTER, TSYNC) = %d" % r)
    return "seccomp"
