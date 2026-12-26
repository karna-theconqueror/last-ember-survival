"""Export game-ready templates, instance layout and terrain heights from
C:\\Users\\HANMANTH\\Downloads\\amazon_full_forest (5).blend.

Run: blender --background '....blend' --python scripts/export-blend-forest.py
"""
import bpy, json, math, os
from mathutils.kdtree import KDTree

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'amazon'))
os.makedirs(OUT, exist_ok=True)
CX, CY = 600.0, 400.0          # densest forest region in the 7 km .blend
BASE_H = 22.65                 # terrain height at the campfire centre
RADIUS = 150.0
MAX_INSTANCES = 3400

# 1. Evaluate scatter instances BEFORE switching scenes.
dg = bpy.context.evaluated_depsgraph_get()
candidates = []
for inst in dg.object_instances:
    o = inst.instance_object
    if not o or o.type != 'MESH':
        continue
    p = inst.matrix_world.translation
    dx, dy = p.x - CX, p.y - CY
    d = math.hypot(dx, dy)
    if d > RADIUS:
        continue
    scale = inst.matrix_world.to_scale().x
    rot = inst.matrix_world.to_euler().z
    candidates.append((d, o.name, dx, p.z - BASE_H, dy, rot, scale))
candidates.sort(key=lambda c: c[0])
layout = [[c[1], round(c[2], 2), round(c[4], 2), round(c[3], 2), round(c[5], 2), round(c[6], 2)]
          for c in candidates[:MAX_INSTANCES]]
with open(os.path.join(OUT, 'blend-layout.json'), 'w') as f:
    json.dump(layout, f, separators=(',', ':'))
print('EXPORTED blend-layout.json entries:', len(layout))

# 2. Terrain height grid via KDTree (fast).
ter = bpy.data.objects['Terrain']
pts = [ter.matrix_world @ v.co for v in ter.data.vertices]
kd = KDTree(len(pts))
for i, v in enumerate(pts):
    kd.insert(v, i)
kd.balance()
GRID = 100
SPAN = RADIUS * 2
heights = []
for j in range(GRID + 1):
    wz = -RADIUS + j * SPAN / GRID
    for i in range(GRID + 1):
        wx = -RADIUS + i * SPAN / GRID
        co, idx, dist = kd.find((wx + CX, wz + CY, 0))
        heights.append(round(co.z - BASE_H, 2))
with open(os.path.join(OUT, 'blend-terrain.json'), 'w') as f:
    json.dump({'grid': GRID, 'radius': RADIUS, 'heights': heights}, f, separators=(',', ':'))
print('EXPORTED blend-terrain.json grid:', GRID)

# 3. Flatten procedural materials to representative PBR ramp colours.
mat_colors = {}
for m in bpy.data.materials:
    color = (0.2, 0.3, 0.18, 1.0)
    if m.use_nodes and m.node_tree:
        for n in m.node_tree.nodes:
            if n.type == 'VALTORGB':
                e = n.color_ramp.elements
                c1, c2 = e[0].color, e[-1].color
                color = tuple((c1[i] + c2[i]) * 0.5 for i in range(4))
                break
    mat_colors[m.name] = color
for m in bpy.data.materials:
    try:
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        bsdf.inputs['Base Color'].default_value = mat_colors[m.name]
        bsdf.inputs['Roughness'].default_value = 0.85
        nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    except Exception as exc:
        print('material flatten skipped', m.name, exc)

kits = [o for o in bpy.data.objects if o.type == 'MESH' and any(
    c.name in ('TreeKit', 'PlantKit', 'BankKit') for c in o.users_collection)]
# Game-ready LOD: cap each kit mesh at ~3000 polys so 5,200 GPU instances stay fast.
for o in kits:
    polys = len(o.data.polygons)
    if polys > 3000:
        o.data = o.data.copy()
        if o.name not in bpy.context.scene.collection.objects:
            bpy.context.scene.collection.objects.link(o)
        mod = o.modifiers.new('LOD_Decimate', 'DECIMATE')
        mod.ratio = 3000.0 / polys
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        o.select_set(False)
        print('DECIMATED', o.name, polys, '->', len(o.data.polygons))
expo = bpy.data.scenes.new('BlendKit')
bpy.context.window.scene = expo
for o in kits:
    expo.collection.objects.link(o)
bpy.context.view_layer.update()
for o in expo.objects:
    o.select_set(True)
bpy.context.view_layer.objects.active = expo.objects[0]
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'blend-templates.glb'),
    export_format='GLB', use_selection=True, export_yup=True,
    export_materials='EXPORT', export_cameras=False, export_lights=False,
)
print('EXPORTED blend-templates.glb meshes:', len(kits))
