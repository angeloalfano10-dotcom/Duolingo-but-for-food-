"""The details that make the main pieces look made by hand: roots, stems, gills, copper, pattern-welded steel."""
from kit import *
import hero
import pantry
from pantry import tube, ball, leaflet, flat, peel

def part(asset_name, prefix):
    return [c for c in ASSETS[asset_name].children if c.name.startswith(prefix)]
def slice_of(asset_name, i):
    return next(c for c in ASSETS[asset_name].children if c.name == f"{asset_name}_s{i}")

# ---------- textures ----------
def dimples(name, base, deep, count=260, strength=2.6, rough=0.24):
    g = np.random.default_rng(len(name)); pts = g.random((count, 2))
    d = np.full((N, N), 9.0)
    for px, py in pts:
        dx = np.minimum(np.abs(xx - px), 1 - np.abs(xx - px)); dy = np.minimum(np.abs(yy - py), 1 - np.abs(yy - py))
        d = np.minimum(d, dx * dx + dy * dy)
    h = np.sqrt(d); h = h / h.max()
    col = mix(lin(base), lin(deep), np.clip(h * 0.55 + fbm(N, 5, 4, 31) * 0.3, 0, 1))
    return material(name, image(name, col), rough=rough, metal=1.0, normal=normal_from(name + "_n", -h * h, strength * 6))

def damascus():
    warp = fbm(N, 5, 5, 41) * 3.2 + fbm(N, 14, 3, 42) * 0.8
    s = np.sin((yy * 16 + xx * 3 + warp * 2.2) * math.pi * 2) * 0.5 + 0.5
    t = np.clip((s - 0.35) * 2.4, 0, 1)
    col = mix(lin(0x8E9398), lin(0xEEF0F2), t)
    return material("damascus", image("damascus", col), rough=0.19, metal=1.0, normal=normal_from("damascus_n", t, 0.5))

COPPER = dimples("copper", 0xE89060, 0xA8501F)
DAMASCUS = damascus()
INDIGO = speckle("indigo", 0x24405F, 0x0D1826, 0.012, 0.16, 0.8, 0.25)

# ---------- cookware ----------
def clad(asset_name, outer_radius, mat):
    """Gives a pan or pot a copper outside, leaving the cooking surface and rim as they were."""
    body = part(asset_name, "body")[0]; me = body.data
    me.materials.append(mat); slot = len(me.materials) - 1
    uv = me.uv_layers.active.data
    for p in me.polygons:
        c = p.center; r = math.hypot(c.x, c.y); n = p.normal
        outward = (n.x * c.x + n.y * c.y) / max(r, 1e-6)
        if c.z < -0.04 or (r > outer_radius and outward > 0.25):
            p.material_index = slot
            for li in p.loop_indices: uv[li].uv = (uv[li].uv[0] * 1.6, uv[li].uv[1] * 3)

clad("pan", 1.72, COPPER)
clad("pot", 1.60, COPPER)
for o in ASSETS["knife"].children:
    if o.name.startswith("blade"):
        o.data.materials.clear(); o.data.materials.append(DAMASCUS)

# A brass end cap on the knife.
tube([(1.63, 0, 0.1), (1.69, 0, 0.27), (1.62, 0, 0.46)], 0.075, material("cap_brass", 0xC9A45C, 0.24, 1.0), parent=ASSETS["knife"])

def band(asset_name, r0, r1, z_min, mat):
    body = part(asset_name, "body")[0]; me = body.data
    me.materials.append(mat); slot = len(me.materials) - 1
    for p in me.polygons:
        c = p.center; r = math.hypot(c.x, c.y)
        if r0 <= r <= r1 and c.z > z_min and p.normal.z > 0.3: p.material_index = slot
band("plate", 1.86, 2.12, 0.1, INDIGO)

