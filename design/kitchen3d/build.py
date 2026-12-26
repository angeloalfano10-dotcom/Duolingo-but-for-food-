"""Builds Butterthumb's 3D kitchen.
Run: blender -b --factory-startup -P build.py -- <out_dir> [preview_dir] [only,names]
Units are decimetres. Z is up here; the export turns it into Y up for the app."""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import kit, hero, pantry, refine

argv = sys.argv[sys.argv.index("--") + 1:]
OUT, PREVIEW = argv[0], (argv[1] if len(argv) > 1 and argv[1] != "-" else None)
ONLY = set(argv[2].split(",")) if len(argv) > 2 else None
ASSETS = kit.ASSETS

def family(o):
    yield o
    for c in o.children: yield from family(c)

if OUT != "-": os.makedirs(OUT, exist_ok=True)
for name, root in ASSETS.items():
    if OUT == "-" or (ONLY and name not in ONLY): continue
    bpy.ops.object.select_all(action="DESELECT")
    for o in family(root):
        if not o.name.startswith("cutter"): o.select_set(True)
    bpy.ops.wm.usd_export(filepath=os.path.join(OUT, name + ".usdz"), selected_objects_only=True, export_materials=True, generate_preview_surface=True,
                          convert_orientation=True, export_global_up_selection="Y", export_global_forward_selection="NEGATIVE_Z",
                          export_animation=False, export_lights=False, export_cameras=False, root_prim_path="/" + name, convert_world_material=False)
    print("exported", name, os.path.getsize(os.path.join(OUT, name + ".usdz")) // 1024, flush=True)

# Contact sheets, so every model gets looked at.
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    sc = bpy.context.scene
    names = [n for n in ASSETS if not ONLY or n in ONLY]
    ground = kit.extrude_outline(kit.rounded_rect(60, 60, 1), 0.1, [kit.material("table", 0x8D8A86, 0.55)], name="ground"); ground.location.z = -0.33
    cam = bpy.data.cameras.new("c"); cam.lens = 70; c = bpy.data.objects.new("c", cam); sc.collection.objects.link(c); sc.camera = c
    c.location = (0, -15.5, 19); c.rotation_euler = (math.radians(39.5), 0, 0)
    def area(loc, power, size, color):
        l = bpy.data.lights.new("a", "AREA"); l.energy = power; l.size = size; l.color = color
        o = bpy.data.objects.new("a", l); sc.collection.objects.link(o); o.location = loc
        o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    area((-8, -3, 10), 1900, 3.5, (1.0, 0.92, 0.8)); area((9, -4, 6), 420, 7, (0.8, 0.87, 1.0)); area((3, 9, 7), 800, 3, (1, 0.96, 0.9))
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.55, 0.55, 0.58, 1); bg.inputs[1].default_value = 0.5
    sc.render.engine = "CYCLES"; sc.cycles.samples = 20; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1500, 1150; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
    COLS, ROWS, CW, RH = 5, 4, 2.55, 2.45
    for page in range(math.ceil(len(names) / (COLS * ROWS))):
        for root in ASSETS.values():
            for o in family(root): o.hide_render = True
        for i, n in enumerate(names[page * COLS * ROWS:(page + 1) * COLS * ROWS]):
            root = ASSETS[n]
            for o in family(root): o.hide_render = o.name.startswith("cutter")
            bpy.context.view_layer.update()
            pts = [o.matrix_world @ Vector(v) for o in family(root) if o.type == "MESH" and not o.hide_render for v in o.bound_box]
            lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
            k = min(1.25, 2.15 / max(hi.x - lo.x, hi.y - lo.y, (hi.z - lo.z) * 1.1))
            root.scale = (k, k, k)
            cell = Vector(((i % COLS - (COLS - 1) / 2) * CW, ((ROWS - 1) / 2 - i // COLS) * RH, -0.22))
            root.location = cell - Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)) * k
        sc.render.filepath = os.path.join(PREVIEW, f"sheet{page:02d}.png"); bpy.ops.render.render(write_still=True)
        print("sheet", page, names[page * COLS * ROWS:(page + 1) * COLS * ROWS], flush=True)
    print("done", len(names))
