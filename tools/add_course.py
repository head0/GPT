"""Ajoute un parcours au site : photo aérienne en tuiles, relief, obstacles OpenStreetMap, index hors ligne.

Le plus simple (le parcours est cherché par son nom dans OpenStreetMap) :
    python3 tools/add_course.py --name "Golf de Reims" --country fr
Options :
    --key reims                  identifiant court (défaut : dérivé du nom)
    --label "Reims"              nom affiché dans l'app (défaut : --name)
    --osm relation/19247369      objet OSM du parcours, si la recherche par nom se trompe
    --lat 49.25 --lon 3.89       point de recherche, avec --regex "Reims" (nom OSM)
    --groups "France:F:9,Luxembourg:L:9"   sous-parcours : Nom:Préfixe:NbTrous (défaut : 18 trous)
Sources : fr = IGN (orthophotos + LiDAR HD MNT) ; lu = ortho Géoportail + MNT LiDAR 2024 (COG 50 cm) ;
          be = ortho SPW Wallonie, sans relief (pas d'accès direct aux données brutes pour l'instant).
Variables : SITE=<dossier du site>, SKIP_TILES=1 (garde les tuiles existantes), BE_DEM=1 (relief wallon point par point, très lent).
"""
import math, json, sys, time, io, os, struct, gzip, base64, re, urllib.request, urllib.parse
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from shapely.geometry import Polygon, Point, box, LineString, MultiPoint
from shapely.ops import unary_union, polygonize

import argparse
from pathlib import Path
SITE = str(Path(os.environ.get("SITE", Path(__file__).resolve().parent.parent / "site")))
ap = argparse.ArgumentParser(description="Ajoute un parcours de golf au site")
ap.add_argument("--name", required=True); ap.add_argument("--country", required=True, choices=["fr", "lu", "be"])
ap.add_argument("--key"); ap.add_argument("--label"); ap.add_argument("--osm", default="auto")
ap.add_argument("--lat", type=float); ap.add_argument("--lon", type=float); ap.add_argument("--regex"); ap.add_argument("--groups", default="")
A = ap.parse_args()
name = A.label or A.name; country = A.country; osmref = A.osm; groups_arg = A.groups
key = A.key or re.sub(r"[^a-z0-9]+", "-", re.sub(r"^golf (club )?(de |du |des |d')?", "", A.name.lower())).strip("-")
rx = A.regex or "."
ZD = 19; TS = 2048; SUB = TS // 256; ZT = ZD - int(math.log2(SUB))
MARGIN = 60; DEM_STEP = 8.0 if country == "be" else 2.0
Image.MAX_IMAGE_PIXELS = None
UA = {"User-Agent": "golf-planner/1.0 (usage personnel)"}
Image.MAX_IMAGE_PIXELS = None

def get(url, data=None, headers=None, tries=5, timeout=90):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={**UA, **(headers or {})})
            return urllib.request.urlopen(req, timeout=timeout).read()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(1.5 + 2.5 * i)