# A juice groove round the board.
groove = [(x, y, -0.036) for x, y in rounded_rect(4.75, 3.05, 0.3, 8)]
groove = [p for p in groove]; groove.append(groove[0])
tube(groove, 0.047, material("groove", 0x6B4020, 0.4), seg=10, parent=ASSETS["board"], cap=False)

# ---------- food ----------
DRY = peel("drystalk", 0xC9A66A, 0x8A6A36, 9, 0.75, 0.0)
ROOT = flat("roothair", 0xD9C49A, 0.8)

g = random.Random(12)
# Onion: a twist of dry skin at the neck, a beard of roots at the base, a flake peeling away.
tip = slice_of("onion", 8); base = slice_of("onion", 0)
for i in range(5):
    a = i * 1.26
    tube([(0.57, math.cos(a) * 0.05, 0.65 + math.sin(a) * 0.05), (0.72, math.cos(a) * 0.05, 0.66 + math.sin(a) * 0.05), (0.86 + g.random() * 0.12, math.cos(a + 1) * 0.12, 0.7 + math.sin(a + 1) * 0.12)],
         lambda t: 0.035 * (1 - t * 0.9), DRY, seg=8, parent=tip)
ball((-0.63, 0, 0.65), 0.1, ROOT, base, squash=(0.45, 1, 1), bumps=0.4)
for i in range(46):
    a = g.random() * math.tau; r = g.random() ** 0.5 * 0.11
    p0 = Vector((-0.64, math.cos(a) * r, 0.65 + math.sin(a) * r))
    p1 = p0 + Vector((-0.1 - g.random() * 0.08, math.cos(a) * 0.05, math.sin(a) * 0.05 - 0.02))
    p2 = p1 + Vector((-0.06 - g.random() * 0.1, g.uniform(-0.09, 0.09), g.uniform(-0.12, 0.04)))
    tube([p0, p1, p2], 0.006, ROOT, seg=4, parent=base, cap=False)
leaflet((-0.35, -0.55, 0.28), 0.6, 0.2, ONION_SKIN, slice_of("onion", 2), yaw=0.35, tilt=0.5, cup=0.5, curl=-0.15)

# Tomato: a green calyx and stalk.
crown = group("crown", (0.45, 0, 0.53)); crown.rotation_euler = (0, math.pi / 2, 0); crown.parent = slice_of("tomato", 5)
sepal = peel("sepal", 0x3F6B22, 0x6E9A3A, 6, 0.6, 0.0)
for i in range(7): leaflet((0, 0, 0.02), 0.34 + (i % 3) * 0.06, 0.07, sepal, crown, yaw=i * math.tau / 7, tilt=0.1, curl=0.35, cup=0.3)
tube([(0, 0, 0.0), (-0.02, 0.01, 0.14), (-0.14, 0.03, 0.24)], lambda t: 0.045 * (1 - 0.25 * t), sepal, seg=10, parent=crown)

# Pepper: a thick curved stalk on its shoulders.
stalk = peel("pstalk", 0x4E7A26, 0x2F5214, 8, 0.42, 0.3)
first = slice_of("pepper", 0)
ball((-0.66, 0, 0.62), 0.17, stalk, first, squash=(0.35, 1, 1))
tube([(-0.66, 0, 0.62), (-0.86, 0.01, 0.66), (-0.98, 0.04, 0.84)], lambda t: 0.09 * (1 - 0.35 * t), stalk, parent=first)

# Carrot: feathery greens and fine side roots.
first = slice_of("carrot", 0)
green = peel("frond", 0x4C8A26, 0x7FB84A, 5, 0.55, 0.1)
for s in range(7):
    a = (s - 3) * 0.2
    end = Vector((-1.33 - math.cos(a) * 0.95, math.sin(a) * 0.95, 0.28 + g.random() * 0.3))
    tube([(-1.32, 0, 0.24), (-1.65, math.sin(a) * 0.25, 0.36), end], lambda t: 0.03 * (1 - 0.7 * t), green, seg=6, parent=first)
    for k in range(9):
        p = Vector((-1.32, 0, 0.24)).lerp(end, 0.35 + k * 0.075); p.z += 0.05
        leaflet(p, 0.2, 0.035, green, first, yaw=math.pi + a + (1 if k % 2 else -1) * 0.9, tilt=g.uniform(0.1, 0.7), frill=0.35)
