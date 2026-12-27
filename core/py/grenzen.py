# -*- coding: utf-8 -*-
"""See docs/."""


def speicher(mib):
    """Adressraum auf mib MiB begrenzen (nie anheben); True, wenn die Grenze gilt."""
    try:
        import resource

        soll = int(mib) * 1024 * 1024
        weich, hart = resource.getrlimit(resource.RLIMIT_AS)
        if hart != resource.RLIM_INFINITY:
            soll = min(soll, hart)
        if weich == resource.RLIM_INFINITY or weich > soll:
            resource.setrlimit(resource.RLIMIT_AS, (soll, soll))
        return True
    except Exception:  # noqa: BLE001
        return False
