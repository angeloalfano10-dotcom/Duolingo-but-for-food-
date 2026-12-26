from kit import *

# ---------- the pieces ----------
def asset(name):
    def make(fn):
        root = group(name); fn(root); ASSETS[name] = root
        return fn
    return make

@asset("board")
def board(root):
    o = extrude_outline(rounded_rect(5.4, 3.7, 0.45), 0.3, [WOOD], uv_scale=0.19, parent=root, bw=0.07)
    o.location.z = -0.3
    hole = lathe([(0.17, -0.5), (0.17, 0.3)], mats=[WOOD]); cutter = obj("cutter", hole, [WOOD], parent=root)
    cutter.location = (-2.28, 0, -0.1); cutter.hide_render = True; cutter.hide_set(True)
    mod = o.modifiers.new("hole", "BOOLEAN"); mod.object = cutter; mod.operation = "DIFFERENCE"
    o.modifiers.move(len(o.modifiers) - 1, 0)

@asset("knife")
def knife(root):
    # Blade points along -Y with its edge on the low side, so it stands as it chops.
    L, H = 2.25, 0.52
    pts = [(0, 0.0), (0, H)] + [(-L * t, H - (H - 0.2) * t ** 2.4) for t in [i / 14 for i in range(1, 15)]]
    pts += [(-L * t, 0.2 * max(0, (t - 0.55) / 0.45) ** 2) for t in [i / 14 for i in range(13, 0, -1)]]
    blade = extrude_outline(pts, 0.05, [BLADE], name="blade", parent=root, bw=0.006)
    bm = blade.data
    for v in bm.vertices:
        sharp = max(0.04, min(1.0, v.co.y / 0.24 + 0.04))
        v.co.z = 0.025 + (v.co.z - 0.025) * sharp
    blade.rotation_euler = (math.radians(90), 0, 0); blade.location.y = 0.025
    collar = extrude_outline(rounded_rect(0.16, 0.52, 0.04), 0.17, [STEEL], name="bolster", parent=root, bw=0.035)
    collar.rotation_euler = (math.radians(90), 0, 0); collar.location = (0.08, 0.085, 0.27)
    h = [(0.16, 0.06), (0.6, 0.02), (1.15, 0.08), (1.58, 0.03), (1.68, 0.2), (1.62, 0.48), (1.1, 0.53), (0.5, 0.47), (0.16, 0.52)]
    grip = extrude_outline(h, 0.2, [HANDLE], name="grip", parent=root, bw=0.075)
    grip.rotation_euler = (math.radians(90), 0, 0); grip.location.y = 0.1
    for x in (0.42, 0.88, 1.36):
        riv = obj("rivet", lathe([(0.0005, -0.108), (0.055, -0.108), (0.055, 0.108), (0.0005, 0.108)], seg=24, mats=[BRASS]), [BRASS], parent=root)
        riv.rotation_euler = (math.radians(90), 0, 0); riv.location = (x, 0, 0.275)

@asset("pan")
def pan(root):
    pr = [(0.001, 0.02), (1.45, 0.02), (1.7, 0.1), (2.02, 0.66, 1), (2.09, 0.7, 1), (2.13, 0.66, 1), (1.82, 0.02), (1.55, -0.12), (0.001, -0.12)]
    body = obj("body", lathe(pr, seg=120, mats=[IRON, STEEL], uv_u=3), [IRON, STEEL], parent=root)
    h = [(1.98, -0.17), (2.6, -0.14), (3.4, -0.2), (4.1, -0.26), (4.4, -0.14), (4.4, 0.14), (4.1, 0.26), (3.4, 0.2), (2.6, 0.14), (1.98, 0.17)]
    grip = extrude_outline(h, 0.17, [IRON], name="grip", parent=root, bw=0.07)
    grip.location.z = 0.5; grip.rotation_euler = (0, math.radians(-7), 0); grip.location.z = 0.3
    for y in (-0.1, 0.1):
        riv = obj("rivet", lathe([(0.0005, 0), (0.065, 0), (0.05, 0.04), (0.0005, 0.05)], seg=24, mats=[STEEL]), [STEEL], parent=root)
        riv.location = (1.87, y, 0.44); riv.rotation_euler = (0, math.radians(-62), 0)

