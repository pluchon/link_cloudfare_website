"""Pack SDSS DR17 Legacy redshifts for the study's observable wedge. Python 3.14."""
import argparse
import csv
import io
from itertools import product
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


def ridge(p, neighbours):
    """Local principal-axis segment, quantized as two offsets in 1/10 Mpc/h."""
    if len(neighbours) < 10:
        return bytes(6)
    mean = [sum(axis)/len(neighbours) for axis in zip(*neighbours)]
    xx = xy = xz = yy = yz = zz = 0
    for a,b,c in neighbours:
        x,y,z = a-mean[0], b-mean[1], c-mean[2]
        xx += x*x
        xy += x*y
        xz += x*z
        yy += y*y
        yz += y*z
        zz += z*z

    # Power iteration of the covariance matrix. Skip near-isotropic regions.
    x,y,z = 1,1,1
    for _ in range(8):
        a,b,c = xx*x+xy*y+xz*z, xy*x+yy*y+yz*z, xz*x+yz*y+zz*z
        size = math.hypot(a,b,c)
        if size == 0:
            return bytes(6)
        x,y,z = a/size, b/size, c/size
    if size < .56*(xx+yy+zz):
        return bytes(6)
    axis = (x,y,z)
    offsets = [sum((q[i]-mean[i])*axis[i] for i in range(3)) for q in neighbours]
    ends = (max(-5, min(offsets)), min(5, max(offsets)))
    return struct.pack("6b", *(round(10*(mean[i]-p[i]+t*axis[i]))
                               for t in ends for i in range(3)))


def with_density(layers):
    """Append local density, using the full catalogue for both levels of detail."""
    points, cells = [], {}
    radius = 7
    for a, d, r in struct.iter_unpack("<HHH", b"".join(layers)):
        ra = math.radians((a/65535 - .5)*70)
        dec = math.radians(d/65535*12 - 4)
        distance_mpc = 150 + r/65535*150
        plane = distance_mpc*math.cos(dec)
        p = (plane*math.sin(ra), distance_mpc*math.sin(dec), -plane*math.cos(ra))
        cell = tuple(math.floor(x/radius) for x in p)
        cells.setdefault(cell, []).append(p)
        points.append((cell, p))

    density, segments = bytearray(), bytearray()
    overview = len(layers[0]) // 6
    for index, ((x, y, z), p) in enumerate(points):
        neighbours = []
        weight = 0
        for i,j,k in product(range(x-1,x+2), range(y-1,y+2), range(z-1,z+2)):
            for q in cells.get((i,j,k), ()):
                distance = math.dist(p, q)
                if distance >= radius:
                    continue
                weight += (1 - (distance/radius)**2)**2
                if index < overview:
                    neighbours.append(q)
        if index < overview:
            segments.extend(ridge(p, neighbours))
        density.append(min(255, round(255*math.log(max(1, weight))/math.log(60))))
    offset = 0
    for layer in layers:
        end = offset + len(layer)//6
        yield layer + density[offset:end] + (segments if not offset else b'')
        offset = end


def build(raw):
    points = list(select(raw))
    if not 26000 <= len(points) <= 32768:
        raise ValueError(f"Check survey completeness before replacing data: {len(points)}")
    # Systematic sampling within shuffled angular/radial bins retains relative densities.
    random.Random(17185).shuffle(points)
    points.sort(key=lambda p: (int(p[0]), int(p[2] / 5), int(p[1] / 2)))
    index = {int((i + .5) * len(points) / 4096) for i in range(4096)}
    OUTPUT.mkdir(exist_ok=True)
    layers = [pack(p for i, p in enumerate(points) if (i in index) == include)
              for include in (True, False)]
    for name, data in zip(("overview", "detail"), with_density(layers), strict=True):
        (OUTPUT / f"{name}.bin").write_bytes(data)
        print(name, len(data) // (13 if name == 'overview' else 7), "galaxies,", len(data), "bytes")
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
