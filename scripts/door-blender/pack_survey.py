"""Pack SDSS DR17 Legacy redshifts for the study's observable wedge. Python 3.14."""
import argparse
import csv
import io
import math
from pathlib import Path
import random
import struct
from urllib.parse import urlencode
from urllib.request import urlopen

SQL = "SELECT specObjID,bestObjID,ra,dec,z,zWarning FROM SpecObj WHERE class='GALAXY' AND survey='sdss' AND programname='legacy' AND zWarning=0 AND ra BETWEEN 150 AND 220 AND dec BETWEEN -4 AND 8 AND z BETWEEN 0.049 AND 0.105"
URL = "https://skyserver.sdss.org/dr17/SkyServerWS/SearchTools/SqlSearch?" + urlencode({"cmd": SQL, "format": "csv"})
OUTPUT = Path(__file__).resolve().parents[2] / "src" / "features" / "door" / "cosmos" / "survey"


def distance(z):
    """Flat LCDM radial comoving distance in h^-1 Mpc, midpoint quadrature."""
    step = z / 64
    return 2997.92458 * step * sum(
        1 / math.sqrt(.27 * (1 + (i + .5) * step) ** 3 + .73) for i in range(64)
    )


def select(raw):
    rows = csv.DictReader(line for line in io.StringIO(raw) if not line.startswith("#"))
    seen = set()
    for row in sorted(rows, key=lambda r: int(r['specObjID'])):
        obj = int(row["bestObjID"])
        if obj <= 0 or obj in seen or row["zWarning"] != "0":
            continue
        ra, dec, z = (float(row[field]) for field in ("ra", "dec", "z"))
        if not (150 <= ra <= 220 and -4 <= dec <= 8 and .049 <= z <= .105):
            continue
        radius = distance(z)
        if 150 <= radius <= 300:
            seen.add(obj)
            yield ra, dec, radius


def pack(points):
    return b"".join(struct.pack("<HHH", round((ra-150)*65535/70),
        round((dec+4)*65535/12), round((r-150)*65535/150)) for ra, dec, r in points)


def build(raw):
    points = list(select(raw))
    if not 26000 <= len(points) <= 32768:
        raise ValueError(f"Check survey completeness before replacing data: {len(points)}")
    # Systematic sampling within shuffled angular/radial bins retains relative densities.
    random.Random(17185).shuffle(points)
    points.sort(key=lambda p: (int(p[0]), int(p[2] / 5), int(p[1] / 2)))
    index = {int((i + .5) * len(points) / 4096) for i in range(4096)}
    OUTPUT.mkdir(exist_ok=True)
    for name, include in [("overview", True), ("detail", False)]:
        data = pack(p for i, p in enumerate(points) if (i in index) == include)
        (OUTPUT / f"{name}.bin").write_bytes(data)
        print(name, len(data) // 6, "galaxies,", len(data), "bytes")
    print("Total", len(points), "range", min(p[2] for p in points), max(p[2] for p in points))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, help="Optional local SkyServer CSV")
    args = parser.parse_args()
    if args.csv:
        build(args.csv.read_text(encoding="utf-8-sig"))
    else:
        with urlopen(URL, timeout=90) as stream:
            build(stream.read().decode("utf-8-sig"))
