"""Shared tools for Butterthumb's 3D kitchen: textures, materials and shapes."""
import bpy, bmesh, math, random, sys, os, tempfile
import numpy as np
from mathutils import Vector, Matrix, noise

TEX = tempfile.mkdtemp()
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(7)

# ---------- textures ----------
def lin(hexa): return np.array([(hexa >> 16) & 255, (hexa >> 8) & 255, hexa & 255]) / 255.0

def fbm(n, scale, octaves=4, seed=0):
    r = np.random.default_rng(seed)
    total = np.zeros((n, n)); amp = 1.0; freq = scale
    for _ in range(octaves):
        f = max(2, int(freq))
        g = r.random((f + 1, f + 1)); g[-1, :] = g[0, :]; g[:, -1] = g[:, 0]
        x = np.linspace(0, f, n, endpoint=False); i = x.astype(int); t = x - i; t = t * t * (3 - 2 * t)
        a = g[np.ix_(i, i)]; b = g[np.ix_(i, i + 1)]; c = g[np.ix_(i + 1, i)]; d = g[np.ix_(i + 1, i + 1)]
        total += amp * ((a * (1 - t) + b * t) * (1 - t[:, None]) + (c * (1 - t) + d * t) * t[:, None])
        amp *= 0.5; freq *= 2
    return (total - total.min()) / (total.max() - total.min() + 1e-9)

def stretched(n, across, along, seed):
    """Smooth noise drawn out in one direction, for grain and brushing."""
    r = np.random.default_rng(seed); g = r.random((across, along))
    def axis(count, m):
        x = np.arange(n) / n * count; i = x.astype(int) % count; t = x - x.astype(int); return i, (i + 1) % count, t * t * (3 - 2 * t)
    i, i2, t = axis(across, n); j, j2, u = axis(along, n)
    a = g[np.ix_(i, j)] * (1 - u) + g[np.ix_(i, j2)] * u; b = g[np.ix_(i2, j)] * (1 - u) + g[np.ix_(i2, j2)] * u
    return a * (1 - t[:, None]) + b * t[:, None]

def mix(a, b, t): return a[None, None, :] * (1 - t[..., None]) + b[None, None, :] * t[..., None] if a.ndim == 1 else a * (1 - t[..., None]) + b[None, None, :] * t[..., None]

def image(name, rgb, data=False):
    h, w, _ = rgb.shape
    img = bpy.data.images.new(name, w, h, alpha=True)
    if data: img.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), np.float32); px[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(px.ravel())
    kind = "JPEG"
    img.filepath_raw = os.path.join(TEX, name + "." + kind.lower().replace("jpeg", "jpg")); img.file_format = kind; img.save(quality=94 if data else 90)
    return img

def normal_from(name, height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(height)]); n /= np.linalg.norm(n, axis=2)[..., None]; n = n[::2, ::2]
    return image(name, n * 0.5 + 0.5, data=True)