for i in range(16):
    x = g.uniform(-0.9, 0.9); a = g.random() * math.tau; r = 0.27 * (1 - 0.78 * ((x + 1.35) / 2.7) ** 1.5)
    p0 = Vector((x, math.cos(a) * r, 0.24 + math.sin(a) * r)); out = Vector((0.08, math.cos(a), math.sin(a)))
    tube([p0, p0 + out * 0.05, p0 + out * 0.09 + Vector((0.05, 0, -0.03))], 0.005, ROOT, seg=4, parent=slice_of("carrot", min(13, max(0, int((x + 1.33) / 2.66 * 14)))), cap=False)

# Mushroom: gills under the cap.
gill = flat("gill", 0x8A6248, 0.7)
holder = slice_of("mushroom", 2)
for i in range(56):
    a = i / 56 * math.tau
    pts = [(math.cos(a) * r, math.sin(a) * r, z) for r, z in ((0.19, 0.405), (0.32, 0.385), (0.45, 0.375), (0.52, 0.41))]
    moved = [(z - 0.41, y, 0.54 - x) for x, y, z in pts]
    tube(moved, 0.009, gill, seg=4, parent=holder, cap=False)

# ---------- second pass: the pieces that weren't good enough ----------
def clear(name):
    def drop(o):
        for c in list(o.children): drop(c)
        bpy.data.objects.remove(o, do_unlink=True)
    for c in list(ASSETS[name].children): drop(c)
    return ASSETS[name]

def smooth_profile(points, per=6):
    """A soft outline through a few (radius, height) points."""
    p = [Vector((r, z, 0)) for r, z in points]; out = []
    for i in range(len(p) - 1):
        a, b, c, d = p[max(0, i - 1)], p[i], p[i + 1], p[min(len(p) - 1, i + 2)]
        for k in range(per):
            t = k / per
            q = 0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
            out.append((max(0.001, q.x), q.y))
    out.append((max(0.001, p[-1].x), p[-1].y))
    return out

def cut_into(root, name, bm, count, lo, hi, cap, outside, inside):
    bm.faces.ensure_lookup_table()
    return hero.slabs(bm, [outside, inside], name, count, lo, hi, cap, root)

# Mushroom: lying back on its cap so the gills face the cook.
root = clear("mushroom")
tilt = Matrix.Translation((0, 0, 0.62)) @ Matrix.Rotation(math.radians(148), 4, "Y") @ Matrix.Translation((0, 0, -0.55))
stem_and_cap = smooth_profile([(0.001, 0.0), (0.15, 0.01), (0.2, 0.08), (0.15, 0.24), (0.14, 0.4), (0.17, 0.47), (0.36, 0.45), (0.55, 0.38), (0.66, 0.4), (0.67, 0.47), (0.58, 0.63), (0.4, 0.76), (0.2, 0.83), (0.001, 0.85)])
UNDER = material("under", 0xD9C3A2, 0.75)
CAP = speckle("capskin", 0xA9764C, 0x6E472B, 0.02, 0.55, 0.1, 1.6)
bm = lathe(stem_and_cap, seg=96, bumps=0.025, freq=3, mats=[CAP])
bm.faces.ensure_lookup_table()
for f in bm.faces:
    c = f.calc_center_median(); f.material_index = 2 if c.z < 0.49 else 0
bmesh.ops.transform(bm, matrix=tilt, verts=bm.verts)
lo = min(v.co.x for v in bm.verts); hi = max(v.co.x for v in bm.verts)
stem_m = material("mushstem", 0xEBDCC0, 0.6)
for f in bm.faces:
    if f.material_index == 2: f.material_index = 1
