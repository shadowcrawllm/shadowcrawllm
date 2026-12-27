#!/usr/bin/env python3
"""Blind judging for the blind set (no reference answers).

    python3 bench/blind/judge.py <results-dir> [--arms a,b,c] [--out judged.json]

Model: any OpenAI-compatible chat endpoint, from the environment:
  JUDGE_URL    e.g. http://127.0.0.1:8001/v1   (required)
  JUDGE_MODEL  model name                       (required)
  JUDGE_KEY_FILE  optional file holding an API key (read here, never printed), or JUDGE_KEY in the environment

Step 1, per case and arm: the model answers the question ONLY from that tool's text (text cut at 120,000 characters)
or says NOT FOUND. Step 2, per case and pair of arms: the model compares the two answers without knowing the tools,
in both orders; a win counts only when both orders agree, otherwise it is a tie. Output: per-arm "not found" count,
pairwise wins:ties:losses, median tokens of the tool text (characters / 4).
"""
import itertools, json, os, re, statistics, sys, urllib.request

args = sys.argv[1:]
if not args:
    sys.exit(__doc__)
RES = args[0]
def opt(k, d=None):
    return args[args.index("--" + k) + 1] if "--" + k in args else d
URL, MODEL = os.environ.get("JUDGE_URL"), os.environ.get("JUDGE_MODEL")
if not URL or not MODEL:
    sys.exit("set JUDGE_URL and JUDGE_MODEL")
KEY = (open(os.environ["JUDGE_KEY_FILE"]).read().strip() if os.environ.get("JUDGE_KEY_FILE")
       else os.environ.get("JUDGE_KEY") or None)
HERE = os.path.dirname(os.path.abspath(__file__))
cases = {c["id"]: c for c in json.load(open(os.path.join(HERE, "cases.json"), encoding="utf-8"))}
arms = {}
for f in sorted(os.listdir(RES)):
    if f.endswith(".json") and f != "judged.json":
        d = json.load(open(os.path.join(RES, f), encoding="utf-8"))
        rows = {r["id"]: r for r in d.get("rows", []) if r["id"] in cases}
        if rows:
            arms[d.get("arm", f[:-5])] = rows
if opt("arms"):
    keep = opt("arms").split(",")
    arms = {a: r for a, r in arms.items() if a in keep}
OUT = opt("out", os.path.join(RES, "judged.json"))
state = json.load(open(OUT)) if os.path.exists(OUT) else {"answers": {}, "pairs": {}}

def chat(system, user, max_tokens=600):
    body = json.dumps({"model": MODEL, "temperature": 0, "max_tokens": max_tokens,
                       "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}).encode()
    h = {"content-type": "application/json", **({"authorization": "Bearer " + KEY} if KEY else {})}
    with urllib.request.urlopen(urllib.request.Request(URL.rstrip("/") + "/chat/completions", body, h), timeout=600) as r:
        return json.loads(r.read())["choices"][0]["message"]["content"].strip()

def save():
    json.dump(state, open(OUT, "w"), ensure_ascii=False, indent=1)

ANSWER = ("Answer the question using ONLY the text below, in the language of the question. Quote numbers and names as "
          "they appear. If the text does not contain the answer, reply exactly NOT FOUND.")
for cid, c in cases.items():
    for arm, rows in arms.items():
        k = arm + "|" + cid
        if k in state["answers"]:
            continue
        r = rows.get(cid)
        text = (r.get("text") or "")[:120000] if r and r.get("ok") else ""
        state["answers"][k] = "NOT FOUND" if not text.strip() else chat(ANSWER, f"Question: {c['question']}\n\nText:\n{text}")
        save()

JUDGE = ("Two answers to the same question about a web page. Which one answers the question better: more complete, "
         "more specific, nothing invented? Reply with exactly one letter: A, B, or T for a tie.")
def verdict(q, a, b):
    out = chat(JUDGE, f"Question: {q}\n\nAnswer A:\n{a}\n\nAnswer B:\n{b}", max_tokens=5).upper()
    m = re.search(r"\b([ABT])\b", out)
    return m.group(1) if m else "T"
for cid, c in cases.items():
    for x, y in itertools.combinations(sorted(arms), 2):
        k = f"{x}|{y}|{cid}"
        if k in state["pairs"]:
            continue
        ax, ay = state["answers"][x + "|" + cid], state["answers"][y + "|" + cid]
        if ax == ay:
            state["pairs"][k] = "T"
            continue
        v1, v2 = verdict(c["question"], ax, ay), verdict(c["question"], ay, ax)
        state["pairs"][k] = x if (v1, v2) == ("A", "B") else y if (v1, v2) == ("B", "A") else "T"
        save()

print("| Arm | not found | tokens (median) |\n|---|---|---|")
for arm, rows in sorted(arms.items()):
    nf = sum(state["answers"][arm + "|" + cid] == "NOT FOUND" for cid in cases)
    toks = [len(r.get("text", "")) / 4 for r in rows.values() if r.get("ok")]
    print(f"| {arm} | {nf}/{len(cases)} | {round(statistics.median(toks)) if toks else 0:,} |")
print("\n| Pair | wins : ties : losses (first arm) |\n|---|---|")
for x, y in itertools.combinations(sorted(arms), 2):
    vs = [state["pairs"][f"{x}|{y}|{cid}"] for cid in cases]
    print(f"| {x} vs {y} | {vs.count(x)} : {vs.count('T')} : {vs.count(y)} |")