# ---------- 0. Localisation par nom ----------
clat, clon = A.lat, A.lon
if osmref == "auto" and clat is None:
    hits = json.loads(get("https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"q": A.name, "format": "json", "limit": 10})))
    hits = [h for h in hits if h.get("class") == "leisure" and h.get("type") == "golf_course" and h.get("osm_type") in ("way", "relation")]
    assert hits, f"Aucun parcours de golf nommé « {A.name} » dans OpenStreetMap : précise --osm ou --lat/--lon."
    osmref = f"{hits[0]['osm_type']}/{hits[0]['osm_id']}"
    print(" trouvé :", hits[0].get("display_name"), "->", osmref, flush=True)

# ---------- 1. OpenStreetMap ----------
def parse(b, nodes, ntags, ways, rels):
    root = ET.fromstring(b)
    for n in root.iter("node"):
        nodes[n.get("id")] = (float(n.get("lat")), float(n.get("lon")))
        if n.find("tag") is not None:
            ntags[n.get("id")] = {t.get("k"): t.get("v") for t in n.findall("tag")}
    for w in root.iter("way"):
        ways[w.get("id")] = ({t.get("k"): t.get("v") for t in w.findall("tag")}, [n.get("ref") for n in w.findall("nd")])
    for r in root.iter("relation"):
        rels[r.get("id")] = ({t.get("k"): t.get("v") for t in r.findall("tag")}, [(m.get("type"), m.get("ref"), m.get("role")) for m in r.findall("member")])

def fetch_map(w, s, e, n, store, depth=0):
    try:
        parse(get(f"https://api.openstreetmap.org/api/0.6/map?bbox={w:.5f},{s:.5f},{e:.5f},{n:.5f}", tries=2), *store)
    except Exception as ex:
        if depth >= 3:
            raise
        mx, my = (w + e) / 2, (s + n) / 2
        for q in ((w, s, mx, my), (mx, s, e, my), (w, my, mx, n), (mx, my, e, n)):
            fetch_map(*q, store, depth + 1)

cache = f"/tmp/osm2_{key}.json"
if os.path.exists(cache):
    nodes, ntags, ways, rels = json.load(open(cache))
    nodes = {k: (v if k == "__course" else tuple(v)) for k, v in nodes.items()}
else:
    nodes, ntags, ways, rels = {}, {}, {}, {}
    store = (nodes, ntags, ways, rels)
    if osmref == "auto":
        fetch_map(clon - 0.012, clat - 0.008, clon + 0.012, clat + 0.008, store)
        cand = [("way/" + i) for i, (t, c) in ways.items() if t.get("leisure") == "golf_course" and re.search(rx, t.get("name", ""), re.I)]
        cand += [("relation/" + i) for i, (t, m) in rels.items() if t.get("leisure") == "golf_course" and re.search(rx, t.get("name", ""), re.I)]
        assert cand, "parcours introuvable dans OSM autour du point"
        osmref = cand[-1]
    parse(get(f"https://api.openstreetmap.org/api/0.6/{osmref}/full"), *store)
    ty, oid = osmref.split("/")
    if ty == "way":
        pts = [nodes[r] for r in ways[oid][1] if r in nodes]
    else:
        pts = [nodes[r] for mt, ref, ro in rels[oid][1] if mt == "way" and ro != "inner" and ref in ways for r in ways[ref][1] if r in nodes]
    la = [p[0] for p in pts]; lo = [p[1] for p in pts]
    m = 0.0012
    fetch_map(min(lo) - m * 1.5, min(la) - m, max(lo) + m * 1.5, max(la) + m, store)
    nodes["__course"] = osmref
    json.dump([nodes, ntags, ways, rels], open(cache, "w"))
osmref = nodes.pop("__course")
ty, oid = osmref.split("/")
def wpts(wid): return [nodes[r] for r in ways[wid][1] if r in nodes]
if clat is None:
    _g = (wpts(oid) if ty == "way" else [nodes[r] for mt, ref, ro in rels[oid][1] if mt == "way" and ref in ways for r in ways[ref][1] if r in nodes])
    clat = sum(p[0] for p in _g) / len(_g); clon = sum(p[1] for p in _g) / len(_g)
KX = 111320 * math.cos(math.radians(clat)); KY = 110574
def xy(p): return ((p[1] - clon) * KX, (p[0] - clat) * KY)
if ty == "way":
    poly = Polygon([xy(p) for p in wpts(oid)])
else:
    lines = [LineString([xy(p) for p in wpts(ref)]) for mt, ref, ro in rels[oid][1] if mt == "way" and ro != "inner" and ref in ways and len(wpts(ref)) > 1]
    polys = list(polygonize(unary_union(lines)))
    poly = unary_union(polys) if polys else MultiPoint([c for l in lines for c in l.coords]).convex_hull
if not poly.is_valid:
    poly = poly.buffer(0)
zone = poly.buffer(MARGIN)
minx, miny, maxx, maxy = zone.bounds
S, N = clat + miny / KY, clat + maxy / KY
W, E = clon + minx / KX, clon + maxx / KX
print(key, osmref, "emprise", round(maxx - minx), "x", round(maxy - miny), "m, surface", round(poly.area / 1e4), "ha", flush=True)

def inside(p): return zone.contains(Point(xy(p)))
def r6(c): return [[round(a, 6), round(b, 6)] for a, b in c]
SUBS = []
for g in (groups_arg.split(",") if groups_arg else []):
    gname, gpre = g.split(":")[0], g.split(":")[1]
    for wid, (t, refs) in ways.items():
        if t.get("leisure") == "golf_course" and re.search(gname, t.get("name", ""), re.I) and len(wpts(wid)) > 3:
            SUBS.append((gname, gpre, Polygon([xy(p) for p in wpts(wid)]).buffer(0)))
print(" sous-parcours reconnus", [x[0] for x in SUBS], flush=True)
feat = {"green": [], "bunker": [], "water": [], "fairway": [], "tee": [], "holes": {}, "pins": []}
for wid, (t, refs) in ways.items():
    c = wpts(wid)
    if not c or not inside(c[0]):
        continue
    g = t.get("golf")
    kind = {"green": "green", "bunker": "bunker", "water_hazard": "water", "lateral_water_hazard": "water", "fairway": "fairway", "tee": "tee"}.get(g)
    if not kind and t.get("natural") == "water":
        kind = "water"
    if kind and len(c) >= 3:
        feat[kind].append(r6(c))
    if g == "hole" and t.get("ref"):
        ref = t["ref"]
        for gname, gpre, gpoly in SUBS:
            if gpoly.contains(Point(xy(c[len(c) // 2]))):
                ref = gpre + ref
        if ref in feat["holes"]:
            ref = ref + "b"
        feat["holes"][ref] = {"par": int(t["par"]) if (t.get("par") or "").isdigit() else None, "pts": r6(c), **({"name": t["name"]} if t.get("name") else {})}
for nid, t in ntags.items():
    if t.get("golf") == "pin" and nid in nodes and inside(nodes[nid]):
        feat["pins"].append([round(nodes[nid][0], 6), round(nodes[nid][1], 6)])
os.makedirs(f"{SITE}/c/{key}", exist_ok=True)
json.dump(feat, open(f"{SITE}/c/{key}/osm.json", "w"), separators=(",", ":"))
print(" osm", {k: len(v) for k, v in feat.items()}, flush=True)

cj = f"{SITE}/courses.json"
courses = json.load(open(cj)) if os.path.exists(cj) else []
prev = next((c for c in courses if c["key"] == key), None)

# ---------- 2. Photo aérienne ----------
def tile_xy(lat, lon, z):
    n = 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
def tile_ll(x, y, z):
    n = 2 ** z
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n)))), x / n * 360 - 180
def tile_url(z, x, y):
    if country == "fr":
        return ("https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS"
                f"&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg")
    return f"https://wmts1.geoportail.lu/opendata/wmts/ortho_latest/GLOBAL_WEBMERCATOR_4_V3/{z}/{x}/{y}.jpeg"
BG = (24, 36, 28)
if os.environ.get("SKIP_TILES") and (prev or os.environ.get("TILES_MIN")):
    tiles_meta = prev["tiles"] if prev else {"min": int(os.environ["TILES_MIN"]), "max": ZD, "size": TS}
else:
    x0, y0 = tile_xy(N, W, ZT); x1, y1 = tile_xy(S, E, ZT)
    big = []
    for ty_ in range(int(y0), int(y1) + 1):
        for tx in range(int(x0), int(x1) + 1):
            n_, w_ = tile_ll(tx, ty_, ZT); s_, e_ = tile_ll(tx + 1, ty_ + 1, ZT)
            a = xy((s_, w_)); b_ = xy((n_, e_))
            if zone.intersects(box(a[0], a[1], b_[0], b_[1])):
                big.append((tx, ty_))
    print(" tuiles détail", len(big), flush=True)
    def fetch_small(a):
        try:
            return Image.open(io.BytesIO(get(tile_url(*a), tries=3, timeout=40))).convert("RGB")
        except Exception:
            return None
    MR = 20037508.342789244
    def build_big(t):
        tx, ty_ = t
        out = f"{SITE}/c/{key}/t/{ZT}/{tx}/{ty_}.jpg"
        if os.path.exists(out):
            return
        if country == "be":
            n = 2 ** ZT; span = 2 * MR / n
            bb = (-MR + tx * span, MR - (ty_ + 1) * span, -MR + (tx + 1) * span, MR - ty_ * span)
            u = ("https://geoservices.wallonie.be/arcgis/rest/services/IMAGERIE/ORTHO_LAST/MapServer/export?"
                 + urllib.parse.urlencode({"bbox": ",".join(f"{v:.3f}" for v in bb), "bboxSR": 3857, "imageSR": 3857, "size": f"{TS},{TS}", "format": "jpg", "f": "image"}))
            im = Image.open(io.BytesIO(get(u, timeout=120))).convert("RGB")
        else:
            im = Image.new("RGB", (TS, TS), BG)
            jobs = [(ZD, tx * SUB + i, ty_ * SUB + j) for j in range(SUB) for i in range(SUB)]
            for (z, x, y), s in zip(jobs, map(fetch_small, jobs)):
                if s:
                    im.paste(s, ((x - tx * SUB) * 256, (y - ty_ * SUB) * 256))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        im.save(out, quality=74, optimize=True, progressive=True)
    with ThreadPoolExecutor(6 if country != "be" else 3) as ex:
        list(ex.map(build_big, big))
    level = set(big); z = ZT; minz = ZT
    while len(level) > 2 and z > ZT - 2:
        up = set((x // 2, y // 2) for x, y in level)
        for ux, uy in up:
            im = Image.new("RGB", (TS, TS), BG)
            for ddx in (0, 1):
                for ddy in (0, 1):
                    p = f"{SITE}/c/{key}/t/{z}/{ux*2+ddx}/{uy*2+ddy}.jpg"
                    if os.path.exists(p):
                        im.paste(Image.open(p).resize((TS // 2, TS // 2), Image.LANCZOS), (ddx * TS // 2, ddy * TS // 2))
            out = f"{SITE}/c/{key}/t/{z-1}/{ux}/{uy}.jpg"
            os.makedirs(os.path.dirname(out), exist_ok=True)
            im.save(out, quality=74, optimize=True, progressive=True)
        level = up; z -= 1; minz = z
    tiles_meta = {"min": minz + (ZD - ZT), "max": ZD, "size": TS}
    print(" pyramide jusqu'au niveau", minz, flush=True)

# ---------- 3. Relief ----------
dy = DEM_STEP / KY; dx = DEM_STEP / KX
ny = int((N - S) / dy) + 2; nx = int((E - W) / dx) + 2
NOD = 65535
grid = None; src = None
dem_cache = f"/tmp/dem2_{key}_{S:.6f}_{W:.6f}_{nx}x{ny}.json"   # le cache ne vaut que pour exactement la même grille
if os.path.exists(dem_cache):
    grid = json.load(open(dem_cache))
elif country == "fr":
    grid = [None] * (nx * ny)
    pts = [(S + j * dy, W + i * dx) for j in range(ny) for i in range(nx)]
    chunks = [(k, pts[k:k + 5000]) for k in range(0, len(pts), 5000)]
    def alt(ch, res):
        body = json.dumps({"lon": "|".join(f"{p[1]:.7f}" for p in ch), "lat": "|".join(f"{p[0]:.7f}" for p in ch), "resource": res, "zonly": "true"}).encode()
        return json.loads(get("https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json", data=body, headers={"Content-Type": "application/json"}))["elevations"]
    def job(c):
        k, ch = c
        zs = alt(ch, "ign_lidar_hd_mnt_mono_wld")
        bad = [i for i, v in enumerate(zs) if v is None or v < -500]
        if bad:
            for i, v in zip(bad, alt([ch[i] for i in bad], "ign_rge_alti_wld")):
                zs[i] = v
        return k, zs, len(bad)
    nbad = 0
    with ThreadPoolExecutor(4) as ex:
        for k, zs, b in ex.map(job, chunks):
            grid[k:k + len(zs)] = zs; nbad += b
    print("  relief : points hors LiDAR HD (repli RGE ALTI)", nbad, "/", len(pts), flush=True)
    json.dump(grid, open(dem_cache, "w"))
elif country == "lu":
    import numpy as np, rasterio
    from rasterio.windows import from_bounds
    from rasterio.enums import Resampling
    from pyproj import Transformer
    os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
    tr = Transformer.from_crs(4326, 2169, always_xy=True)
    LON, LAT = np.meshgrid(W + dx * np.arange(nx), S + dy * np.arange(ny))
    X, Y = tr.transform(LON, LAT)
    with rasterio.open("https://download.data.public.lu/resources/bd-l-lidar2024-releve-3d-du-territoire-luxembourgeois/20241223-093912/MNT_Lidar2024.tif") as ds:
        win = from_bounds(X.min() - 4, Y.min() - 4, X.max() + 4, Y.max() + 4, ds.transform).round_offsets().round_lengths()
        h, w = int(win.height / 2), int(win.width / 2)      # lecture à 1 m (moyenne des cellules de 50 cm)
        a = ds.read(1, window=win, out_shape=(h, w), resampling=Resampling.average).astype("float64")
        wt = ds.window_transform(win); rx_, ry_ = win.width * ds.res[0] / w, win.height * ds.res[1] / h
        nod = ds.nodata
    a[a == nod] = np.nan
    px = (X - wt.c) / rx_ - 0.5; py = (wt.f - Y) / ry_ - 0.5
    i0 = np.clip(np.floor(px).astype(int), 0, w - 2); j0 = np.clip(np.floor(py).astype(int), 0, h - 2)
    u = px - i0; v = py - j0
    zz = a[j0, i0] * (1 - u) * (1 - v) + a[j0, i0 + 1] * u * (1 - v) + a[j0 + 1, i0] * (1 - u) * v + a[j0 + 1, i0 + 1] * u * v
    grid = [None if math.isnan(x) else round(float(x), 2) for x in zz.ravel()]
    json.dump(grid, open(dem_cache, "w"))
elif country == "be" and os.environ.get("BE_DEM"):
    mask = unary_union([x[2] for x in SUBS]).buffer(45) if SUBS else zone
    grid = [None] * (nx * ny)
    todo = [(j, i) for j in range(ny) for i in range(nx) if mask.contains(Point(xy((S + j * dy, W + i * dx))))]
    print("  relief Wallonie : points à interroger", len(todo), flush=True)
    def ident(ji):
        j, i = ji; la, lo = S + j * dy, W + i * dx
        u = ("https://geoservices.wallonie.be/arcgis/rest/services/RELIEF/WALLONIE_MNT_2021_2022/MapServer/identify?"
             + urllib.parse.urlencode({"geometry": f"{lo:.7f},{la:.7f}", "geometryType": "esriGeometryPoint", "sr": 4326, "layers": "all", "tolerance": 0,
                                       "mapExtent": f"{lo-.0005},{la-.0005},{lo+.0005},{la+.0005}", "imageDisplay": "100,100,96", "returnGeometry": "false", "f": "json"}))
        try:
            r = json.loads(get(u, tries=3, timeout=30))["results"]
            return j, i, float(r[0]["attributes"]["Stretch.Pixel Value"]) if r else None
        except Exception:
            return j, i, None
    done = 0
    with ThreadPoolExecutor(6) as ex:
        for j, i, v in ex.map(ident, todo):
            grid[j * nx + i] = v; done += 1
            if done % 2000 == 0: print("   ", done, "/", len(todo), flush=True)
    json.dump(grid, open(dem_cache, "w"))
src = {"fr": "IGN LiDAR HD", "lu": "LiDAR 2024 (ACT, Luxembourg)", "be": "LiDAR Wallonie 2021-2022 (SPW)"}.get(country)

dem_meta = None
if grid:
    good = [v for v in grid if v is not None and v > -500]
    zmin = math.floor(min(good))
    vals = [NOD if (v is None or v < -500) else max(0, min(65534, round((v - zmin) * 100))) for v in grid]
    out = []
    for j in range(ny):
        p = 0
        for i in range(nx):
            v = vals[j * nx + i]; out.append((v - p) & 0xFFFF); p = v
    b64 = base64.b64encode(gzip.compress(struct.pack(f"<{len(out)}H", *out), 9))
    open(f"{SITE}/c/{key}/dem.txt", "wb").write(b64)
    dem_meta = {"s": S, "w": W, "dy": dy, "dx": dx, "nx": nx, "ny": ny, "zmin": zmin, "step": DEM_STEP, "src": src}
    print(" relief", nx, "x", ny, "sans donnée", sum(1 for v in vals if v == NOD), "taille", len(b64) // 1024, "Ko", flush=True)
else:
    print(" relief : aucun (source indisponible)", flush=True)

# ---------- 4. Index des parcours ----------
if groups_arg:
    groups = [{"g": g.split(":")[0], "ids": [g.split(":")[1] + str(i + 1) for i in range(int(g.split(":")[2]))]} for g in groups_arg.split(",")]
elif prev:
    groups = prev["groups"]
else:
    groups = [{"g": "", "ids": [str(i + 1) for i in range(18)]}]
import fcntl
lock = open(f"/tmp/courses_{os.getuid()}.lock", "w"); fcntl.flock(lock, fcntl.LOCK_EX)
courses = json.load(open(cj)) if os.path.exists(cj) else []
courses = [c for c in courses if c["key"] != key]
courses.append({"key": key, "name": name, "country": country, "bounds": {"s": S, "w": W, "n": N, "e": E}, "tiles": tiles_meta, "dem": dem_meta, "groups": groups,
                "osm": {**{k: len(feat[k]) for k in ("green", "fairway", "bunker", "water", "tee")}, "holes": len(feat["holes"])}})
json.dump(courses, open(cj, "w"), indent=1, ensure_ascii=False)
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_index
build_index.build(key)
tot = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(f"{SITE}/c/{key}") for f in fs)
nf = sum(len(fs) for _, _, fs in os.walk(f"{SITE}/c/{key}"))
print(key, "OK :", nf, "fichiers,", round(tot / 1e6, 1), "Mo", flush=True)