mush = []
for i in range(6):
    a, b = lo + (hi - lo) * i / 6, lo + (hi - lo) * (i + 1) / 6
    piece = bm.copy()
    for x, normal, inner in ((a, (-1, 0, 0), i > 0), (b, (1, 0, 0), i < 5)):
        res = bmesh.ops.bisect_plane(piece, geom=piece.verts[:] + piece.edges[:] + piece.faces[:], plane_co=(x, 0, 0), plane_no=normal, clear_outer=True)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            made = bmesh.ops.edgeloop_fill(piece, edges=edges)["faces"] or bmesh.ops.contextual_create(piece, geom=edges)["faces"]
            for f in made: f.material_index = 2; f.smooth = False
    mush.append(obj(f"mushroom_s{i}", piece, [CAP, UNDER, stem_m], parent=root))
bm.free()
GILL = material("gills", 0x7A5238, 0.7)
for i in range(72):
    a = i / 72 * math.tau
    pts = [tilt @ Vector((math.cos(a) * r, math.sin(a) * r, z)) for r, z in ((0.17, 0.455), (0.3, 0.425), (0.46, 0.39), (0.62, 0.385))]
    mid = sum((p.x for p in pts)) / 4
    tube(pts, 0.011, GILL, seg=4, parent=mush[min(5, max(0, int((mid - lo) / (hi - lo) * 6)))], cap=False)

# Garlic: a whole bulb of ribbed cloves with a dry neck and roots.
root = clear("garlic")
GSKIN = skin("bulbskin", 0xF3ECDD, 0xB98AA0, 10, 0.55)
outline = smooth_profile([(0.001, 0.02), (0.2, 0.0), (0.4, 0.14), (0.42, 0.34), (0.3, 0.55), (0.12, 0.68), (0.06, 0.84), (0.05, 0.98), (0.001, 1.0)])
bm = lathe(outline, seg=96, bumps=0.02, freq=4, mats=[GSKIN], ridges=14, ridge_amp=0.13)
parts = cut_into(root, "garlic", bm, 6, -0.47, 0.47, 0.47, GSKIN, GARLIC_CUT)
for i in range(26):
    a = g.random() * math.tau; r = g.random() * 0.13
    p = Vector((math.cos(a) * r, math.sin(a) * r, 0.02))
    tube([p, p + Vector((math.cos(a) * 0.08, math.sin(a) * 0.08, -0.01)), p + Vector((math.cos(a) * 0.17, math.sin(a) * 0.17, 0.0))], 0.007, ROOT, seg=4, parent=parts[2 if p.x < 0 else 3], cap=False)

# Potato: lumpier, with eyes and a dusting of soil.
root = clear("potato")
PSKIN = speckle("spud", 0xC79A5C, 0x7A5326, 0.035, 0.72, 0.0, 2.2)
bm = lathe([(max(0.001, 0.5 * math.sin(math.pi * min(1, i / 48 * 0.97 + 0.015)) ** 0.5), 1.45 * i / 48) for i in range(49)], seg=80, bumps=0.17, freq=1.9, mats=[PSKIN], seed=11)
bmesh.ops.transform(bm, matrix=Matrix.Translation((-0.72, 0, 0.5)) @ Matrix.Rotation(math.pi / 2, 4, "Y") @ Matrix.Diagonal((1, 1.0, 1, 1)), verts=bm.verts)
bm.normal_update(); bm.verts.ensure_lookup_table()
eyes = [bm.verts[g.randrange(len(bm.verts))] for _ in range(11)]
spots = [(v.co.copy(), v.normal.copy()) for v in eyes if v.co.z > 0.35]
for v in bm.verts:
    for p, n in spots:
        d = (v.co - p).length
        if d < 0.13: v.co -= n * 0.045 * (1 - d / 0.13)
