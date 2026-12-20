"""Reconstruit c/<clé>/files.json pour chaque parcours : la liste des fichiers que la web app télécharge pour le hors-ligne.
usage : python3 tools/build_index.py [clé ...]   (sans argument : tous les parcours)"""
import json, os, sys
from pathlib import Path
SITE = Path(os.environ.get("SITE", Path(__file__).resolve().parent.parent / "site"))
def build(key):
    d = SITE / "c" / key
    files = sorted(str(p.relative_to(SITE)).replace(os.sep, "/") for p in d.rglob("*") if p.is_file() and p.name != "files.json")
    json.dump({"bytes": sum((SITE / f).stat().st_size for f in files), "files": files}, open(d / "files.json", "w"), separators=(",", ":"))
    return len(files)
if __name__ == "__main__":
    keys = sys.argv[1:] or [c["key"] for c in json.load(open(SITE / "courses.json"))]
    for k in keys:
        print(k, build(k), "fichiers")