def material(name, color, rough=0.5, metal=0.0, normal=None, coat=0.0, nstrength=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    if isinstance(color, bpy.types.Image):
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = color; nt.links.new(t.outputs["Color"], p.inputs["Base Color"])
    else:
        c = lin(color) ** 2.2; p.inputs["Base Color"].default_value = (*c, 1)
    p.inputs["Roughness"].default_value = rough; p.inputs["Metallic"].default_value = metal
    p.inputs["Coat Weight"].default_value = coat; p.inputs["Coat Roughness"].default_value = 0.08
    if normal is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = nstrength
        nt.links.new(t.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    return m

N = 512
yy, xx = np.mgrid[0:N, 0:N] / N

def wood():
    warp = fbm(N, 3, 4, 1)
    rings = np.sin((yy * 22 + warp * 5.5) * math.pi) * 0.5 + 0.5
    fine = fbm(N, 6, 5, 2); streak = stretched(N, 180, 9, 3)
    t = np.clip(rings ** 3 * 0.55 + fine * 0.3 + streak * 0.25, 0, 1)
    col = mix(lin(0xD3A06A), lin(0x8A5A32), t)
    return material("wood", image("wood", col), rough=0.46, normal=normal_from("wood_n", t * 0.6 + streak * 0.4, 0.8))

def speckle(name, base, dot, amount, rough, coat, bump=0.6):
    r = np.random.default_rng(len(name)); col = mix(lin(base), lin(base) * 0.93, fbm(N, 4, 4, 5))
    col[r.random((N, N)) < amount] = lin(dot)
    return material(name, image(name, col), rough=rough, coat=coat, normal=normal_from(name + "_n", fbm(N, 40, 3, 6), bump))

def steel(name, base, rough, streaks=0.05):
    s = stretched(N, 256, 5, 9)
    col = np.ones((N, N, 3)) * lin(base) * (1 - streaks / 2 + s[..., None] * streaks)
    return material(name, image(name, col), rough=rough, metal=1.0, normal=normal_from(name + "_n", s, 0.12))

def skin(name, base, stripe, lines, rough, coat=0.0, spots=0.0):
    w = fbm(N, 4, 4, len(name)); s = np.sin((xx * lines + w * 1.6) * math.pi * 2) * 0.5 + 0.5
    col = mix(lin(base), lin(stripe), np.clip(s ** 4 * 0.6 + fbm(N, 9, 4, 11) * 0.4, 0, 1))
    if spots:
        r = np.random.default_rng(3); col[r.random((N, N)) < spots] = lin(stripe) * 0.7
    return material(name, image(name, col), rough=rough, coat=coat, normal=normal_from(name + "_n", s * 0.4 + fbm(N, 60, 3, 12) * 0.6, 1.2))

def cutface(name, flesh, ring, rim, rings, rough=0.38, seeds=None):
    r = np.sqrt((xx - 0.5) ** 2 + (yy - 0.5) ** 2) * 2; a = np.arctan2(yy - 0.5, xx - 0.5)
    w = fbm(N, 6, 4, len(name) + 2)
    band = (np.sin((r * rings + w * 0.35) * math.pi * 2) * 0.5 + 0.5) ** 6
    col = mix(lin(flesh), lin(ring), np.clip(band + fbm(N, 24, 3, 13) * 0.25, 0, 1))
    col = np.where((r > 0.9)[..., None], lin(rim)[None, None, :], col)
    if seeds:
        lobes = (np.cos(a * 3) * 0.5 + 0.5)
        col = np.where(((r > 0.3) & (r < 0.68) & (lobes > 0.45))[..., None], col * 0.6 + lin(seeds[0]) * 0.4, col)
        g = np.random.default_rng(4)
        for _ in range(70):
            ang = g.random() * 6.283; rad = 0.36 + g.random() * 0.24
            if math.cos(ang * 3) * 0.5 + 0.5 < 0.5: continue
            cx, cy = 0.5 + math.cos(ang) * rad / 2, 0.5 + math.sin(ang) * rad / 2
            col[((xx - cx) ** 2 + ((yy - cy) * 1.5) ** 2) < 0.00012] = lin(seeds[1])
    return material(name, image(name, col), rough=rough, coat=0.3, normal=normal_from(name + "_n", band * 0.5 + fbm(N, 48, 2, 14) * 0.5, 1.0))

WOOD = wood()
STEEL = steel("steel", 0xD9DBDD, 0.24)
BLADE = steel("blade", 0xE6E8EA, 0.17, 0.09)
IRON = steel("iron", 0x3A3A3C, 0.44, 0.12)
BRASS = material("brass", 0xC9A45C, 0.28, 1.0)
HANDLE = skin("handle", 0x1E1A18, 0x35302B, 5, 0.42, coat=0.4)
GLAZE = speckle("glaze", 0xEDE7DA, 0x6E5B47, 0.006, 0.2, 0.7, 0.25)
RIM = material("rimclay", 0x9C7A57, 0.6)
ONION_SKIN = skin("onion_skin", 0xC9822F, 0x8A4A16, 24, 0.36, coat=0.35)
ONION_CUT = cutface("onion_cut", 0xF6F1DF, 0xD9D3AE, 0xE9DFB6, 4.5)
TOMATO_SKIN = skin("tomato_skin", 0xC9240F, 0xA8170A, 6, 0.2, coat=0.8, spots=0.004)
TOMATO_CUT = cutface("tomato_cut", 0xE6503A, 0xF29A82, 0xB81F10, 1.5, 0.25, seeds=(0xC9301C, 0xF4DC9A))
CARROT_SKIN = skin("carrot_skin", 0xE9741A, 0xB95408, 3, 0.55, spots=0.006)
CARROT_CUT = cutface("carrot_cut", 0xF28C28, 0xFFB055, 0xD9660F, 1.6)
PEPPER_SKIN = skin("pepper_skin", 0xC71D12, 0x9E120B, 4, 0.18, coat=0.9)
PEPPER_CUT = cutface("pepper_cut", 0xE4472F, 0xF07A58, 0xB71C10, 2.5)
GARLIC_SKIN = skin("garlic_skin", 0xEFE6D2, 0xC9B49A, 14, 0.5)
GARLIC_CUT = cutface("garlic_cut", 0xF5EDD2, 0xE6D9B0, 0xEADFBE, 2.0)
POTATO_SKIN = skin("potato_skin", 0xB98B52, 0x8A6134, 2, 0.7, spots=0.012)
POTATO_CUT = cutface("potato_cut", 0xF2DC9C, 0xEACF86, 0xD9B46E, 1.2)
MUSH_SKIN = skin("mush_skin", 0x9C7250, 0x6E4A30, 3, 0.62, spots=0.005)
MUSH_CUT = cutface("mush_cut", 0xF1E6D4, 0xDCC9AC, 0xB99A78, 2.0)
LEAF = skin("leaf", 0x3E7A24, 0x6FA83C, 7, 0.45, coat=0.25)
CHICKEN = skin("chicken", 0xE9B99C, 0xF5DACB, 9, 0.3, coat=0.5)
SALMON = skin("salmon", 0xEE7A4E, 0xFBD3BC, 8, 0.28, coat=0.55)
LEMON = skin("lemon_skin", 0xF2CD22, 0xE7B50C, 2, 0.35, coat=0.35, spots=0.03)

# ---------- geometry ----------
def obj(name, bm, mats, smooth=True, parent=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    if smooth:
        me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(38))
    if parent: o.parent = parent
    return o

def group(name, location=(0, 0, 0)):
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e); e.location = location
    return e

def lathe(profile, seg=72, bumps=0.0, freq=2.0, squash=(1, 1, 1), mats=(), uv_u=1.0, seed=0, ridges=0, ridge_amp=0.0):
    """Spins a profile of (radius, height) points around Z."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new("UVMap")
    lengths = [0.0]
    for a, b in zip(profile, profile[1:]): lengths.append(lengths[-1] + math.dist(a[:2], b[:2]))
    rings = []
    for (r, z, *_), l in zip(profile, lengths):
        ring = []
        for i in range(seg):
            a = i / seg * math.tau
            p = Vector((math.cos(a) * r, math.sin(a) * r, z))
            k = 1 + bumps * noise.noise(p * freq + Vector((seed, seed, seed))) + (ridge_amp * abs(math.sin(a * ridges / 2)) if ridges else 0)
            ring.append(bm.verts.new((p.x * k * squash[0], p.y * k * squash[1], p.z * squash[2])))
        rings.append(ring)
    for j in range(len(rings) - 1):
        for i in range(seg):
            n = (i + 1) % seg
            try: f = bm.faces.new((rings[j][i], rings[j][n], rings[j + 1][n], rings[j + 1][i]))
            except ValueError: continue
            u0, u1 = i / seg * uv_u, (i + 1) / seg * uv_u
            v0, v1 = lengths[j] / lengths[-1], lengths[j + 1] / lengths[-1]
            for loop, c in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))): loop[uv].uv = c
            f.material_index = profile[j][2] if len(profile[j]) > 2 else 0
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm

def bevel(o, width, segments=3):
    m = o.modifiers.new("bevel", "BEVEL"); m.width = width; m.segments = segments; m.limit_method = "ANGLE"; m.angle_limit = math.radians(40)
    w = o.modifiers.new("wn", "WEIGHTED_NORMAL"); w.keep_sharp = True

def box_uv(bm, scale=1.0):
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            c = l.vert.co; u, v = [c[i] for i in range(3) if i != ax]
            l[uv].uv = (u * scale + 0.5, v * scale + 0.5)

def extrude_outline(pts, depth, mats, uv_scale=0.3, name="p", parent=None, bw=0.02, taper=None):
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, 0)) for x, y in pts]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [g for g in r["geom"] if isinstance(g, bmesh.types.BMVert)]: v.co.z += depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if taper:
        for v in bm.verts:
            t = taper(v.co.y); v.co.z = depth / 2 + (v.co.z - depth / 2) * t
    bm.normal_update(); box_uv(bm, uv_scale)
    o = obj(name, bm, mats, parent=parent)
    bevel(o, bw)
    return o

def rounded_rect(w, h, r, n=10):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n); pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts

def slabs(bm, mats, name, count, lo, hi, cap_radius, parent):
    """Cuts a shape into slices along X. Each slice keeps its skin and gets a painted cut face."""
    out = []
    for i in range(count):
        a, b = lo + (hi - lo) * i / count, lo + (hi - lo) * (i + 1) / count
        piece = bm.copy()
        for x, normal, inner in ((a, (-1, 0, 0), i > 0), (b, (1, 0, 0), i < count - 1)):
            geom = piece.verts[:] + piece.edges[:] + piece.faces[:]
            res = bmesh.ops.bisect_plane(piece, geom=geom, plane_co=(x, 0, 0), plane_no=normal, clear_outer=True)
            edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
            if edges:
                filled = bmesh.ops.edgeloop_fill(piece, edges=edges)["faces"] or bmesh.ops.contextual_create(piece, geom=edges)["faces"]
                uv = piece.loops.layers.uv.verify()
                for f in filled:
                    f.material_index = 1; f.smooth = False
                    for l in f.loops: l[uv].uv = (l.vert.co.y / (2 * cap_radius) + 0.5, l.vert.co.z / (2 * cap_radius) + 0.5)
        bmesh.ops.recalc_face_normals(piece, faces=piece.faces)
        out.append(obj(f"{name}_s{i}", piece, mats, parent=parent))
    bm.free()
    return out

def arc_profile(height, radius, n=40, shape=lambda t: math.sin(math.pi * t) ** 0.75):
    return [(max(0.0005, radius(t) if callable(radius) else radius * shape(t)), height * t) for t in [i / n for i in range(n + 1)]]

def laid(bm, length, lift):
    """Turns a shape spun around Z so it lies along X, resting on the board."""
    bmesh.ops.transform(bm, matrix=Matrix.Translation((-length / 2, 0, lift)) @ Matrix.Rotation(math.pi / 2, 4, "Y"), verts=bm.verts)
    return bm


ASSETS = {}
