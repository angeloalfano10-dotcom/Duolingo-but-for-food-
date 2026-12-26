"""Every other ingredient and tool the recipes call for."""
from kit import *
from hero import chunk

FLAT = {}
def flat(name, hexa, rough=0.45, coat=0.0, metal=0.0):
    key = (hexa, rough, coat, metal)
    if key not in FLAT: FLAT[key] = material("c_" + name, hexa, rough, metal, coat=coat)
    return FLAT[key]

SKINS = {}
def peel(name, base, dark, lines=3, rough=0.35, coat=0.4, spots=0.006):
    if name not in SKINS: SKINS[name] = skin("p_" + name, base, dark, lines, rough, coat=coat, spots=spots)
    return SKINS[name]

def tube(path, radius, mat, seg=14, name="t", parent=None, cap=True):
    """A soft tube along a path, fat or thin as `radius(t)` says."""
    pts = [Vector(p) for p in path]
    def at(t):
        n = len(pts) - 1; i = min(n - 1, int(t * n)); u = t * n - i
        p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(n, i + 2)]
        return 0.5 * ((2 * p1) + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u ** 3)
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap"); rings = []; steps = 24
    side = Vector((0, 0, 1))
    for k in range(steps + 1):
        t = k / steps; p = at(t)
        d = (at(min(1, t + 0.02)) - at(max(0, t - 0.02))).normalized()
        a = d.orthogonal().normalized() if abs(d.dot(side)) > 0.99 else d.cross(side).normalized()
        c = d.cross(a)
        r = max(0.001, radius(t) if callable(radius) else radius)
        rings.append([bm.verts.new(p + (a * math.cos(j / seg * math.tau) + c * math.sin(j / seg * math.tau)) * r) for j in range(seg)])
    for k in range(steps):
        for j in range(seg):
            f = bm.faces.new((rings[k][j], rings[k][(j + 1) % seg], rings[k + 1][(j + 1) % seg], rings[k + 1][j]))
            for l, (u, v) in zip(f.loops, ((j, k), (j + 1, k), (j + 1, k + 1), (j, k + 1))): l[uv].uv = (u / seg, v / steps)
    if cap:
        for ring in (rings[0], rings[-1]):
            try: bm.faces.new(ring)
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj(name, bm, [mat], parent=parent)

def ball(at, r, mat, parent, squash=(1, 1, 1), bumps=0.0, freq=4.0, sub=4, name="b"):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r, calc_uvs=True)
    for v in bm.verts:
        v.co *= 1 + bumps * noise.noise(v.co * (freq / max(r, 0.01)) + Vector(at))
        v.co.x *= squash[0]; v.co.y *= squash[1]; v.co.z *= squash[2]
    o = obj(name, bm, [mat], parent=parent); o.location = at
    return o

def leaflet(at, length, width, mat, parent, yaw=0.0, tilt=0.0, cup=0.12, curl=0.1, frill=0.0):
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap"); n = 14; rows = []
    for i in range(n + 1):
        t = i / n; w = width * math.sin(math.pi * min(0.999, t * 0.93 + 0.035)) ** 0.8 * (1 + frill * math.sin(t * 41))
        rows.append([bm.verts.new((t * length, (j / 3 - 1) * w, cup * width * ((j / 3 - 1) ** 2) * 2 + curl * length * t * t + frill * width * math.sin(t * 29 + j) * 0.5)) for j in range(7)])
    for i in range(n):
        for j in range(6):
            f = bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uv].uv = (b / 6, a / n)
    o = obj("leaf", bm, [mat], parent=parent); o.location = at; o.rotation_euler = (0, -tilt, yaw)
    return o

def model(name, fn):
    root = group(name); fn(root); ASSETS[name] = root

STALK = flat("stalk", 0x6E8B3A, 0.55)
WOODY = flat("woody", 0x6B4A2B, 0.7)

# ---------- round things ----------
def round_thing(name, mat, r, h, shape=None, stem=True, leaf_=False, bumps=0.02, ridges=0, ridge=0.0, tail=False):
    def make(root):
        prof = shape or (lambda t: math.sin(math.pi * min(1, max(0.015, t * 0.97 + 0.015))) ** 0.55)
        pts = []
        for i in range(41):
            t = i / 40
            dimple = 0.09 * h * max(0, (t - 0.88) / 0.12) ** 2 if stem else 0
            pts.append((max(0.001, r * prof(t)), h * t - dimple))
        obj("body", lathe(pts, seg=64, bumps=bumps, freq=2.4 / r, mats=[mat], ridges=ridges, ridge_amp=ridge), [mat], parent=root)
        if stem: tube([(0, 0, h * 0.86), (0.01, 0, h * 0.98), (0.06 * r, 0.02, h + 0.14 * min(1, r * 2))], lambda t: 0.035 * min(1.4, r * 2) * (1 - 0.3 * t), WOODY, parent=root)
        if leaf_: leaflet((0.02, 0, h * 0.95), r * 1.1, r * 0.4, LEAF, root, yaw=0.7, tilt=0.35)
        if tail: tube([(0, 0, 0.02), (0.02, 0, -0.14 * r), (0.14 * r, 0.03, -0.3 * r)], lambda t: 0.04 * (1 - t), WOODY, parent=root)
    model(name, make)

round_thing("apple", peel("apple", 0xC92B1E, 0xE0A43A, 9, 0.22, 0.8), 0.6, 1.05, leaf_=True)
round_thing("orange", peel("orange", 0xF28C13, 0xDD7206, 1, 0.34, 0.45, 0.05), 0.6, 1.14, stem=False)
round_thing("lime", peel("lime", 0x6DA521, 0x548A12, 1, 0.33, 0.45, 0.04), 0.4, 0.86, stem=False)
round_thing("plum", peel("plum", 0x5A1F55, 0x3A1140, 3, 0.3, 0.5), 0.4, 0.8)
round_thing("apricot", peel("apricot", 0xF29A3A, 0xD9582C, 2, 0.55, 0.1), 0.38, 0.72)
round_thing("shallot", ONION_SKIN, 0.34, 0.9, shape=lambda t: math.sin(math.pi * min(1, t * 0.95 + 0.03)) ** 0.8 * (1 - 0.55 * t ** 3), stem=False, tail=True)
round_thing("red_onion", skin("p_redonion", 0x7E2457, 0x4C0E33, 24, 0.33, coat=0.4), 0.66, 1.15, shape=lambda t: math.sin(math.pi * min(1, t * 0.95 + 0.02)) ** 0.55 * (1 - 0.8 * max(0, (t - 0.75) / 0.25)), stem=False, tail=True)
round_thing("pear", peel("pear", 0xC8C23A, 0xA98A22, 2, 0.45, 0.2, 0.025), 0.55, 1.45, shape=lambda t: (math.sin(math.pi * min(1, t * 0.97 + 0.015)) ** 0.5) * (1 - 0.48 * t ** 1.4), leaf_=True)
round_thing("avocado", peel("avocado", 0x2F4A1C, 0x17240E, 2, 0.55, 0.15, 0.03), 0.52, 1.35, shape=lambda t: (math.sin(math.pi * min(1, t * 0.97 + 0.015)) ** 0.55) * (1 - 0.38 * t ** 1.3), bumps=0.05)
round_thing("squash", peel("squash", 0xE3B374, 0xC98F52, 6, 0.5, 0.2), 0.72, 2.0, shape=lambda t: (math.sin(math.pi * min(1, t * 0.96 + 0.02)) ** 0.4) * (0.62 + 0.38 * (1 - min(1, max(0, (t - 0.38) / 0.24)))))
round_thing("pumpkin", peel("pumpkin", 0xE5731A, 0xB44E08, 8, 0.42, 0.3), 0.95, 1.2, ridges=18, ridge=0.1)
round_thing("beetroot", peel("beet", 0x7C1541, 0x4A0A28, 4, 0.55, 0.1), 0.5, 0.95, tail=True, stem=True, bumps=0.06)
round_thing("turnip", peel("turnip", 0xEFE7DC, 0x9C3F78, 1, 0.45, 0.2), 0.5, 0.9, tail=True)
round_thing("radish", peel("radish", 0xD6244A, 0xA80F35, 3, 0.3, 0.5), 0.24, 0.44, tail=True)
round_thing("cherry_tomato", TOMATO_SKIN, 0.24, 0.45)
round_thing("fig", peel("fig", 0x5B2347, 0x7C8A3A, 14, 0.5, 0.15), 0.36, 0.75, shape=lambda t: (math.sin(math.pi * min(1, t * 0.97 + 0.015)) ** 0.6) * (1 - 0.6 * t ** 2.2))

def bunch(name, count, r, mat, spread, stems=False, seed=1, shine=True):
    def make(root):
        g = random.Random(seed)
        for i in range(count):
            a = i * 2.399; d = spread * math.sqrt(i / count)
            at = (math.cos(a) * d, math.sin(a) * d, r + max(0, (spread - d)) * 0.5 + g.random() * r * 0.4)
            ball(at, r * g.uniform(0.85, 1.1), mat, root, sub=3)
            if stems: tube([at, (at[0] * 0.5, at[1] * 0.5, at[2] + r * 2.2), (0, 0, at[2] + r * 3.4)], 0.014, STALK, seg=6, parent=root)
    model(name, make)

bunch("cherry", 7, 0.2, peel("cherry", 0x8E0B1E, 0x5C0513, 2, 0.14, 0.9), 0.42, stems=True)
bunch("blueberry", 26, 0.11, peel("blueb", 0x33406E, 0x1C2347, 2, 0.42, 0.2), 0.45)
bunch("grapes", 30, 0.14, peel("grape", 0x6E2A55, 0x49123B, 2, 0.2, 0.7), 0.46)
bunch("raisins", 45, 0.075, peel("raisin", 0x52301C, 0x2B160C, 5, 0.4, 0.3), 0.55, seed=4)
bunch("capers", 34, 0.07, peel("caper", 0x5E7030, 0x3D4A1C, 3, 0.35, 0.4), 0.45, seed=6)
bunch("olives", 11, 0.17, peel("olive", 0x59651F, 0x2E3310, 3, 0.18, 0.8), 0.5, seed=2)

def berries(name, mat, r, drupes, leafy, shape):
    def make(root):
        for k, (x, y, yaw) in enumerate(((-0.34, -0.1, 0.3), (0.28, -0.2, -0.8), (0.04, 0.3, 1.9))):
            g = group(f"{name}{k}", (x, y, 0)); g.parent = root
            if drupes:
                for i in range(60):
                    z = 1 - (i + 0.5) / 60 * 1.7; a = i * 2.399; q = math.sqrt(max(0, 1 - z * z))
                    ball((math.cos(a) * q * r, math.sin(a) * q * r, r + z * r * 0.85), r * 0.24, mat, g, sub=2)
            else:
                obj("body", lathe([(max(0.001, r * shape(i / 30)), r * 2.3 * i / 30) for i in range(31)], seg=40, mats=[mat]), [mat], parent=g)
                for i in range(46):
                    t = 0.12 + 0.75 * (i / 46); a = i * 2.399; q = r * shape(t)
                    ball((math.cos(a) * q * 0.99, math.sin(a) * q * 0.99, r * 2.3 * t), r * 0.05, flat("seed", 0xF2D27A, 0.4), g, sub=1)
            if leafy:
                for i in range(6): leaflet((0, 0, r * (2.28 if not drupes else 1.9)), r * 1.2, r * 0.3, LEAF, g, yaw=i * 1.05, tilt=0.25)
    model(name, make)