@asset("pot")
def pot(root):
    pr = [(0.001, 0.02), (1.5, 0.02), (1.62, 0.14), (1.65, 1.72), (1.72, 1.78, 0), (1.78, 1.72), (1.76, 0.1), (1.62, -0.1), (0.001, -0.1)]
    obj("body", lathe(pr, seg=110, mats=[STEEL], uv_u=4), [STEEL], parent=root)
    for side in (-1, 1):
        cu = bpy.data.curves.new("h", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 0.085; cu.bevel_resolution = 6; cu.use_fill_caps = True
        sp = cu.splines.new("BEZIER"); sp.bezier_points.add(2)
        for bp, co in zip(sp.bezier_points, ((side * 1.66, -0.6, 1.36), (side * 2.3, 0, 1.4), (side * 1.66, 0.6, 1.36))):
            bp.co = co; bp.handle_left_type = bp.handle_right_type = "AUTO"
        o = bpy.data.objects.new("handle", cu); bpy.context.scene.collection.objects.link(o); o.data.materials.append(STEEL); o.parent = root

@asset("plate")
def plate(root):
    pr = [(0.001, 0.09), (1.5, 0.085), (1.78, 0.16), (2.14, 0.33), (2.22, 0.345), (2.27, 0.31, 1), (2.22, 0.27), (1.85, 0.08), (1.45, -0.01), (1.4, -0.08), (1.25, -0.08), (1.2, -0.01), (0.001, 0.0)]
    obj("body", lathe(pr, seg=128, bumps=0.004, freq=1.3, mats=[GLAZE, RIM], uv_u=2), [GLAZE, RIM], parent=root)

def cuttable(name, make, count, lo, hi, cap, skin_m, cut_m):
    root = group(name)
    bm = make()
    bm.faces.ensure_lookup_table()
    slabs(bm, [skin_m, cut_m], name, count, lo, hi, cap, root)
    ASSETS[name] = root

def onion_shape():
    R, H = 0.7, 1.25
    def radius(t):
        base = math.sin(math.pi * min(1, t * 0.96 + 0.02)) ** 0.55
        neck = 1 - 0.86 * max(0, (t - 0.72) / 0.28) ** 0.8
        return R * base * neck
    return laid(lathe(arc_profile(H, radius, 46), seg=72, bumps=0.025, freq=1.6, mats=[ONION_SKIN], uv_u=2), H, R * 0.93)
cuttable("onion", onion_shape, 9, -0.62, 0.62, 0.7, ONION_SKIN, ONION_CUT)

def tomato_shape():
    R = 0.56
    return laid(lathe(arc_profile(0.94, R, 36, lambda t: math.sin(math.pi * min(1, t * 0.94 + 0.03)) ** 0.5), seg=64, bumps=0.035, freq=2.2, mats=[TOMATO_SKIN]), 0.94, R * 0.94)
cuttable("tomato", tomato_shape, 6, -0.46, 0.46, 0.56, TOMATO_SKIN, TOMATO_CUT)

def carrot_shape():
    def radius(t): return 0.27 * (1 - 0.78 * t ** 1.5) * min(1, math.sin(math.pi * min(1, t * 0.985 + 0.012)) * 6) ** 0.5
    return laid(lathe(arc_profile(2.7, radius, 60), seg=48, bumps=0.05, freq=4, mats=[CARROT_SKIN], uv_u=1), 2.7, 0.24)
cuttable("carrot", carrot_shape, 14, -1.33, 1.33, 0.27, CARROT_SKIN, CARROT_CUT)

def pepper_shape():
    def radius(t): return 0.6 * math.sin(math.pi * min(1, t * 0.9 + 0.05)) ** 0.35 * (1 - 0.18 * t)
    return laid(lathe(arc_profile(1.35, radius, 40), seg=72, bumps=0.04, freq=2, mats=[PEPPER_SKIN], ridges=4, ridge_amp=0.13), 1.35, 0.62)
cuttable("pepper", pepper_shape, 8, -0.66, 0.66, 0.68, PEPPER_SKIN, PEPPER_CUT)

def garlic_shape():
    def radius(t): return 0.21 * math.sin(math.pi * min(1, t * 0.95 + 0.02)) ** 0.6 * (1 - 0.6 * t ** 3)
    return laid(lathe(arc_profile(0.66, radius, 30), seg=40, bumps=0.05, freq=5, mats=[GARLIC_SKIN], squash=(1, 0.82, 1)), 0.66, 0.19)
cuttable("garlic", garlic_shape, 6, -0.32, 0.32, 0.22, GARLIC_SKIN, GARLIC_CUT)

def potato_shape():
    return laid(lathe(arc_profile(1.3, 0.5, 36, lambda t: math.sin(math.pi * min(1, t * 0.97 + 0.015)) ** 0.55), seg=56, bumps=0.11, freq=1.7, mats=[POTATO_SKIN], seed=4), 1.3, 0.47)
cuttable("potato", potato_shape, 8, -0.63, 0.63, 0.55, POTATO_SKIN, POTATO_CUT)

def mushroom_shape():
    pr = [(0.001, 0.0), (0.17, 0.02), (0.19, 0.1), (0.15, 0.34), (0.2, 0.42), (0.5, 0.36), (0.56, 0.43), (0.5, 0.62), (0.32, 0.76), (0.001, 0.82)]
    return laid(lathe(pr, seg=56, bumps=0.03, freq=3, mats=[MUSH_SKIN]), 0.82, 0.54)
cuttable("mushroom", mushroom_shape, 6, -0.4, 0.42, 0.56, MUSH_SKIN, MUSH_CUT)

def lemon_shape():
    def radius(t): return 0.45 * math.sin(math.pi * t) ** 0.6 + (0.08 if t < 0.06 or t > 0.94 else 0.0) * math.sin(math.pi * t) ** 0.3
    return laid(lathe(arc_profile(1.15, radius, 40), seg=56, bumps=0.015, freq=6, mats=[LEMON]), 1.15, 0.45)
cuttable("lemon", lemon_shape, 2, -0.6, 0.6, 0.47, LEMON, cutface("lemon_cut", 0xF7E58A, 0xFBF3C4, 0xF6EFC9, 1.0, 0.2, seeds=(0xF1D54E, 0xFBF6D8)))

def chunk(name, size, mat, inner=None, round_=0.3, jitter=0.12, seed=1, squash=(1, 1, 1)):
    root = group(name)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=size)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=4, use_grid_fill=True)
    for v in bm.verts:
        s = v.co.normalized() * size * 0.62
        v.co = v.co.lerp(s, round_)
        v.co *= 1 + jitter * noise.noise(v.co * (3 / size) + Vector((seed, 0, 0)))
        v.co.x *= squash[0]; v.co.y *= squash[1]; v.co.z *= squash[2]
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, size * squash[2] / 2))
    bm.normal_update(); box_uv(bm, 0.8 / size)
    obj(name + "_m", bm, [mat], parent=root)
    ASSETS[name] = root