parts = cut_into(root, "potato", bm, 8, -0.72, 0.73, 0.6, PSKIN, POTATO_CUT)
EYE = material("eye_dark", 0x6E4A22, 0.8)
for p, n in spots:
    ball(tuple(p - n * 0.035), 0.026, EYE, parts[min(7, max(0, int((p.x + 0.72) / 1.45 * 8)))], squash=(1.6, 1, 0.6), sub=2)

# Lemon: pitted skin, a stem button and a leaf.
root = clear("lemon")
ZEST = dimples("zest", 0xF7D21E, 0xE9B608, count=900, strength=0.55, rough=0.34)
ZEST.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.0
def lemon_r(t): return 0.47 * math.sin(math.pi * min(0.999, max(0.001, t))) ** 0.62 + (0.075 * math.sin(math.pi * max(0.001, t)) ** 0.25 if t < 0.07 or t > 0.93 else 0)
bm = hero.laid(lathe([(max(0.001, lemon_r(i / 56)), 1.2 * i / 56) for i in range(57)], seg=80, bumps=0.02, freq=5, mats=[ZEST]), 1.2, 0.47)
cut = cutface("lemoncut2", 0xF7E58A, 0xFBF3C4, 0xF6EFC9, 1.0, 0.2, seeds=(0xF1D54E, 0xFBF6D8))
parts = cut_into(root, "lemon", bm, 2, -0.62, 0.62, 0.49, ZEST, cut)
ball((0.6, 0, 0.47), 0.055, material("button", 0x6E7A22, 0.7), parts[1], squash=(0.6, 1, 1))
leaflet((0.55, 0.05, 0.62), 0.75, 0.24, LEAF, parts[1], yaw=1.0, tilt=0.15, curl=0.12)

# Bread: one loaf with the score marks cut into the crust, opened and floured.
root = clear("bread")
CRUST2 = speckle("crust2", 0xB4671A, 0x6E3A08, 0.03, 0.6, 0.08, 2.4)
EAR = speckle("ear", 0xF0D89C, 0xD2A452, 0.05, 0.8, 0.0, 2.6)
FLOURED = speckle("floured", 0xC2802E, 0xF6EEDD, 0.12, 0.75, 0.0, 2.0)
def score(x, y):
    best = 9.0
    for cx in (-0.5, 0.02, 0.54):
        ax, ay, bx, by = cx - 0.2, -0.36, cx + 0.2, 0.36
        t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
        best = min(best, math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)))
    return best
bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=6, radius=0.62, calc_uvs=True)
for v in bm.verts:
    v.co *= 1 + 0.045 * noise.noise(v.co * 2.6)
    v.co.x *= 1.65; v.co.z *= 0.8
    if v.co.z < -0.2: v.co.z = -0.2 + (v.co.z + 0.2) * 0.15
    d = score(v.co.x, v.co.y)
    if v.co.z > 0.1:
        if d < 0.1: v.co.z -= 0.085 * (1 - d / 0.1)
        elif d < 0.17: v.co.z += 0.045 * math.sin((d - 0.1) / 0.07 * math.pi)
    v.co.z += 0.24
bm.normal_update()
for f in bm.faces:
    c = f.calc_center_median(); d = score(c.x, c.y)
    f.material_index = 1 if (d < 0.085 and c.z > 0.3) else 2 if (c.z > 0.55 and noise.noise(c * 3.1) > 0.12) else 0