berries("strawberry", peel("straw", 0xD4182A, 0xA30B1C, 2, 0.22, 0.7), 0.3, False, True, lambda t: math.sin(math.pi * min(1, t * 0.86 + 0.02)) ** 0.7 * (0.45 + 0.75 * t))
berries("raspberry", peel("rasp", 0xC21E4C, 0x961238, 2, 0.25, 0.6), 0.26, True, False, None)

# ---------- long things ----------
def longish(name, mat, items, tops=None):
    """items: (path, radius function) per piece."""
    def make(root):
        for path, r in items: tube(path, r, mat, seg=22, parent=root)
        if tops: tops(root)
    model(name, make)
def taper(w, tip=0.5): return lambda t: w * (1 - tip * t) * min(1.0, math.sin(math.pi * min(1, max(0.01, t * 0.98 + 0.01))) * 3.2) ** 0.55

def calyx(at, r, yaw=0.0):
    def make(root):
        for i in range(5): leaflet(at, r * 1.7, r * 0.55, flat("calyx", 0x4E6B2A, 0.55), root, yaw=yaw + i * 1.26, tilt=-0.35, curl=-0.2)
        tube([at, (at[0] - 0.12, at[1], at[2] + 0.04), (at[0] - 0.26, at[1], at[2] + 0.14)], 0.045, STALK, parent=root)
    return make

longish("parsnip", peel("parsnip", 0xE8D8AC, 0xC4AA76, 3, 0.6, 0.0, 0.01), [([(-1.2, 0, 0.3), (0, 0.05, 0.24), (1.25, 0.18, 0.1)], taper(0.32, 0.85))])
longish("cucumber", peel("cucumber", 0x2F6B21, 0x1C4613, 9, 0.3, 0.5, 0.02), [([(-1.1, 0, 0.28), (0, 0.1, 0.28), (1.1, 0, 0.28)], taper(0.28, 0.1))])
longish("courgette", peel("courgette", 0x3B7A2A, 0x9CBF55, 11, 0.36, 0.35, 0.02), [([(-1.1, 0, 0.3), (0, 0.14, 0.3), (1.15, 0.02, 0.3)], lambda t: 0.3 * (0.72 + 0.28 * t) * min(1, math.sin(math.pi * min(1, t * 0.97 + 0.015)) * 3) ** 0.5)], tops=lambda r: tube([(-1.1, 0, 0.3), (-1.24, 0, 0.32), (-1.34, 0.04, 0.4)], 0.07, STALK, parent=r))
longish("aubergine", peel("aubergine", 0x2E0D3A, 0x1A0522, 2, 0.14, 0.95, 0.0), [([(-0.85, 0, 0.4), (0, 0.02, 0.46), (0.9, 0.24, 0.52)], lambda t: 0.55 * max(0.02, math.sin(math.pi * min(1, t * 0.86 + 0.06))) ** 0.6 * (0.45 + 0.55 * t))], tops=calyx((-0.84, 0, 0.42), 0.3))
longish("banana", peel("banana", 0xF5CF2F, 0xD6A616, 5, 0.42, 0.2, 0.012), [([(-0.95, -0.1 + i * 0.34, 0.16), (-0.35, -0.42 + i * 0.36, 0.2), (0.4, -0.42 + i * 0.36, 0.2), (1.0, -0.05 + i * 0.34, 0.26)], lambda t: 0.17 * min(1, math.sin(math.pi * min(1, t * 0.94 + 0.03)) * 2.2) ** 0.5) for i in range(3)])
for cname, c1, c2 in (("chilli", 0xC9150C, 0x8E0803), ("green_chilli", 0x4E8C1E, 0x2F6010)):
    longish(cname, peel(cname, c1, c2, 3, 0.16, 0.9, 0.0), [([(-0.6, y, 0.12), (0, y + 0.08, 0.13), (0.45, y - 0.03, 0.11), (0.8, y - 0.2, 0.08)], lambda t: 0.13 * (1 - t) ** 0.5 * min(1, t * 8 + 0.4)) for y in (-0.22, 0.24)], tops=lambda r: [tube([(-0.6, y, 0.12), (-0.72, y, 0.15), (-0.82, y + 0.06, 0.26)], 0.035, STALK, parent=r) for y in (-0.22, 0.24)])
def spears(root):
    g = random.Random(3); m = peel("asp", 0x5F8A2C, 0x3F641A, 7, 0.45, 0.2)
    for i in range(7):
        y = -0.42 + i * 0.14
        tube([(-1.2, y, 0.09), (0, y + g.uniform(-0.03, 0.03), 0.1), (1.0, y * 0.9, 0.1)], lambda t: 0.065 * (1 - 0.25 * t), m, parent=root)
        for k in range(16): ball((0.95 + k * 0.022, y * 0.9 + math.sin(k * 2.4) * 0.045, 0.1 + math.cos(k * 2.4) * 0.045), 0.045 * (1 - k / 26), flat("asptip", 0x5A5E3A, 0.55), root, squash=(1.9, 0.8, 0.8), sub=2)
model("asparagus", spears)
longish("green_beans", peel("bean", 0x52902A, 0x356A14, 4, 0.34, 0.4), [([(-0.8, -0.45 + i * 0.13, 0.07 + (i % 3) * 0.05), (0, -0.45 + i * 0.13 + math.sin(i) * 0.14, 0.08), (0.8, -0.4 + i * 0.12, 0.07)], lambda t: 0.055 * min(1, math.sin(math.pi * min(1, t * 0.96 + 0.02)) * 3) ** 0.6) for i in range(8)])
def spring(root):
    for i in range(4):
        y = -0.3 + i * 0.2
        tube([(-1.1, y, 0.1), (-0.6, y, 0.1), (-0.2, y, 0.1)], lambda t: 0.1 * (0.6 + 0.4 * math.sin(math.pi * t)), flat("scwhite", 0xF1EFDF, 0.3, 0.4), parent=root)
        tube([(-0.25, y, 0.1), (0.5, y, 0.1), (1.25, y * 1.5, 0.12)], lambda t: 0.075 * (1 - 0.7 * t), peel("scgreen", 0x4C8A2A, 0x2E6417, 8, 0.4, 0.3), parent=root)
        for k in range(5): tube([(-1.1, y, 0.1), (-1.2, y + (k - 2) * 0.035, 0.06), (-1.3, y + (k - 2) * 0.08, 0.04)], 0.008, flat("root", 0xD9C9A0, 0.8), seg=5, parent=root)
model("spring_onion", spring)
def leek(root):
    tube([(-1.25, 0, 0.3), (-0.6, 0, 0.3), (0.1, 0, 0.3)], 0.3, flat("leekw", 0xEFF0DA, 0.35, 0.3), parent=root)
    tube([(0.05, 0, 0.3), (0.45, 0, 0.3), (0.7, 0, 0.3)], lambda t: 0.3 - 0.03 * t, peel("leekm", 0xA9C86A, 0x6E9A3A, 12, 0.4, 0.3), parent=root)
    for i in range(7): leaflet((0.62, math.cos(i) * 0.12, 0.3 + math.sin(i) * 0.12), 1.0, 0.2, peel("leekg", 0x3F6E2A, 0x7FA44A, 10, 0.5, 0.1), root, yaw=math.cos(i * 2.1) * 0.35, tilt=math.sin(i * 1.7) * 0.3, curl=0.02)
model("leek", leek)
def celery(root):
    m = peel("celery", 0xB7D27A, 0x8CB04E, 14, 0.4, 0.25)
    for i in range(5):
        y = -0.32 + i * 0.16
        tube([(-1.1, y * 0.4, 0.14 + (i % 2) * 0.12), (0, y, 0.16), (0.7, y * 1.5, 0.18)], lambda t: 0.14 * (1 - 0.45 * t), m, parent=root)
        for k in range(4): leaflet((0.66 + k * 0.08, y * 1.5 + (k - 1.5) * 0.05, 0.18), 0.36, 0.15, LEAF, root, yaw=(k - 1.5) * 0.6, tilt=0.15, frill=0.2)
model("celery", celery)
longish("rhubarb", peel("rhubarb", 0xD62F55, 0xF2A0A8, 12, 0.34, 0.4), [([(-1.1, -0.25 + i * 0.25, 0.14), (0, -0.2 + i * 0.22, 0.14), (1.1, -0.28 + i * 0.27, 0.14)], lambda t: 0.13) for i in range(3)])
def ginger(root):
    m = peel("ginger", 0xD2AE72, 0xA8844A, 9, 0.6, 0.0, 0.02)
    for path, w in (([(-0.6, 0, 0.22), (0, 0.05, 0.24), (0.6, 0.0, 0.2)], 0.24), ([(-0.2, 0.05, 0.22), (-0.35, 0.4, 0.2), (-0.3, 0.62, 0.16)], 0.17), ([(0.2, 0.02, 0.22), (0.45, -0.32, 0.2), (0.7, -0.45, 0.14)], 0.15), ([(0.45, 0.0, 0.2), (0.65, 0.3, 0.16), (0.82, 0.36, 0.12)], 0.12)):
        tube(path, lambda t, w=w: w * (1 + 0.16 * math.sin(t * 17)) * min(1, math.sin(math.pi * min(1, t * 0.9 + 0.08)) * 2) ** 0.45, m, parent=root)
model("ginger", ginger)
longish("lemongrass", peel("lgrass", 0xD9D7A0, 0x9BAA5C, 16, 0.55, 0.1), [([(-1.2, y, 0.11), (0, y + 0.04, 0.1), (1.2, y * 2.2, 0.08)], lambda t: 0.11 * (1 - 0.75 * t)) for y in (-0.16, 0.16)])
def corn(root):
    core = flat("cob", 0xF0E2A8, 0.6); k = peel("kernel", 0xF6C424, 0xE5A60C, 2, 0.2, 0.7, 0.0)
    tube([(-0.95, 0, 0.36), (0, 0, 0.36), (0.95, 0, 0.36)], lambda t: 0.29 * min(1, math.sin(math.pi * min(1, t * 0.92 + 0.04)) * 2.4) ** 0.45, core, parent=root)
    for i in range(20):
        t = 0.05 + 0.9 * i / 19; rr = 0.3 * min(1, math.sin(math.pi * min(1, t * 0.92 + 0.04)) * 2.4) ** 0.45
        for j in range(18):
            a = (j + (i % 2) * 0.5) / 18 * math.tau
            ball((-0.95 + 1.9 * t, math.cos(a) * rr, 0.36 + math.sin(a) * rr), 0.056, k, root, squash=(0.95, 1, 1), sub=2)
    for i in range(3): leaflet((-0.95, 0, 0.3), 1.5, 0.3, peel("husk", 0x8FAF45, 0xCBD58A, 12, 0.6, 0.0), root, yaw=(i - 1) * 0.42, tilt=0.02 + 0.12 * (i == 1), cup=0.5)
model("sweetcorn", corn)
round_thing("sweet_potato", peel("sweetpot", 0xB25A36, 0x8C3E22, 3, 0.6, 0.05, 0.012), 0.5, 1.7, shape=lambda t: math.sin(math.pi * min(1, t * 0.98 + 0.01)) ** 0.85, stem=False, bumps=0.09)

