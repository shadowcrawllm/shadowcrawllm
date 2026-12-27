#!/usr/bin/env python3
"""Score result files against the reference facts and print a Markdown table.

    python3 bench/score.py [bench/results]

Per arm: pages answered (ok), reference facts found verbatim in the tool's text, median tokens (chars / 4, the same
counter for every tool), median time. A fact counts when its verbatim snippet appears in the text after Unicode and
whitespace normalization and with Markdown markup removed. This measures whether the information reached the model,
not whether a model answers correctly with it; short snippets ("Free", "LTS") can also match elsewhere on the page.
"""
import json, os, re, statistics, sys, unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
RES = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "results")
cases = {}
for f in ("pages.json", "sites.json"):
    for c in json.load(open(os.path.join(HERE, "cases", f), encoding="utf-8")):
        cases[c["id"]] = c

def norm(t):
    t = unicodedata.normalize("NFKC", t or "").lower()
    t = re.sub(r"[*_`#>\[\]|]", " ", t)
    return re.sub(r"\s+", " ", t).strip()

rows = []
for name in sorted(os.listdir(RES)):
    if not name.endswith(".json"):
        continue
    d = json.load(open(os.path.join(RES, name), encoding="utf-8"))
    rs = [r for r in d["rows"] if r["id"] in cases]
    if not rs:
        continue
    kind = "site" if rs[0]["id"].startswith("c-") else "page"
    found = total = 0
    for r in rs:
        facts = cases[r["id"]]["facts"]
        text = norm(r.get("text", "")) if r.get("ok") else ""
        found += sum(norm(f["verbatim"]) in text for f in facts)
        total += len(facts)
    toks = [len(r.get("text", "")) / 4 for r in rs if r.get("ok")]
    ms = [r["ms"] for r in rs if r.get("ok")]
    rows.append((kind, d["arm"], sum(bool(r.get("ok")) for r in rs), len(rs), found, total,
                 round(statistics.median(toks)) if toks else 0, round(statistics.median(ms) / 1000, 1) if ms else 0))

for kind, title in (("page", "Single pages (30 public pages)"), ("site", "Whole sites with a question (4 public sites)")):
    sel = [r for r in rows if r[0] == kind]
    if not sel:
        continue
    print(f"\n### {title}\n")
    print("| Arm | Answered | Facts in text | Tokens (median) | Time (median) |")
    print("|---|---|---|---|---|")
    for _, arm, ok, n, found, total, tok, sec in sorted(sel, key=lambda r: (-r[4], r[6])):
        print(f"| {arm} | {ok}/{n} | {found}/{total} | {tok:,} | {sec} s |")