obj("loaf", bm, [CRUST2, EAR, FLOURED], parent=root)
for k in range(2):
    s = extrude_outline([(-0.45, -0.4), (0.45, -0.4), (0.5, 0.05), (0.32, 0.42), (0, 0.5), (-0.32, 0.42), (-0.5, 0.05)], 0.17, [pantry.CRUMB], name="slice", parent=root, bw=0.04)
    edge = tube([(-0.45, -0.4, 0.085), (-0.5, 0.05, 0.085), (-0.32, 0.42, 0.085), (0, 0.5, 0.085), (0.32, 0.42, 0.085), (0.5, 0.05, 0.085), (0.45, -0.4, 0.085), (-0.45, -0.4, 0.085)], 0.07, CRUST2, parent=root)
    for o in (s, edge): o.location = (1.45 + k * 0.22, -k * 0.42, o.location.z + k * 0.13)

# Prawns: curled, segmented, with heads, legs and fanned tails.
root = clear("prawns")
FLESH = skin("prawnflesh", 0xF4906A, 0xFCDCCB, 9, 0.2, coat=0.6)
SHELL = material("prawnshell", 0xD94E22, 0.22, coat=0.6)
BLACK = material("prawneye", 0x0C0C0C, 0.08)
for k, (x, y, yaw) in enumerate(((-0.78, -0.4, -0.4), (0.72, -0.3, 1.9), (0.0, 0.72, 3.9))):
    one = group(f"prawn{k}", (x, y, 0)); one.parent = root; one.rotation_euler.z = yaw
    def at(t): a = t * 3.9; r = 0.44 - 0.1 * t; return Vector((math.cos(a) * r, math.sin(a) * r, 0.17 - 0.05 * t))
    spine = [at(i / 8) for i in range(9)]
    tube(spine, lambda t: 0.19 * (1 - 0.68 * t) * (1 - 0.13 * abs(math.sin(t * math.pi * 7)) ** 6), FLESH, seg=24, parent=one)
    for i in range(1, 7):
        t = i / 7; p, q = at(t), at(t + 0.015); d = (q - p).normalized(); side = d.orthogonal().normalized(); up = d.cross(side)
        r = 0.19 * (1 - 0.68 * t) * 0.93
        tube([p + (side * math.cos(a) + up * math.sin(a)) * r for a in [j / 14 * math.tau for j in range(15)]], 0.012, SHELL, seg=6, parent=one, cap=False)
    head = spine[0]; ahead = (at(0) - at(0.05)).normalized()
    ball(tuple(head + ahead * 0.1), 0.19, SHELL, one, squash=(0.9, 1.25, 0.85))
    tube([head + ahead * 0.22 + Vector((0, 0, 0.1)), head + ahead * 0.42 + Vector((0, 0, 0.2)), head + ahead * 0.56 + Vector((0, 0, 0.19))], lambda t: 0.03 * (1 - 0.85 * t), SHELL, seg=8, parent=one)
    across = ahead.cross(Vector((0, 0, 1))).normalized()
    for s in (-1, 1):
        ball(tuple(head + ahead * 0.18 + across * s * 0.14 + Vector((0, 0, 0.08))), 0.042, BLACK, one, sub=3)
        tube([head + ahead * 0.24 + across * s * 0.06, head + ahead * 0.6 + across * s * 0.24 + Vector((0, 0, 0.16)), head + ahead * 0.5 + across * s * 0.6 + Vector((0, 0, -0.05)), head + ahead * 0.1 + across * s * 0.8 + Vector((0, 0, -0.14))], 0.007, SHELL, seg=5, parent=one)
    for i in range(5):
        t = 0.08 + i * 0.1; p = at(t); inward = Vector((-p.x, -p.y, 0)).normalized()
        tube([p + inward * 0.1, p + inward * 0.24 + Vector((0, 0, -0.05)), p + inward * 0.27 + Vector((0.03, 0, -0.14))], 0.011, SHELL, seg=5, parent=one)
    end = spine[-1]; d = (at(1.0) - at(0.95)).normalized(); heading = math.atan2(d.y, d.x)
    for i in range(5): leaflet(tuple(end), 0.27 - abs(i - 2) * 0.03, 0.075, SHELL, one, yaw=heading + (i - 2) * 0.36, tilt=0.04, cup=0.25)