# ---------- florets, heads and herbs ----------
def florets(name, stalk_m, head_m, head_count, spread):
    def make(root):
        tube([(0, 0, 0), (0.02, 0, 0.34), (0, 0, 0.62)], lambda t: 0.24 - 0.04 * t, stalk_m, parent=root)
        g = random.Random(5)
        for i in range(head_count):
            a = i * 2.399; d = spread * math.sqrt(i / head_count)
            at = (math.cos(a) * d, math.sin(a) * d, 0.86 - d * d * 0.55 + g.uniform(-0.03, 0.03))
            tube([(0, 0, 0.45), (at[0] * 0.6, at[1] * 0.6, at[2] - 0.2), at], lambda t: 0.09 * (1 - 0.5 * t), stalk_m, seg=8, parent=root)
            ball(at, 0.2, head_m, root, bumps=0.3, freq=3.4, sub=4)
    model(name, make)
florets("broccoli", flat("bstalk", 0x8FAF55, 0.55), peel("broc", 0x2F5E22, 0x1B3D12, 30, 0.65, 0.0, 0.05), 15, 0.6)
florets("cauliflower", flat("cstalk", 0xD9E0B8, 0.5), peel("cauli", 0xF2EBD6, 0xE2D7B8, 30, 0.6, 0.0, 0.02), 16, 0.6)

def head(name, inner, outer, r, loose):
    def make(root):
        ball((0, 0, r * 0.85), r * 0.72, inner, root, bumps=0.08, squash=(1, 1, 0.92))
        for k in range(14):
            a = k * 2.399; lift = 0.25 + (k % 3) * 0.22
            leaflet((math.cos(a) * r * 0.18, math.sin(a) * r * 0.18, r * 0.08 + (k % 3) * 0.02), r * (1.35 + loose * 0.4), r * 0.75, outer, root, yaw=a, tilt=lift * (1 - loose * 0.4), cup=0.3, curl=0.42 - loose * 0.2, frill=0.03 + loose * 0.1)
    model(name, make)
head("cabbage", peel("cabin", 0xC9DC9A, 0xA8C470, 18, 0.45, 0.2), peel("cabout", 0x7FA85A, 0xBFD894, 16, 0.5, 0.15), 0.75, 0.0)
head("red_cabbage", peel("rcabin", 0x6B2468, 0xD9C7E0, 20, 0.4, 0.3), peel("rcabout", 0x54185A, 0xA877AE, 14, 0.45, 0.25), 0.75, 0.0)
head("lettuce", peel("letin", 0xC6E08A, 0x9CC452, 14, 0.5, 0.2), peel("letout", 0x6FA82E, 0xC3E184, 12, 0.55, 0.15), 0.7, 1.0)