def dice(name, mat, size=0.19, **k): chunk(name, size, mat, **k)
dice("bit_onion", ONION_CUT, 0.2, round_=0.12, jitter=0.1, squash=(1, 1, 0.75))
dice("bit_tomato", TOMATO_CUT, 0.24, round_=0.25)
dice("bit_carrot", CARROT_CUT, 0.19, round_=0.1, jitter=0.06)
dice("bit_pepper", PEPPER_CUT, 0.22, round_=0.15, squash=(1, 1, 0.5))
dice("bit_garlic", GARLIC_CUT, 0.11, round_=0.3)
dice("bit_potato", POTATO_CUT, 0.26, round_=0.12)
dice("bit_mushroom", MUSH_CUT, 0.23, round_=0.3, squash=(1.3, 1, 0.45))
chunk("chicken", 0.55, CHICKEN, round_=0.6, jitter=0.28, seed=3, squash=(1.25, 0.9, 0.62))
chunk("salmon", 0.8, SALMON, round_=0.25, jitter=0.07, seed=5, squash=(1.9, 0.8, 0.45))
chunk("meat", 0.45, skin("meat", 0x9C3B30, 0xD9B3A0, 6, 0.35, coat=0.4), round_=0.4, jitter=0.2, seed=8)
chunk("butter", 0.42, material("butter", 0xF5D66A, 0.3, coat=0.3), round_=0.12, jitter=0.02, squash=(1.3, 1, 0.55))

@asset("leaf")
def leaf(root):
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    n = 16; rows = []
    for i in range(n + 1):
        t = i / n; w = 0.17 * math.sin(math.pi * t) ** 0.8 * (1 + 0.14 * math.sin(t * 38))
        row = []
        for j in range(9):
            s = j / 4 - 1
            row.append(bm.verts.new((t * 0.5 - 0.25, s * w, 0.075 * s * s - 0.02 * math.sin(math.pi * t) + 0.02)))
        rows.append(row)
    for i in range(n):
        for j in range(8):
            f = bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
            for l, c in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uv].uv = (c[1] / 8, c[0] / n)
    obj("leaf_m", bm, [LEAF], parent=root)

@asset("spoon")
def spoon(root):
    bowl = obj("bowl", lathe([(0.001, 0.0), (0.2, 0.03), (0.3, 0.13), (0.34, 0.15), (0.31, 0.11), (0.2, 0.0), (0.001, -0.05)], seg=48, mats=[WOOD], squash=(1.25, 1, 1)), [WOOD], parent=root)
    h = [(0.3, -0.09), (1.4, -0.075), (2.5, -0.12), (2.68, 0), (2.5, 0.12), (1.4, 0.075), (0.3, 0.09)]
    s = extrude_outline(h, 0.11, [WOOD], name="stem", parent=root, bw=0.045); s.location.z = 0.04; s.rotation_euler = (0, math.radians(-9), 0)

