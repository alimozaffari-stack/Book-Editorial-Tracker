"""Read back explicitly selected packaged runs into a fresh audit directory."""
import csv
import json
import logging
from pathlib import Path
import sys

root, output = map(Path, sys.argv[1:3])
names = sys.argv[3:]
if not root.is_absolute() or not root.is_dir() or not output.is_absolute() or not names:
    raise ValueError("Supply absolute evidence and fresh audit paths, then run directory names")
if len(set(names)) != len(names) or any(Path(n).name != n or n in (".", "..") for n in names):
    raise ValueError("Ambiguous run selection")
output.mkdir()
logging.basicConfig(filename=output / "audit.log", level=logging.INFO)
logging.info("input=%s output=%s", root, output)
limit = 25 * 1024 * 1024
cases = {"below": (49, 99, 5000), "full": (50, 100, 6000),
         "near": (50, 100, 20000), "exact": (50, 100, 20000),
         "control": (50, 100, 20000), "bytes": (50, 100, 20000),
         "records": (50, 101, 6000), "chapters": (51, 100, 6000)}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def readback(name, row):
    folder = root / name
    case = name.split("-")[-1]
    count, rounds, events = cases[case]
    seed = (folder / "seed.json").read_bytes()
    raw = (folder / "book" / "Synthetic.betp.json").read_bytes()
    baseline, current = json.loads(seed), json.loads(raw)
    times = json.loads((folder / "timings.json").read_bytes())
    row.update(times)
    row.update(seedBytes=len(seed), projectBytes=len(raw), chapters=count, rounds=rounds, events=events)
    require(len(baseline["activity"]) == events and len(baseline["chapters"]) == count
            and all(len(c["submissions"]) == rounds for c in baseline["chapters"]), "seed counts")
    offsets = {"near": -65536, "bytes": 1, "exact": 0, "control": 0}
    if case in offsets:
        require(len(seed) == limit + offsets[case], "seed size")
    log = (folder / "acceptance.log").read_text(encoding="utf8")
    if case in ("bytes", "records", "chapters"):
        require(seed == raw and "refuseOpen" in times and "failures=0" in log, "open refusal")
        return "refused open"
    if case in ("exact", "control"):
        require(seed == raw and "refuseSave" in times, "write refusal")
    else:
        require(current["projectRevision"] == 1 and current["chapters"] == baseline["chapters"]
                and current["activity"][1:] == baseline["activity"], "edit history or chapters")
        if case == "below":
            require((folder / "prior.betp.json").read_bytes() == seed, "prior copy")
    backup = (folder / "backup.json").read_bytes()
    row["backupBytes"] = len(backup)
    b = json.loads(backup)
    require(b["version"] == 2 and b["project"] == current["project"]
            and b["collections"] == dict(chapters=current["chapters"], users=[], auditEvents=current["activity"]),
            "backup payload")
    candidate = dict(current, projectRevision=0, savedBy=b["exportedBy"], savedAt=b["exportedAt"])
    size = len((json.dumps(candidate, indent=2, ensure_ascii=False) + "\n").encode())
    row["candidateBytes"] = size
    copy = folder / "restored.betp.json"
    if not copy.exists() and "refuseRestore" in times and size > limit:
        return "restore refused"
    row["restoredBytes"] = copy.stat().st_size
    require(row["restoredBytes"] <= limit and "failures=0" in log
            and json.loads(copy.read_bytes()) == candidate, "restore payload")
    return "restored"


rows, discrepancies = [], []
for name in names:
    record = dict(run=name)
    try:
        record["result"] = readback(name, record)
    except Exception as exc:
        record["result"] = "unverified"
        logging.exception(name)
        discrepancies.append(f"- {name} could not be verified. {exc}")
    if record["result"] == "restore refused":
        discrepancies.append(f"- {name} preserved the original but produced no copy. "
                             f"Reconstructed project exceeds 25 MiB by {record['candidateBytes'] - limit} bytes.")
    logging.info("%s", record)
    rows.append(record)
with (output / "capacity.csv").open("x", encoding="utf8", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=list(dict.fromkeys(key for row in rows for key in row)))
    writer.writeheader()
    writer.writerows(rows)
missing = sum(r["result"] == "unverified" for r in rows)
summary = (f"Processed {len(rows)}, matched {len(rows)-missing}, unmatched {missing}, "
           f"ambiguous 0, failures {len(discrepancies)}")
logging.info(summary)
with (output / "discrepancies.md").open("x", encoding="utf8") as report:
    print("# Capacity readback", "", summary, "", *discrepancies, sep="\n", file=report)
print(summary)
sys.exit(int(bool(discrepancies)))