def herb(name, mat, length, width, kind, count=26, seed=2, frill=0.0):
    def make(root):
        g = random.Random(seed)
        for s in range(4):
            a = (s - 1.5) * 0.42 + g.uniform(-0.1, 0.1); tip = (math.cos(a) * 1.0 - 0.35, math.sin(a) * 1.0, 0.12 + g.uniform(0, 0.12))
            tube([(-0.85, 0, 0.05), (-0.35, math.sin(a) * 0.3, 0.14), tip], lambda t: 0.028 * (1 - 0.6 * t), STALK if kind != "woody" else WOODY, seg=7, parent=root)
            for i in range(count // 4 if kind != "needle" else 26):
                t = 0.22 + 0.78 * (i / (26 if kind == "needle" else max(1, count // 4)))
                p = Vector((-0.85, 0, 0.05)).lerp(Vector(tip), t); p.z += 0.07 * math.sin(math.pi * t)
                leaflet(p, length * g.uniform(0.75, 1.15), width, mat, root, yaw=a + (1 if i % 2 else -1) * g.uniform(0.6, 1.2), tilt=g.uniform(0.0, 0.5), frill=frill)
        leaflet((0.0, 0, 0.2), length, width, mat, root, tilt=0.3, frill=frill)
    model(name, make)
herb("parsley", peel("pars", 0x357A1E, 0x62A834, 6, 0.55, 0.1), 0.3, 0.13, "soft", 36, frill=0.3)
herb("coriander", peel("cori", 0x3F8526, 0x74B544, 6, 0.55, 0.1), 0.28, 0.14, "soft", 34, seed=5, frill=0.22)
herb("basil", peel("basil", 0x2F7A1C, 0x5FA832, 7, 0.3, 0.55), 0.46, 0.2, "soft", 20, seed=7)
herb("mint", peel("mint", 0x3C9448, 0x77C274, 9, 0.5, 0.15), 0.34, 0.15, "soft", 28, seed=9, frill=0.1)
herb("sage", peel("sage", 0x87987A, 0xABB89C, 12, 0.75, 0.0), 0.46, 0.13, "soft", 20, seed=11)
herb("thyme", peel("thyme", 0x55703A, 0x7E9A56, 3, 0.55, 0.1), 0.11, 0.05, "woody", 72, seed=13)
herb("rosemary", peel("rosem", 0x3D5A3A, 0x6E8A60, 3, 0.5, 0.15), 0.24, 0.028, "needle", seed=15)
herb("dill", peel("dill", 0x5F9440, 0x8CBB62, 3, 0.55, 0.1), 0.24, 0.012, "needle", seed=17)
herb("tarragon", peel("tarr", 0x47802C, 0x74A94A, 6, 0.45, 0.2), 0.36, 0.05, "soft", 34, seed=19)
herb("oregano", peel("oreg", 0x4C7032, 0x7C9C50, 6, 0.65, 0.0), 0.17, 0.09, "woody", 52, seed=21)
herb("watercress", peel("cress", 0x2F6B24, 0x55953A, 5, 0.45, 0.2), 0.24, 0.17, "soft", 30, seed=23)
herb("rocket", peel("rocket", 0x3A7A28, 0x6AA548, 7, 0.55, 0.1), 0.55, 0.09, "soft", 24, seed=25, frill=0.45)
def leaves_pile(name, mat, length, width, frill, n=22):
    def make(root):
        g = random.Random(len(name))
        for i in range(n):
            a = i * 2.399; d = 0.55 * math.sqrt(i / n)
            leaflet((math.cos(a) * d - math.cos(a) * length * 0.4, math.sin(a) * d - math.sin(a) * length * 0.4, 0.04 + i * 0.012), length * g.uniform(0.8, 1.15), width, mat, root, yaw=a, tilt=g.uniform(-0.05, 0.35), cup=0.25, frill=frill)
    model(name, make)
leaves_pile("spinach", peel("spin", 0x25601F, 0x4E8C3A, 8, 0.35, 0.45), 0.7, 0.26, 0.04)
leaves_pile("kale", peel("kale", 0x1F4A2A, 0x6E9A6A, 9, 0.6, 0.05), 0.85, 0.3, 0.28, 16)
leaves_pile("bay", peel("bay", 0x596B33, 0x8A9A5A, 10, 0.3, 0.45), 0.6, 0.15, 0.02, 6)
def chives(root):
    for i in range(30):
        y = (i % 6 - 2.5) * 0.045; z = 0.03 + (i // 6) * 0.035
        tube([(-1.0, y * 0.4, z), (0, y, z + 0.02), (1.0 + (i % 5) * 0.06, y * 3.4, z)], 0.019, peel("chive", 0x3F7F22, 0x6AA83C, 4, 0.4, 0.3), seg=7, parent=root)
model("chives", chives)
def fennel(root):
    m = peel("fennel", 0xE4EBCB, 0xBCD08E, 15, 0.35, 0.35)
    for k in range(6): ball((0, (k - 2.5) * 0.09, 0.45), 0.4, m, root, squash=(1.0 - abs(k - 2.5) * 0.1, 0.42, 1.05 - abs(k - 2.5) * 0.06))
    for i in range(3):
        top = (0.95, (i - 1) * 0.4, 1.05)
        tube([(0.15, (i - 1) * 0.14, 0.68), (0.55, (i - 1) * 0.25, 0.9), top], lambda t: 0.1 * (1 - 0.4 * t), flat("fstem", 0xA9C06A, 0.45, 0.2), parent=root)
        g = random.Random(i)
        for k in range(46): leaflet((top[0] + g.uniform(-0.2, 0.15), top[1] + g.uniform(-0.12, 0.12), top[2] + g.uniform(-0.15, 0.15)), 0.22, 0.008, LEAF, root, yaw=g.uniform(-1.2, 1.2), tilt=g.uniform(-0.6, 0.9))
model("fennel", fennel)

# ---------- meat and fish ----------
def marbled(name, base, fat, lines=4, rough=0.3): return skin("m_" + name, base, fat, lines, rough, coat=0.55)
def outline_blob(rx, ry, wob, n=40, seed=1):
    g = [1 + wob * noise.noise(Vector((math.cos(i / n * math.tau) * 1.7 + seed, math.sin(i / n * math.tau) * 1.7, seed))) for i in range(n)]
    return [(math.cos(i / n * math.tau) * rx * g[i], math.sin(i / n * math.tau) * ry * g[i]) for i in range(n)]
def cut(name, mat, rx, ry, depth, wob=0.25, seed=1, extra=None):
    def make(root):
        extrude_outline(outline_blob(rx, ry, wob, seed=seed), depth, [mat], uv_scale=0.4, name="meat", parent=root, bw=depth * 0.36)
        if extra: extra(root, depth)
    model(name, make)
RAWFAT = flat("fat", 0xF3E2CF, 0.3, 0.5)
BONE = flat("bone", 0xEFE5CC, 0.4, 0.2)
cut("steak", marbled("steak", 0x9E2B25, 0xF0C9B8, 5), 0.9, 0.62, 0.3, seed=3, extra=lambda r, d: tube([(x, y, d * 0.5) for x, y in outline_blob(0.9, 0.62, 0.25, seed=3)[4:20]], 0.09, RAWFAT, parent=r))
def bone_in(r, d):
    tube([(0.35, 0.2, d * 0.7), (0.95, 0.45, d * 0.6), (1.35, 0.55, d * 0.55)], lambda t: 0.09, BONE, parent=r); ball((1.37, 0.56, d * 0.55), 0.13, BONE, r)
cut("lamb", marbled("lamb", 0xA8423A, 0xF2D2C2, 3), 0.62, 0.5, 0.3, seed=9, extra=bone_in)
def layers(root):
    for i, (c, h) in enumerate(((0xC4605A, 0.14), (0xF3E0CC, 0.09), (0xB8524C, 0.12), (0xF3E0CC, 0.1), (0xE0A88C, 0.07))):
        o = extrude_outline(rounded_rect(1.7, 0.9, 0.08), h, [marbled(f"belly{i}", c, 0xF6E6D6, 3)], name="layer", parent=root, bw=0.025)
        o.location.z = sum((0.14, 0.09, 0.12, 0.1, 0.07)[:i])
model("pork_belly", layers)
def rashers(root):
    for k in range(3):
        for j, (c, off, w) in enumerate(((0xA83A30, -0.12, 0.13), (0xF2DCCB, 0.0, 0.1), (0xB6483A, 0.11, 0.11))):
            tube([(-0.95, k * 0.42 - 0.42 + off, 0.06 + k * 0.01), (-0.3, k * 0.42 - 0.34 + off, 0.12), (0.35, k * 0.42 - 0.5 + off, 0.05), (0.95, k * 0.42 - 0.4 + off, 0.1)], lambda t, w=w: w * 0.5, flat(f"bacon{j}", c, 0.3, 0.5), seg=8, parent=root)
model("bacon", rashers)
def hams(root):
    for k in range(4):
        leaflet((-0.75 + k * 0.1, -0.3 + k * 0.17, 0.03 + k * 0.05), 1.45, 0.42, marbled("ham", 0xD9827A, 0xF6D8CE, 6), root, yaw=(k - 1.5) * 0.14, cup=0.14, curl=0.03, frill=0.06)
model("ham", hams)
longish("sausage", marbled("saus", 0xC9806A, 0xEFC7AE, 9, 0.22), [([(-0.75, y - 0.06, 0.18), (0, y + 0.08, 0.18), (0.75, y - 0.02, 0.18)], lambda t: 0.18 * min(1, math.sin(math.pi * min(1, t * 0.94 + 0.03)) * 3.4) ** 0.5) for y in (-0.4, 0.02, 0.44)])
longish("chorizo", marbled("choriz", 0x8E1E12, 0xD96A45, 16, 0.3), [([(-0.8, 0.3, 0.22), (-0.2, -0.3, 0.22), (0.5, -0.2, 0.22), (0.8, 0.35, 0.22)], lambda t: 0.22 * min(1, math.sin(math.pi * min(1, t * 0.95 + 0.025)) * 4) ** 0.4)])
def mince(root):
    g = random.Random(8); m = marbled("mince", 0xA4463C, 0xE9C3B4, 9)
    for i in range(150):
        a = i * 2.399; d = 0.66 * math.sqrt(i / 150)
        p = (math.cos(a) * d, math.sin(a) * d, 0.08 + (0.66 - d) * 0.45 + g.uniform(0, 0.06))
        tube([p, (p[0] + g.uniform(-0.1, 0.1), p[1] + g.uniform(-0.1, 0.1), p[2] + 0.04), (p[0] + g.uniform(-0.18, 0.18), p[1] + g.uniform(-0.18, 0.18), p[2])], 0.045, m, seg=6, parent=root)
model("mince", mince)
POULTRY = marbled("poultry", 0xEFC3A4, 0xF8DFCB, 5, 0.26)
def chicken_whole(root):
    ball((0, 0, 0.55), 0.62, POULTRY, root, squash=(1.55, 1.1, 0.88), bumps=0.06, sub=5)
    ball((-0.5, 0, 0.7), 0.42, POULTRY, root, squash=(1.2, 1.25, 0.8), sub=5)
    for s in (-1, 1):
        tube([(0.35, s * 0.55, 0.45), (0.95, s * 0.45, 0.62), (1.3, s * 0.2, 0.82)], lambda t: 0.3 * (1 - 0.72 * t), POULTRY, parent=root)
        tube([(1.26, s * 0.22, 0.8), (1.4, s * 0.14, 0.9), (1.5, s * 0.1, 0.98)], 0.055, BONE, parent=root); ball((1.51, s * 0.1, 0.99), 0.08, BONE, root)
        tube([(-0.6, s * 0.55, 0.62), (-0.2, s * 0.78, 0.5), (-0.55, s * 0.82, 0.34)], lambda t: 0.16 * (1 - 0.6 * t), POULTRY, parent=root)
model("chicken_whole", chicken_whole)
def drumsticks(root):
    for y, yaw in ((-0.38, 0.12), (0.38, -0.2)):
        tube([(-0.75, y, 0.3), (-0.3, y + yaw * 0.2, 0.34), (0.2, y + yaw, 0.22), (0.6, y + yaw * 1.6, 0.16)], lambda t: 0.34 * (1 - t) ** 0.7 * min(1, t * 5 + 0.45) + 0.075, POULTRY, parent=root)
        tube([(0.55, y + yaw * 1.5, 0.16), (0.8, y + yaw * 2, 0.15), (0.98, y + yaw * 2.3, 0.15)], 0.07, BONE, parent=root); ball((1.0, y + yaw * 2.35, 0.15), 0.11, BONE, root)
model("drumstick", drumsticks)
cut("chicken_breast", POULTRY, 0.95, 0.5, 0.36, wob=0.4, seed=12)
def fish_fillet(name, c, stripe, skin_c):
    def make(root):
        pts = [(-1.1, -0.34), (-0.4, -0.46), (0.5, -0.36), (1.15, -0.08), (0.9, 0.1), (0.2, 0.38), (-0.7, 0.44), (-1.12, 0.2)]
        o = extrude_outline(pts, 0.28, [marbled(name, c, stripe, 8, 0.24)], uv_scale=0.42, name="flesh", parent=root, bw=0.1)
        o.location.z = 0.03
        extrude_outline([(x * 1.01, y * 1.01) for x, y in pts], 0.03, [peel(name + "s", skin_c, 0x22262A, 22, 0.2, 0.8)], name="skin", parent=root, bw=0.008)
    model(name, make)
fish_fillet("white_fish", 0xEFE8DA, 0xFFFBF2, 0x8A93A0)
fish_fillet("tuna", 0x8E1F2C, 0xB84452, 0x3C2A33)
def prawns(root):
    m = marbled("prawn", 0xF08A62, 0xFBD9C8, 7, 0.18)
    for k, (x, y, yaw) in enumerate(((-0.45, -0.2, 0.2), (0.35, -0.3, 2.3), (0.0, 0.38, 4.1))):
        g = group(f"prawn{k}", (x, y, 0)); g.parent = root; g.rotation_euler.z = yaw
        path = [(math.cos(a) * 0.38, math.sin(a) * 0.38, 0.14) for a in (0, 0.9, 1.8, 2.7, 3.6, 4.4)]
        tube(path, lambda t: 0.17 * (1 - 0.72 * t) * (1 + 0.09 * abs(math.sin(t * 24))), m, seg=18, parent=g)
        for i in range(3): leaflet((path[-1][0], path[-1][1], 0.13), 0.24, 0.09, flat("tail", 0xE0603A, 0.25, 0.6), g, yaw=4.4 + 1.57 + (i - 1) * 0.6, tilt=0.1)
        for s in (-1, 1): tube([(path[0][0], path[0][1], 0.2), (path[0][0] + 0.25, path[0][1] - 0.2 + s * 0.05, 0.34), (path[0][0] + 0.55, path[0][1] - 0.15 + s * 0.18, 0.2)], 0.008, flat("feeler", 0xD9643C, 0.4), seg=5, parent=g)
model("prawns", prawns)
def shellfish(name, outer, inner, long_, flesh):
    def make(root):
        for k, (x, y, yaw) in enumerate(((-0.45, -0.25, 0.3), (0.35, -0.3, 2.0), (0.05, 0.35, 4.0), (-0.55, 0.3, 5.2), (0.6, 0.2, 1.1))):
            g = group(f"sh{k}", (x, y, 0)); g.parent = root; g.rotation_euler.z = yaw
            ball((0, 0, 0.1), 0.27, outer, g, squash=(long_, 0.82, 0.4), sub=5)
            if k < 3:
                ball((0.02, 0, 0.2), 0.23, inner, g, squash=(long_ * 0.96, 0.8, 0.12), sub=4)
                ball((0.03, 0, 0.23), 0.12, flesh, g, squash=(long_, 0.8, 0.5), bumps=0.25)
    model(name, make)
shellfish("mussels", peel("mussel", 0x1B2135, 0x3A4664, 14, 0.16, 0.9), flat("pearl", 0xD9DCEB, 0.12, 1.0), 1.55, marbled("musflesh", 0xF0862A, 0xF8C078, 5, 0.25))
shellfish("clams", peel("clam", 0xCDBB9C, 0x7E6247, 16, 0.35, 0.45), flat("clamin", 0xF2ECE0, 0.14, 1.0), 1.12, marbled("clamflesh", 0xE9C8A0, 0xF8E4C8, 4, 0.3))
def scallops(root):
    for i, (x, y) in enumerate(((-0.45, -0.1), (0.3, -0.35), (0.25, 0.42))):
        obj("scallop", lathe([(0.001, 0), (0.3, 0.01), (0.34, 0.1), (0.33, 0.24), (0.27, 0.3), (0.001, 0.31)], seg=48, bumps=0.04, mats=[marbled("scallop", 0xF4E6D2, 0xFBF3E6, 12, 0.2)]), [marbled("scallop", 0xF4E6D2, 0xFBF3E6, 12, 0.2)], parent=root).location = (x, y, 0)
model("scallops", scallops)
def squid(root):
    m = marbled("squid", 0xF1E6E2, 0xE2C8CE, 6, 0.16)
    for i, (x, y) in enumerate(((-0.45, -0.2), (0.2, -0.35), (0.5, 0.2), (-0.1, 0.28), (-0.55, 0.35))):
        tube([(x + math.cos(a) * 0.24, y + math.sin(a) * 0.22, 0.08 + i * 0.012) for a in [k / 10 * math.tau for k in range(11)]], 0.065, m, seg=10, parent=root, cap=False)
model("squid", squid)
def anchovies(root):
    m = peel("anch", 0x8A5A48, 0xC9C2B8, 6, 0.14, 0.9)
    for i in range(5):
        y = -0.4 + i * 0.2
        tube([(-0.75, y, 0.07), (0, y + math.sin(i) * 0.09, 0.08), (0.75, y - 0.03, 0.06)], lambda t: 0.085 * max(0.08, math.sin(math.pi * min(1, t * 0.9 + 0.05))), m, parent=root)
model("anchovies", anchovies)
def crab(root):
    m = marbled("crab", 0xC9421E, 0xF09060, 4, 0.2)
    ball((0, 0, 0.26), 0.55, m, root, squash=(1.0, 1.3, 0.48), bumps=0.08, sub=5)
    for s in (-1, 1):
        for i in range(4): tube([(-0.1 - i * 0.14, s * 0.6, 0.24), (-0.2 - i * 0.24, s * 1.0, 0.4), (-0.3 - i * 0.3, s * 1.25, 0.04)], lambda t: 0.085 * (1 - 0.8 * t), m, parent=root)
        tube([(0.35, s * 0.5, 0.24), (0.75, s * 0.75, 0.3), (0.95, s * 0.45, 0.26)], 0.11, m, parent=root)
        ball((1.05, s * 0.38, 0.27), 0.19, m, root, squash=(1.4, 0.9, 0.7))
        ball((0.55, s * 0.14, 0.44), 0.05, flat("eye", 0x111111, 0.1, 1.0), root)
model("crab", crab)

# ---------- eggs and dairy ----------
def eggs(root):
    m = speckle("eggshell", 0xD9A877, 0x8A5A32, 0.004, 0.36, 0.3, 0.3)
    for x, y, lay, yaw in ((-0.4, -0.1, True, 0.4), (0.4, -0.15, True, -0.9), (0.0, 0.45, False, 0)):
        o = obj("egg", lathe([(max(0.001, 0.33 * math.sin(math.pi * i / 36) ** 0.9 * (1 - 0.14 * i / 36)), 0.88 * i / 36) for i in range(37)], seg=48, mats=[m]), [m], parent=root)
        if lay: o.rotation_euler = (0, math.radians(92), yaw); o.location = (x - 0.4 * math.cos(yaw), y - 0.4 * math.sin(yaw), 0.3)
        else: o.location = (x, y, 0)
model("egg", eggs)
WHITE = flat("eggwhite", 0xF8F6EE, 0.06, 1.0)
YOLK = flat("yolk", 0xF7A111, 0.12, 1.0)
def cracked(root):
    ball((0, 0, 0.04), 0.66, WHITE, root, squash=(1, 0.9, 0.09), bumps=0.2, freq=1.6, sub=5)
    ball((0.06, 0.03, 0.13), 0.26, YOLK, root, squash=(1, 1, 0.66), sub=5)
model("egg_yolk", cracked)
def cheese_wedge(name, c, holes, rind):
    def make(root):
        m = speckle("cheese_" + name, c, holes, 0.012, 0.42, 0.2, 0.9)
        extrude_outline([(-0.8, -0.55), (0.85, -0.02), (0.85, 0.02), (-0.8, 0.55)], 0.62, [m], uv_scale=0.6, name="wedge", parent=root, bw=0.03)
        extrude_outline([(-0.88, -0.57), (-0.8, -0.55), (-0.8, 0.55), (-0.88, 0.57)], 0.62, [flat("rind" + name, rind, 0.5, 0.2)], name="rind", parent=root, bw=0.025)
    model(name, make)
cheese_wedge("cheddar", 0xF2B033, 0xD98E16, 0x7A3B12)
cheese_wedge("parmesan", 0xF0DC9C, 0xD9BE72, 0xC79232)
cheese_wedge("blue_cheese", 0xEEE7CF, 0x3E5A6E, 0xC9BE9A)
def mozzarella(root):
    m = speckle("mozz", 0xFAF6EC, 0xEDE6D4, 0.004, 0.14, 0.8, 0.2)
    for x, y, r in ((-0.35, 0, 0.42), (0.42, -0.15, 0.36), (0.3, 0.48, 0.24)): ball((x, y, r * 0.85), r, m, root, squash=(1, 1, 0.9), bumps=0.05, freq=2, sub=5)
model("mozzarella", mozzarella)
chunk("feta", 0.62, speckle("feta", 0xFAF7EC, 0xE5DFC9, 0.02, 0.55, 0.15, 1.4), round_=0.08, jitter=0.09, seed=21, squash=(1.5, 1, 0.65))
chunk("tofu", 0.7, speckle("tofu", 0xF3ECD8, 0xE0D4B4, 0.008, 0.32, 0.4, 0.5), round_=0.05, jitter=0.015, seed=4, squash=(1.4, 1, 0.6))
def chocolate(root):
    m = flat("choc", 0x3B1B0C, 0.18, 0.7)
    extrude_outline(rounded_rect(1.7, 1.05, 0.05), 0.1, [m], name="base", parent=root, bw=0.02)
    for i in range(4):
        for j in range(3):
            o = extrude_outline(rounded_rect(0.38, 0.31, 0.03), 0.09, [m], name="sq", parent=root, bw=0.04); o.location = (-0.615 + i * 0.41, -0.34 + j * 0.34, 0.085)
    b = extrude_outline(rounded_rect(0.38, 0.31, 0.03), 0.17, [m], name="sq", parent=root, bw=0.04); b.location = (1.15, -0.5, 0); b.rotation_euler.z = 0.5
model("chocolate", chocolate)

# ---------- dry goods, heaped in a bowl ----------
def bowl_shell(root, r=0.85, glaze=None):
    m = glaze or GLAZE
    pr = [(0.001, 0.05), (r * 0.6, 0.06), (r * 0.9, 0.24), (r, 0.52), (r * 1.03, 0.55), (r * 1.06, 0.52), (r * 0.96, 0.2), (r * 0.62, -0.01), (r * 0.5, -0.02), (0.001, -0.02)]
    obj("bowl", lathe(pr, seg=80, mats=[m]), [m], parent=root)
BOWLS = [speckle("bowl_blue", 0x2E4A66, 0x14222F, 0.008, 0.18, 0.7, 0.2), speckle("bowl_cream", 0xEDE7DA, 0x6E5B47, 0.006, 0.2, 0.7, 0.2), speckle("bowl_clay", 0xB5714A, 0x6E3E22, 0.006, 0.4, 0.3, 0.3), speckle("bowl_char", 0x33343A, 0x16171B, 0.008, 0.25, 0.6, 0.2)]

def heap(name, mat, grain, count, glaze=1, r=0.85, flat_=(1, 1, 1), smooth=False, seed=None):
    def make(root):
        bowl_shell(root, r, BOWLS[glaze])
        g = random.Random(seed or len(name) * 7)
        obj("mound", lathe([(max(0.001, r * 0.88 * (1 - i / 16)), 0.3 + 0.34 * math.sin(i / 16 * math.pi / 2)) for i in range(17)], seg=56, bumps=0.0 if smooth else 0.07, freq=5, mats=[mat]), [mat], parent=root)
        if grain <= 0: return
        src = bmesh.new(); bmesh.ops.create_icosphere(src, subdivisions=1 if grain < 0.06 else 2, radius=grain, calc_uvs=True)
        me = bpy.data.meshes.new("g"); src.to_mesh(me); src.free(); me.materials.append(mat); me.shade_smooth()
        for i in range(count):
            a = i * 2.399; d = r * 0.86 * math.sqrt((i + 0.5) / count)
            o = bpy.data.objects.new("grain", me); bpy.context.scene.collection.objects.link(o); o.parent = root
            t = 1 - d / (r * 0.88)
            o.location = (math.cos(a) * d, math.sin(a) * d, 0.3 + 0.34 * math.sin(max(0, t) * math.pi / 2) + g.uniform(-0.01, grain * 0.7))
            o.rotation_euler = (g.uniform(0, 3), g.uniform(0, 3), g.uniform(0, 3)); k = g.uniform(0.75, 1.2); o.scale = (flat_[0] * k, flat_[1] * k, flat_[2] * k)
    model(name, make)

def powder(name, hexa, glaze=1): heap(name, speckle("pw_" + name, hexa, ((hexa >> 1) & 0x7F7F7F), 0.02, 0.85, 0.0, 1.6), 0.022, 260, glaze)
powder("flour", 0xF6EFE0, 0); powder("sugar", 0xFBFAF4, 3); powder("brown_sugar", 0xB06A2A); powder("icing_sugar", 0xFDFDFB, 2); powder("salt", 0xF4F3EF, 0)
powder("cocoa", 0x5A2C17); powder("paprika", 0xB52F10); powder("turmeric", 0xE59A05, 3); powder("cumin", 0x9A6A2E, 2); powder("curry_powder", 0xC98612, 0); powder("cinnamon", 0x8E4718)
powder("black_pepper", 0x4A3F35); powder("ground_spice", 0x8A5A30, 0); powder("chilli_powder", 0xA81F0C, 3); powder("ground_almond", 0xE9D6AE, 3); powder("yeast", 0xD9B878, 3); powder("gelatine", 0xF0E3C4, 0); powder("baking_powder", 0xF7F6F1, 2)
heap("rice", flat("ricew", 0xF7F2E2, 0.3, 0.4), 0.038, 620, 0, flat_=(2.1, 0.8, 0.8))
heap("breadcrumbs", flat("crumb", 0xE0B068, 0.75), 0.05, 380, 3, flat_=(1.3, 1, 0.8))
heap("oats", flat("oat", 0xD9C08C, 0.8), 0.075, 240, 0, flat_=(1.3, 1, 0.22))
heap("lentils", flat("lentil", 0xC8692C, 0.35, 0.3), 0.06, 330, 1, flat_=(1, 1, 0.45))
heap("beans", peel("kbean", 0x7C1F1A, 0x4A0C0A, 3, 0.18, 0.8), 0.095, 150, 1, flat_=(1.55, 1, 0.85))
heap("white_beans", flat("wbean", 0xEFE3C4, 0.2, 0.7), 0.095, 150, 3, flat_=(1.55, 1, 0.85))
heap("chickpeas", speckle("chickpea", 0xE0B265, 0xB07C34, 0.02, 0.42, 0.2, 0.6), 0.1, 130, 0)
heap("peas", flat("pea", 0x74AE2C, 0.22, 0.6), 0.088, 160, 1)
heap("sesame_seeds", flat("sesame", 0xF0DDB2, 0.35, 0.3), 0.032, 520, 3, flat_=(1.7, 1, 0.5))
heap("seeds", flat("seeds", 0x5C5A36, 0.4, 0.2), 0.04, 420, 1, flat_=(1.8, 1, 0.55))
heap("peppercorns", speckle("pcorn", 0x2C241E, 0x0E0A08, 0.05, 0.6, 0.0, 2.0), 0.07, 220, 1)
heap("chilli_flakes", flat("cflake", 0xB52512, 0.45, 0.2), 0.055, 260, 1, flat_=(1.2, 1, 0.18))
heap("almonds", speckle("almond", 0xB87636, 0x7A4418, 0.03, 0.55, 0.0, 1.2), 0.13, 80, 3, flat_=(1.6, 0.95, 0.55))
heap("walnuts", speckle("walnut", 0xA87038, 0x5C3414, 0.06, 0.5, 0.1, 2.6), 0.15, 62, 0, flat_=(1.2, 1.05, 0.8))
heap("hazelnuts", speckle("hazel", 0x9C5E2C, 0xD9A868, 0.02, 0.35, 0.3, 0.6), 0.13, 76, 3)
heap("pistachios", speckle("pista", 0x93A848, 0x6E3A52, 0.06, 0.4, 0.2, 1.0), 0.1, 130, 1, flat_=(1.5, 0.9, 0.85))
heap("cashews", flat("cashew", 0xE8C88C, 0.35, 0.3), 0.11, 100, 0, flat_=(1.9, 0.9, 0.75))
heap("peanuts", speckle("peanut", 0xD09A52, 0x9A6428, 0.02, 0.4, 0.25, 0.8), 0.11, 110, 0, flat_=(1.45, 1, 0.9))
heap("dates", peel("date", 0x5A2A10, 0x2E1206, 9, 0.28, 0.6), 0.15, 55, 3, flat_=(1.8, 1, 0.9))
def creamy(name, hexa, rough=0.14, glaze=1, chunks=None):
    def make(root):
        bowl_shell(root, 0.85, BOWLS[glaze]); m = flat("cr_" + name, hexa, rough, 1.0)
        obj("cream", lathe([(0.001, 0.47), (0.2, 0.49), (0.45, 0.43), (0.65, 0.46), (0.83, 0.42)], seg=72, bumps=0.09, freq=2.2, mats=[m]), [m], parent=root)
        pts = [(math.cos(a) * r, math.sin(a) * r, 0.49 + 0.035 * math.sin(a * 0.9)) for a, r in [(k * 0.55, 0.06 + k * 0.03) for k in range(20)]]
        tube(pts, lambda t: 0.052 * math.sin(math.pi * min(0.98, t * 0.9 + 0.05)), m, seg=12, parent=root)
        if chunks:
            g = random.Random(2)
            for i in range(14): ball((g.uniform(-0.5, 0.5), g.uniform(-0.5, 0.5), 0.49), g.uniform(0.04, 0.09), flat("chnk" + name, chunks, 0.3, 0.6), root, bumps=0.2, sub=2)
    model(name, make)
creamy("cream", 0xFBF5E4); creamy("yoghurt", 0xFAF8F0, 0.18, 0); creamy("mayonnaise", 0xF6E7AE, 0.14, 3); creamy("custard", 0xF5CF55, 0.1, 0); creamy("tahini", 0xC9A060, 0.12, 1); creamy("hummus", 0xDFC48A, 0.3, 2)
creamy("salsa", 0xB52A14, 0.16, 1, 0xE8641E); creamy("pesto", 0x55701C, 0.2, 1, 0xC9B26A); creamy("passata", 0xB3200E, 0.12, 1); creamy("curry_paste", 0xA8350C, 0.35, 3, 0x6E1E06); creamy("miso", 0xB27A34, 0.4, 0); creamy("mustard", 0xD9A310, 0.14, 3); creamy("ketchup", 0xA81208, 0.1, 1)

# ---------- bottles, jars and tins ----------
def glassy(name, hexa): return flat("gl_" + name, hexa, 0.04, 1.0)
def label(root, r, z0, z1, hexa):
    obj("label", lathe([(r, z0), (r + 0.004, (z0 + z1) / 2), (r, z1)], seg=64, mats=[flat(f"lab{hexa}", hexa, 0.7)]), [flat(f"lab{hexa}", hexa, 0.7)], parent=root)
    for z in (z0 + 0.06, z1 - 0.06): obj("line", lathe([(r + 0.006, z), (r + 0.006, z + 0.018)], seg=64, mats=[BRASS]), [BRASS], parent=root)
def bottle(name, liquid, tag, tall=1.9, wide=0.42, neck=0.13, cap=None):
    def make(root):
        m = glassy(name, liquid)
        pr = [(0.001, 0.0), (wide * 0.92, 0.0), (wide, 0.06), (wide, tall * 0.58), (wide * 0.7, tall * 0.7), (neck, tall * 0.78), (neck, tall * 0.95), (neck * 1.18, tall * 0.96), (neck * 1.18, tall), (0.001, tall)]
        obj("bottle", lathe(pr, seg=64, mats=[m]), [m], parent=root)
        label(root, wide + 0.004, tall * 0.16, tall * 0.46, tag)
        c = cap or WOODY
        obj("cap", lathe([(0.001, tall), (neck * 1.1, tall), (neck * 1.1, tall + 0.14), (0.001, tall + 0.14)], seg=32, mats=[c]), [c], parent=root)
    model(name, make)
bottle("olive_oil", 0x8A8410, 0xEDE4C8, 2.0); bottle("oil", 0xC9A21C, 0xF2F0E4, 1.8); bottle("vinegar", 0x8A4A1C, 0xE9E0C8, 1.7, 0.36); bottle("balsamic", 0x2A0E08, 0xC9B276, 1.6, 0.38)
bottle("red_wine", 0x3A0614, 0xE9E2D0, 2.3, 0.4, 0.14); bottle("white_wine", 0xB3A548, 0x22303E, 2.3, 0.4, 0.14); bottle("spirits", 0x9A5210, 0x1E1A18, 1.8, 0.46, 0.16, BRASS)
bottle("soy_sauce", 0x231006, 0xB5261A, 1.5, 0.36, 0.14, flat("capred", 0xB5261A, 0.3, 0.5)); bottle("fish_sauce", 0x8E4608, 0xE9C84A, 1.7, 0.3, 0.12); bottle("extract", 0x3A1A08, 0xF0E6CC, 0.9, 0.26, 0.12, BRASS)
def jug(name, liquid, rough=0.1):
    def make(root):
        m = speckle("jug_" + name, 0xEFEAE0, 0x8A7A66, 0.004, 0.14, 0.8, 0.2)
        pr = [(0.001, 0.0), (0.46, 0.0), (0.56, 0.18), (0.58, 0.6), (0.44, 1.05), (0.5, 1.32), (0.53, 1.35), (0.46, 1.33), (0.4, 1.06), (0.001, 1.06)]
        obj("jug", lathe(pr, seg=72, mats=[m]), [m], parent=root)
        lq = flat("lq_" + name, liquid, rough, 1.0)
        obj("liquid", lathe([(0.001, 1.22), (0.44, 1.22)], seg=56, mats=[lq]), [lq], parent=root)
        tube([(-0.44, 0, 1.2), (-0.92, 0, 1.05), (-0.86, 0, 0.55), (-0.54, 0, 0.42)], 0.085, m, parent=root)
        tube([(0.42, 0, 1.22), (0.6, 0, 1.33), (0.7, 0, 1.36)], lambda t: 0.13 * (1 - 0.7 * t), m, parent=root)
    model(name, make)
jug("milk", 0xFAF8F2); jug("stock", 0x9C6414, 0.05); jug("water", 0x9FB8C4, 0.02); jug("buttermilk", 0xF4EDD6); jug("juice", 0xF0901A, 0.06); jug("coffee", 0x2A1508, 0.06)
def jar(name, inside, lid, chunks=False):
    def make(root):
        m = glassy(name, inside)
        obj("jar", lathe([(0.001, 0.0), (0.5, 0.0), (0.58, 0.1), (0.58, 0.95), (0.5, 1.08), (0.46, 1.12), (0.46, 1.2), (0.001, 1.2)], seg=64, mats=[m]), [m], parent=root)
        label(root, 0.585, 0.3, 0.75, 0xF2ECDC)
        lm = flat("lid" + name, lid, 0.3, 0.4, 0.9)
        obj("lid", lathe([(0.001, 1.18), (0.52, 1.18), (0.53, 1.21), (0.53, 1.38), (0.49, 1.41), (0.001, 1.41)], seg=64, mats=[lm]), [lm], parent=root)
    model(name, make)
jar("honey", 0xD98A0A, 0xC9A45C); jar("syrup", 0x7A3A06, 0xB0B2B6); jar("jam", 0x8E0C1E, 0xD9D0C0); jar("paste_jar", 0x7A1F0C, 0x2A2C30); jar("pickles", 0x6E7A1E, 0xC9A45C); jar("jar", 0x8A6A3A, 0xB0B2B6)
def tin(name, tag, inner):
    def make(root):
        for r, z, h in ((0.55, 0.0, 1.25),):
            obj("can", lathe([(0.001, 0), (r, 0), (r + 0.025, 0.03), (r, 0.07), (r, h - 0.07), (r + 0.025, h - 0.03), (r, h), (r - 0.05, h - 0.05), (0.001, h - 0.06)], seg=72, mats=[STEEL]), [STEEL], parent=root)
            label(root, r + 0.008, 0.12, h - 0.12, tag)
        ball((0.02, -0.56, 0.62), 0.2, inner, root, squash=(1, 0.12, 1))
    model(name, make)
tin("tinned_tomatoes", 0xB5201A, TOMATO_SKIN); tin("coconut_milk", 0x2F6E5A, flat("coco", 0xF6F0E0, 0.3, 0.4)); tin("tin", 0x2C4A6E, flat("tingold", 0xE0A83A, 0.3, 0.4))
def coconut(root):
    ball((-0.35, 0, 0.6), 0.62, peel("coconut", 0x6B4220, 0x3E230E, 18, 0.9, 0.0, 0.03), root, bumps=0.09, freq=6, sub=5)
    obj("half", lathe([(0.001, 0), (0.45, 0.08), (0.6, 0.42), (0.52, 0.44), (0.4, 0.18), (0.001, 0.12)], seg=56, mats=[flat("cocoflesh", 0xF8F5EA, 0.4, 0.2)]), [flat("cocoflesh", 0xF8F5EA, 0.4, 0.2)], parent=root).location = (0.75, -0.25, 0)
model("coconut", coconut)
def cinnamon_sticks(root):
    m = peel("cinstick", 0x9A5524, 0x5E2E0E, 12, 0.7, 0.0)
    for i, (y, z) in enumerate(((-0.18, 0.11), (0.16, 0.11), (0.0, 0.3))):
        tube([(-0.85, y, z), (0, y + 0.03, z), (0.85, y - 0.02, z)], 0.12, m, seg=16, parent=root, cap=False)
        tube([(-0.85, y, z), (0.85, y - 0.02, z)], 0.055, m, seg=10, parent=root, cap=False)
model("cinnamon_stick", cinnamon_sticks)
def anise(root):
    m = peel("anise", 0x6B3618, 0x3A1A08, 6, 0.55, 0.1)
    for x, y, yaw in ((-0.35, -0.1, 0.2), (0.4, 0.18, 0.9)):
        for i in range(8): leaflet((x, y, 0.07), 0.36, 0.085, m, root, yaw=yaw + i * math.tau / 8, cup=0.9, curl=0.06)
        ball((x, y, 0.1), 0.08, m, root, sub=3)
model("star_anise", anise)
def vanilla(root):
    m = peel("vanilla", 0x2C160A, 0x120702, 7, 0.32, 0.5)
    for y in (-0.14, 0.05, 0.22): tube([(-1.1, y, 0.05), (-0.2, y + 0.12, 0.06), (0.5, y - 0.07, 0.05), (1.1, y + 0.02, 0.06)], lambda t: 0.042 * (1 - 0.3 * abs(t - 0.5)), m, seg=9, parent=root)
model("vanilla", vanilla)

# ---------- bread, pasta and pastry ----------
CRUST = speckle("crust", 0xB9701F, 0x7A430C, 0.02, 0.62, 0.05, 2.2)
CRUMB = speckle("crumbin", 0xF3E0B4, 0xDDBE84, 0.03, 0.85, 0.0, 2.4)
def loaf(root):
    ball((-0.15, 0, 0.42), 0.6, CRUST, root, squash=(1.65, 1.0, 0.82), bumps=0.05, freq=1.6, sub=5)
    for i in range(3): tube([(-0.75 + i * 0.5, -0.38, 0.82), (-0.55 + i * 0.5, 0.0, 0.92), (-0.35 + i * 0.5, 0.38, 0.82)], lambda t: 0.055 * math.sin(math.pi * max(0.04, min(0.96, t))), CRUMB, parent=root)
    for k in range(2):
        s = extrude_outline([(-0.45, -0.4), (0.45, -0.4), (0.5, 0.05), (0.32, 0.42), (0, 0.5), (-0.32, 0.42), (-0.5, 0.05)], 0.17, [CRUMB], name="slice", parent=root, bw=0.035)
        e = tube([(-0.45, -0.4, 0.085), (-0.5, 0.05, 0.085), (-0.32, 0.42, 0.085), (0, 0.5, 0.085), (0.32, 0.42, 0.085), (0.5, 0.05, 0.085), (0.45, -0.4, 0.085)], 0.06, CRUST, parent=root)
        for o in (s, e): o.location.x += 1.15 + k * 0.2; o.location.y -= k * 0.35; o.location.z += k * 0.12
model("bread", loaf)
def buns(root):
    for x, y in ((-0.5, -0.15), (0.45, -0.25), (0.05, 0.55)):
        ball((x, y, 0.27), 0.4, CRUST, root, squash=(1, 1, 0.72), bumps=0.03, sub=5)
        for i in range(30): ball((x + math.cos(i * 2.399) * 0.26 * math.sqrt(i / 30), y + math.sin(i * 2.399) * 0.26 * math.sqrt(i / 30), 0.555 - 0.07 * i / 30), 0.022, flat("sesame", 0xF0DDB2, 0.35, 0.3), root, squash=(1.6, 1, 0.6), sub=1)
model("buns", buns)
def stack(name, mat, r, n, h):
    def make(root):
        g = random.Random(n)
        for i in range(n):
            o = obj("disc", lathe([(0.001, 0), (r * 0.97, 0), (r, h / 2), (r * 0.97, h), (0.001, h)], seg=72, bumps=0.025, freq=3, mats=[mat], seed=i), [mat], parent=root)
            o.location = (g.uniform(-0.05, 0.05), g.uniform(-0.05, 0.05), i * h * 1.12); o.rotation_euler.z = g.random() * 6
    model(name, make)
stack("tortilla", speckle("tortilla", 0xEFD9A4, 0xA8702C, 0.014, 0.8, 0.0, 1.0), 0.9, 5, 0.055)
stack("biscuits", speckle("biscuit", 0xC98A3C, 0x8A5416, 0.03, 0.75, 0.0, 2.0), 0.46, 6, 0.13)
stack("pancetta_slices", marbled("pancetta", 0xB85048, 0xF4DCCC, 9), 0.5, 7, 0.035)
def pastry(root):
    m = speckle("pastry", 0xF4DC9E, 0xE5C574, 0.012, 0.55, 0.15, 0.6)
    extrude_outline(rounded_rect(2.0, 1.4, 0.05), 0.08, [m], name="sheet", parent=root, bw=0.02)
    tube([(-1.02, -0.72, 0.14), (-1.02, 0, 0.14), (-1.02, 0.72, 0.14)], 0.17, m, parent=root)
model("pastry", pastry)
def sponge(root):
    cake = speckle("sponge", 0xE9B458, 0xC98E30, 0.03, 0.8, 0.0, 2.0)
    for z, h, mm in ((0, 0.32, cake), (0.32, 0.09, flat("jamfill", 0x9A0E22, 0.12, 1.0)), (0.41, 0.09, flat("creamfill", 0xFBF3E0, 0.3, 0.4)), (0.5, 0.32, cake)):
        o = extrude_outline([(-0.7, -0.55), (0.85, 0.0), (-0.7, 0.55)], h, [mm], name="layer", parent=root, bw=0.025); o.location.z = z
    for i in range(160): ball((-0.55 + (i % 13) * 0.07 + random.Random(i).uniform(-0.02, 0.02), random.Random(i * 3).uniform(-0.3, 0.3) * (1 - (i % 13) / 15), 0.825), 0.014, flat("icing", 0xFFFFFF, 0.7), root, sub=1)
model("cake", sponge)
def spaghetti(root):
    m = flat("spag", 0xEAC15A, 0.35, 0.35); g = random.Random(2)
    for i in range(110):
        a = i * 2.399; d = 0.2 * math.sqrt(i / 110); y, z = math.cos(a) * d, 0.22 + math.sin(a) * d
        tube([(-1.15 + g.uniform(-0.04, 0.04), y, z), (0, y * 0.8, z * 0.95), (1.15 + g.uniform(-0.04, 0.04), y * 1.25, z)], 0.016, m, seg=5, parent=root)
    tube([(0.0, math.cos(t) * 0.22, 0.22 + math.sin(t) * 0.22) for t in [k / 12 * math.tau for k in range(13)]], 0.028, flat("twine", 0xB5482A, 0.8), seg=7, parent=root, cap=False)
model("spaghetti", spaghetti)
def noodle_nest(name, hexa, w, n):
    def make(root):
        m = flat("nd_" + name, hexa, 0.28, 0.6); g = random.Random(len(name))
        for x0, y0 in ((-0.52, 0), (0.52, -0.1)):
            for i in range(n):
                a0 = g.random() * 6.28; r = g.uniform(0.16, 0.45)
                tube([(x0 + math.cos(a0 + k * 0.55) * r, y0 + math.sin(a0 + k * 0.55) * r, 0.05 + (i / n) * 0.34 + g.uniform(-0.02, 0.02)) for k in range(8)], w, m, seg=6, parent=root)
    model(name, make)
noodle_nest("noodles", 0xF0D27A, 0.022, 34); noodle_nest("rice_noodles", 0xF6F1E2, 0.016, 40); noodle_nest("tagliatelle", 0xE8B844, 0.038, 22)
def penne(root):
    m = flat("penne", 0xE9B84A, 0.38, 0.3); g = random.Random(6)
    for i in range(46):
        a = i * 2.399; d = 0.75 * math.sqrt(i / 46); x, y, yaw = math.cos(a) * d, math.sin(a) * d, g.random() * 6.28
        z = 0.1 + (0.75 - d) * 0.3
        p0 = (x - math.cos(yaw) * 0.19, y - math.sin(yaw) * 0.19, z + g.uniform(-0.03, 0.03)); p1 = (x + math.cos(yaw) * 0.19, y + math.sin(yaw) * 0.19, z + g.uniform(-0.03, 0.03))
        tube([p0, p1], 0.092, m, seg=14, parent=root, cap=False); tube([p0, p1], 0.055, m, seg=10, parent=root, cap=False)
model("penne", penne)

# ---------- tools ----------
def whisk(root):
    for i in range(9):
        a = i / 9 * math.pi
        tube([(0, 0, 0.0), (0.45, math.cos(a) * 0.36, math.sin(a) * 0.36), (0.95, math.cos(a) * 0.14, math.sin(a) * 0.14), (1.05, 0, 0)], 0.017, STEEL, seg=7, parent=root)
        tube([(0, 0, 0.0), (0.45, -math.cos(a) * 0.36, -math.sin(a) * 0.36), (0.95, -math.cos(a) * 0.14, -math.sin(a) * 0.14), (1.05, 0, 0)], 0.017, STEEL, seg=7, parent=root)
    tube([(1.0, 0, 0), (1.6, 0, 0), (2.2, 0, 0)], lambda t: 0.1 + 0.03 * t, HANDLE, parent=root)
model("whisk", whisk)
def rolling_pin(root):
    tube([(-1.2, 0, 0.3), (0, 0, 0.3), (1.2, 0, 0.3)], 0.3, WOOD, seg=48, parent=root)
    for s in (-1, 1): tube([(s * 1.18, 0, 0.3), (s * 1.45, 0, 0.3), (s * 1.75, 0, 0.3)], lambda t: 0.1 + 0.05 * t * t, WOOD, seg=28, parent=root)
model("rolling_pin", rolling_pin)
def grater(root):
    m = STEEL
    for s in (-1, 1): tube([(s * 0.42, 0, 0), (s * 0.3, 0, 1.0), (s * 0.24, 0, 1.55)], 0.045, m, seg=10, parent=root)
    o = extrude_outline([(-0.42, 0), (0.42, 0), (0.24, 1.55), (-0.24, 1.55)], 0.035, [m], name="face", parent=root, bw=0.006); o.rotation_euler.x = math.radians(90); o.location.y = 0.018
    for i in range(9):
        for j in range(5 - i // 4):
            ball(((j - (4 - i // 4) / 2) * 0.13 + (i % 2) * 0.03, -0.035, 0.16 + i * 0.15), 0.042, flat("hole", 0x15161A, 0.4), root, squash=(1, 0.35, 1.3), sub=2)
    tube([(-0.24, 0, 1.55), (-0.2, 0, 1.92), (0.2, 0, 1.92), (0.24, 0, 1.55)], 0.075, HANDLE, parent=root)
model("grater", grater)
def sieve(root):
    for k in range(9):
        a = k / 9 * math.pi
        tube([(math.cos(a) * 0.72, math.sin(a) * 0.72, 0.6), (math.cos(a) * 0.5, math.sin(a) * 0.5, 0.2), (0, 0, 0.04), (-math.cos(a) * 0.5, -math.sin(a) * 0.5, 0.2), (-math.cos(a) * 0.72, -math.sin(a) * 0.72, 0.6)], 0.009, STEEL, seg=5, parent=root)
    for r, z in ((0.3, 0.09), (0.52, 0.23), (0.66, 0.42), (0.73, 0.6)):
        tube([(math.cos(t) * r, math.sin(t) * r, z) for t in [k / 24 * math.tau for k in range(25)]], 0.009 if r < 0.7 else 0.045, STEEL, seg=8, parent=root, cap=False)
    tube([(0.72, 0, 0.6), (1.4, 0, 0.64), (2.0, 0, 0.66)], 0.07, HANDLE, parent=root)
model("sieve", sieve)
def masher(root):
    for y in (-0.36, -0.12, 0.12, 0.36): tube([(-0.4, y, 0.06), (0.4, y, 0.06)], 0.05, STEEL, parent=root)
    for x in (-0.4, 0.4): tube([(x, -0.38, 0.06), (x, 0.38, 0.06)], 0.05, STEEL, parent=root)
    for x in (-0.4, 0.4): tube([(x, 0, 0.08), (x * 0.5, 0, 0.55), (0, 0, 0.8)], 0.04, STEEL, parent=root)
    tube([(0, 0, 0.78), (0, 0, 1.4), (0, 0, 2.0)], lambda t: 0.09 + 0.04 * t, HANDLE, parent=root)
model("masher", masher)
def ladle(root):
    obj("cup", lathe([(0.001, 0), (0.3, 0.04), (0.42, 0.2), (0.45, 0.34), (0.42, 0.35), (0.38, 0.22), (0.26, 0.09), (0.001, 0.06)], seg=64, mats=[STEEL]), [STEEL], parent=root)
    tube([(0.42, 0, 0.3), (0.85, 0, 0.75), (1.4, 0, 1.3), (1.8, 0, 1.55)], lambda t: 0.055, STEEL, parent=root)
model("ladle", ladle)
def tongs(root):
    for s in (-1, 1):
        tube([(1.3, 0, 0.1), (0.4, s * 0.16, 0.1), (-0.7, s * 0.34, 0.1), (-1.0, s * 0.3, 0.1)], 0.05, STEEL, parent=root)
        ball((-1.08, s * 0.28, 0.1), 0.15, STEEL, root, squash=(1.3, 1, 0.3))
    tube([(1.3, -0.04, 0.1), (1.42, 0, 0.1), (1.3, 0.04, 0.1)], 0.075, HANDLE, parent=root)
model("tongs", tongs)
def brush(root):
    tube([(-0.2, 0, 0.14), (0.7, 0, 0.16), (1.5, 0, 0.16)], lambda t: 0.09 + 0.02 * t, WOOD, parent=root)
    o = extrude_outline(rounded_rect(0.28, 0.52, 0.04), 0.14, [STEEL], name="collar", parent=root, bw=0.03); o.location = (-0.25, 0, 0.07)
    g = random.Random(4)
    for i in range(70):
        y = -0.23 + (i % 14) * 0.035; z = 0.1 + (i // 14) * 0.022
        tube([(-0.36, y, z), (-0.75, y * 1.1 + g.uniform(-0.015, 0.015), z - 0.05)], 0.012, flat("bristle", 0xD9B57A, 0.6), seg=5, parent=root)
model("brush", brush)
def mortar(root):
    m = speckle("granite", 0x6E6C6A, 0x22201F, 0.1, 0.55, 0.1, 2.0)
    obj("bowl", lathe([(0.001, 0.2), (0.4, 0.28), (0.62, 0.52), (0.68, 0.85), (0.8, 0.9), (0.86, 0.8), (0.8, 0.4), (0.6, 0.14), (0.5, 0.0), (0.001, 0.0)], seg=72, mats=[m]), [m], parent=root)
    tube([(0.05, 0.02, 0.34), (0.45, 0.1, 0.9), (0.85, 0.2, 1.5)], lambda t: 0.2 - 0.09 * t, m, parent=root); ball((0.05, 0.02, 0.36), 0.21, m, root)
model("mortar", mortar)
def tray(root):
    extrude_outline(rounded_rect(3.4, 2.4, 0.18), 0.06, [IRON], name="base", parent=root, bw=0.02)
    rim = [(x, y, 0.19) for x, y in rounded_rect(3.42, 2.42, 0.2, 6)]; rim.append(rim[0])
    tube(rim, 0.075, IRON, seg=10, parent=root, cap=False)
    for x, y in ((0, -1.21), (0, 1.21)): extrude_outline(rounded_rect(3.3, 0.04, 0.01), 0.19, [IRON], name="wall", parent=root, bw=0.008).location = (x, y, 0)
    for x in (-1.71, 1.71): extrude_outline(rounded_rect(0.04, 2.3, 0.01), 0.19, [IRON], name="wall", parent=root, bw=0.008).location = (x, 0, 0)
model("baking_tray", tray)
def cake_tin(root):
    obj("tin", lathe([(0.001, 0.03), (1.0, 0.03), (1.06, 0.62), (1.12, 0.66), (1.15, 0.62), (1.08, 0.58), (1.04, 0.0), (0.001, 0.0)], seg=96, mats=[IRON]), [IRON], parent=root)
model("cake_tin", cake_tin)
def mixing_bowl(root):
    obj("bowl", lathe([(0.001, 0.08), (0.7, 0.1), (1.25, 0.45), (1.5, 1.05), (1.57, 1.1), (1.6, 1.04), (1.38, 0.42), (0.85, 0.0), (0.001, 0.0)], seg=96, mats=[STEEL]), [STEEL], parent=root)
model("mixing_bowl", mixing_bowl)
def blender_(root):
    body = flat("blbody", 0x23252A, 0.22, 0.8, 0.2)
    obj("base", lathe([(0.001, 0), (0.78, 0), (0.82, 0.08), (0.62, 0.7), (0.56, 0.78), (0.001, 0.78)], seg=64, mats=[body]), [body], parent=root)
    obj("jug", lathe([(0.42, 0.78), (0.5, 0.86), (0.7, 2.25), (0.73, 2.28), (0.68, 2.27), (0.48, 0.9), (0.001, 0.88)], seg=64, mats=[STEEL]), [STEEL], parent=root)
    obj("lid", lathe([(0.001, 2.27), (0.75, 2.27), (0.74, 2.42), (0.3, 2.48), (0.26, 2.62), (0.001, 2.62)], seg=64, mats=[body]), [body], parent=root)
    ball((0, -0.74, 0.3), 0.13, BRASS, root, squash=(1, 0.5, 1))
    tube([(0.62, 0, 2.05), (1.05, 0, 1.9), (0.98, 0, 1.3), (0.55, 0, 1.15)], 0.09, body, parent=root)
model("blender", blender_)
def oven(root):
    case = flat("ovcase", 0x2A2C31, 0.24, 0.7, 0.3)
    for w, h, x, z in ((3.4, 0.45, 0, 2.3), (3.4, 0.3, 0, 0), (0.35, 2.0, -1.53, 0.3), (0.35, 2.0, 1.53, 0.3)):
        o = extrude_outline(rounded_rect(w, 2.0, 0.08), h, [case], name="case", parent=root, bw=0.05); o.location = (x, 0, z)
    back = extrude_outline(rounded_rect(2.75, 0.12, 0.02), 2.0, [flat("ovin", 0x14100E, 0.7)], name="back", parent=root, bw=0.01); back.location = (0, 0.92, 0.3)
    glow = flat("element", 0xFF6A1E, 0.4)
    for y in (-0.45, 0.0, 0.45): tube([(-1.35, y, 0.36), (1.35, y, 0.36)], 0.035, glow, parent=root)
    for z in (1.15,):
        for y in (-0.7, -0.35, 0.0, 0.35, 0.7): tube([(-1.38, y, z), (1.38, y, z)], 0.022, STEEL, seg=8, parent=root)
    for x in (-1.0, 0.0, 1.0): ball((x, -1.0, 2.52), 0.14, STEEL, root, squash=(1, 0.6, 1))
    tube([(-1.1, -1.12, 2.22), (1.1, -1.12, 2.22)], 0.065, STEEL, parent=root)
model("oven", oven)
def peeler(root):
    tube([(0.1, 0, 0.12), (0.8, 0, 0.14), (1.45, 0, 0.12)], lambda t: 0.11 + 0.035 * math.sin(math.pi * t), HANDLE, parent=root)
    for s in (-1, 1): tube([(0.12, s * 0.07, 0.12), (-0.25, s * 0.25, 0.12), (-0.62, s * 0.25, 0.12)], 0.04, STEEL, parent=root)
    o = extrude_outline(rounded_rect(0.11, 0.52, 0.02), 0.025, [BLADE], name="edge", parent=root, bw=0.005); o.location = (-0.55, 0, 0.11); o.rotation_euler.y = 0.35
model("peeler", peeler)
def thermometer(root):
    tube([(-1.1, 0, 0.1), (0.2, 0, 0.1)], lambda t: 0.012 + 0.028 * min(1, t * 6), STEEL, parent=root)
    o = extrude_outline(rounded_rect(1.0, 0.42, 0.18), 0.2, [flat("thbody", 0xB52A18, 0.22, 0.8)], name="body", parent=root, bw=0.08); o.location = (0.7, 0, 0)
    s = extrude_outline(rounded_rect(0.5, 0.26, 0.05), 0.03, [flat("lcd", 0xBFD9C0, 0.1, 1.0)], name="screen", parent=root, bw=0.008); s.location = (0.68, 0, 0.19)
model("thermometer", thermometer)
def piping(root):
    cloth = speckle("cloth", 0xF1EBDD, 0xD9CFBB, 0.02, 0.75, 0.0, 1.4)
    obj("bag", lathe([(0.001, 0.32), (0.1, 0.34), (0.36, 0.9), (0.55, 1.5), (0.45, 1.8), (0.16, 1.95), (0.22, 2.2), (0.001, 2.15)], seg=56, bumps=0.07, freq=2.4, mats=[cloth]), [cloth], parent=root)
    obj("tip", lathe([(0.04, 0.0), (0.14, 0.34), (0.001, 0.35)], seg=16, mats=[STEEL], ridges=16, ridge_amp=0.18), [STEEL], parent=root)
model("piping_bag", piping)
def timer_(root):
    obj("body", lathe([(0.001, 0), (0.6, 0.0), (0.68, 0.1), (0.68, 0.3), (0.6, 0.38), (0.001, 0.4)], seg=64, mats=[flat("tmred", 0xC42E1A, 0.18, 0.9)]), [flat("tmred", 0xC42E1A, 0.18, 0.9)], parent=root)
    obj("face", lathe([(0.001, 0.41), (0.46, 0.41)], seg=64, mats=[GLAZE]), [GLAZE], parent=root)
    tube([(0, 0, 0.44), (0.18, 0.24, 0.44)], 0.022, IRON, parent=root); ball((0, 0, 0.45), 0.07, BRASS, root)
    for i in range(12): ball((math.cos(i * math.pi / 6) * 0.38, math.sin(i * math.pi / 6) * 0.38, 0.42), 0.025, IRON, root, sub=1)
model("kitchen_timer", timer_)
def fridge(root):
    m = flat("fridge", 0xE9ECEA, 0.16, 0.8)
    extrude_outline(rounded_rect(1.7, 1.3, 0.2), 1.9, [m], name="bottom", parent=root, bw=0.09)
    o = extrude_outline(rounded_rect(1.7, 1.3, 0.2), 1.1, [m], name="top", parent=root, bw=0.09); o.location.z = 1.95
    for z0, z1 in ((0.9, 1.7), (2.1, 2.6)): tube([(-0.62, -0.72, z0), (-0.62, -0.74, z1)], 0.05, STEEL, parent=root)
model("fridge", fridge)

def pineapple(root):
    skin_ = peel("pineskin", 0xC98A1C, 0x6E4A10, 9, 0.55, 0.15, 0.02)
    obj("body", lathe([(max(0.001, 0.55 * math.sin(math.pi * min(1, max(0.02, i / 36 * 0.94 + 0.03))) ** 0.35), 1.5 * i / 36) for i in range(37)], seg=64, mats=[skin_]), [skin_], parent=root)
    for i in range(70):
        t = 0.1 + 0.8 * i / 70; a = i * 2.399; rr = 0.55 * math.sin(math.pi * (t * 0.94 + 0.03)) ** 0.35
        ball((math.cos(a) * rr, math.sin(a) * rr, 1.5 * t), 0.075, flat("eyes", 0x8A5A14, 0.5), root, squash=(1, 1, 0.7), sub=2)
    g = random.Random(5); leafm = peel("pineleaf", 0x3F6E2A, 0x8AA85A, 8, 0.5, 0.15)
    for i in range(20): leaflet((0, 0, 1.45), g.uniform(0.55, 1.0), 0.11, leafm, root, yaw=i * 2.399, tilt=g.uniform(0.55, 1.35), curl=-0.12, cup=0.3)
model("pineapple", pineapple)
def skewers(root):
    for k in range(3):
        y = (k - 1) * 0.36
        tube([(-1.3, y, 0.2), (0, y, 0.2), (1.3, y, 0.2)], lambda t: 0.028 * min(1, (1 - t) * 8 + 0.1), flat("bamboo", 0xD9B57A, 0.6), seg=8, parent=root)
        for i, m in enumerate((POULTRY, PEPPER_SKIN, ONION_CUT, POULTRY, PEPPER_SKIN)):
            ball((-0.6 + i * 0.3, y, 0.2), 0.15, m, root, squash=(0.9, 1, 1), bumps=0.18, sub=3)
model("skewer", skewers)
def pan_lid(root):
    obj("lid", lathe([(0.001, 0.46), (0.9, 0.38), (1.55, 0.14), (1.78, 0.08), (1.8, 0.0), (1.72, 0.0), (1.5, 0.1), (0.001, 0.4)], seg=96, mats=[STEEL]), [STEEL], parent=root)
    tube([(-0.36, 0, 0.44), (-0.2, 0, 0.72), (0.2, 0, 0.72), (0.36, 0, 0.44)], 0.09, HANDLE, parent=root)
model("lid", pan_lid)
def scales(root):
    extrude_outline(rounded_rect(2.1, 2.3, 0.35), 0.3, [flat("scalebody", 0xE9E4D8, 0.2, 0.7)], name="base", parent=root, bw=0.11)
    o = obj("platter", lathe([(0.001, 0.34), (0.86, 0.34), (0.9, 0.38), (0.86, 0.42), (0.001, 0.42)], seg=72, mats=[STEEL]), [STEEL], parent=root); o.location.y = 0.22
    s = extrude_outline(rounded_rect(0.95, 0.38, 0.06), 0.03, [flat("lcd", 0xBFD9C0, 0.1, 1.0)], name="screen", parent=root, bw=0.008); s.location = (0, -0.86, 0.3)
model("scales", scales)
