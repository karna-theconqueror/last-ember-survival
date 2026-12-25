"""Build Amazon rainforest flora and animated wildlife in Blender 5.3 and export GLBs.

Run headlessly:
  blender --background --factory-startup --python scripts/build-amazon.py
"""
import bpy
import math
import os
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
TEX = os.path.join(ROOT, 'public', 'assets', 'textures')
OUT = os.path.join(ROOT, 'public', 'assets', 'amazon')
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


def load_tex(name):
    img = bpy.data.images.load(os.path.join(TEX, name), check_existing=True)
    return img


def mat_solid(name, color, rough=0.85):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    return m


def mat_cutout(name, image_name, tint=(1.0, 1.0, 1.0, 1.0)):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = load_tex(image_name)
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    bsdf.inputs['Roughness'].default_value = 0.9
    m.use_backface_culling = False
    try:
        m.blend_method = 'CLIP'
        m.alpha_threshold = 0.42
    except Exception:
        pass
    return m


BARK = mat_cutout('JungleBark', 'knotted_pine_bark_diffuse.webp')
LEAF = mat_cutout('JungleLeaves', 'jungle_leaves.webp')
FROND = mat_cutout('PalmFrond', 'palm_frond.webp')
VINE = mat_solid('Vine', (0.16, 0.28, 0.14), 0.95)


def link(obj, parent=None):
    bpy.context.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    return obj


def cone(name, r1, r2, h, segments=8, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), parent=None):
    bpy.ops.mesh.primitive_cone_add(vertices=segments, radius1=r1, radius2=r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    if mat:
        o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o


def cylinder(name, r, h, mat, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, verts=8):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o


def card(name, w, h, mat, loc, rot, parent=None):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = (w, h, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o


def empty(name, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(o)
    o.location = loc
    return o


# ---------------------------------------------------------------------------
# A. Amazon rainforest flora
# ---------------------------------------------------------------------------
def build_jungle_tree(name, x, height, rng_seed, canopy_scale=1.0):
    root = empty(name, (x, 0, 0))
    trunk = cone(f'{name}_Trunk', 0.42, 0.18, height, 9, BARK, (0, 0, height * 0.5), parent=root)
    # Buttress roots flaring from the base
    for i in range(5):
        a = i * math.tau / 5 + rng_seed * 0.4
        flange = cone(f'{name}_Buttress{i}', 0.26, 0.05, 2.1, 5, BARK,
                      (math.cos(a) * 0.42, math.sin(a) * 0.42, 0.95),
                      (0, 0, a), parent=root)
        flange.scale.y = 0.35
    # Upper spreading branches
    for i in range(4):
        a = i * math.tau / 4 + rng_seed
        b = cone(f'{name}_Branch{i}', 0.12, 0.04, 3.2, 6, BARK,
                 (math.cos(a) * 1.1, math.sin(a) * 1.1, height * 0.72),
                 (math.sin(a) * 0.55, -math.cos(a) * 0.55, 0), parent=root)
    # Domed layers of broadleaf canopy cards (tilted so their leaf faces read from the side)
    for level in range(3):
        z = height * (0.60 + level * 0.15)
        w = (5.4 - level * 1.0) * canopy_scale
        for k in range(4):
            a = k * math.pi / 2 + level * 0.4
            card(f'{name}_Canopy{level}_{k}', w, w * 1.15, LEAF,
                 (math.cos(a) * 0.45, math.sin(a) * 0.45, z),
                 (math.radians(64 + level * 6), 0, a), parent=root)
    # Hanging vines
    for i in range(4):
        a = i * math.tau / 4 + 0.5
        vine = cylinder(f'{name}_Vine{i}', 0.025, 3.4 + (i % 2), VINE,
                        (math.cos(a) * 1.5, math.sin(a) * 1.5, height * 0.56), parent=root, verts=5)
        vine.rotation_euler = (0.08, -0.08, 0)
    return root


def build_palm(name, x, height, lean=0.22):
    root = empty(name, (x, 0, 0))
    segments = 7
    for i in range(segments):
        t = i / segments
        z = height * (i + 0.5) / segments
        dx = lean * (t ** 1.5) * 2.2
        seg = cylinder(f'{name}_Trunk{i}', 0.20 - t * 0.09, height / segments + 0.08, BARK,
                       (dx, 0, z), (0, -lean * t * 0.25, 0), parent=root, verts=7)
    crown_x = lean * 2.2
    for i in range(9):
        a = i * math.tau / 9
        frond = card(f'{name}_Frond{i}', 2.9, 4.6, FROND,
                     (crown_x + math.cos(a) * 1.45, math.sin(a) * 1.45, height - 0.2),
                     (0.85, 0, a + math.pi / 2), parent=root)
    return root


def build_undergrowth(name, x, seed):
    root = empty(name, (x, 0, 0))
    for i in range(6):
        a = i * math.tau / 6 + seed
        card(f'{name}_Leaf{i}', 1.7, 2.1, LEAF,
             (math.cos(a) * 0.55, math.sin(a) * 0.55, 0.85),
             (math.radians(55), 0, a), parent=root)
    return root


# All variants are templates at origin; Three.js extracts each named group and instances it.
build_jungle_tree('JungleTree_A', 0, 11.5, 0.2, 1.0)
build_jungle_tree('JungleTree_B', 0, 14.0, 1.1, 1.12)
build_jungle_tree('JungleTree_C', 0, 9.5, 2.4, 0.9)
build_palm('PalmTree_A', 0, 10.5, 0.22)
build_palm('PalmTree_B', 0, 8.5, -0.28)
build_undergrowth('Undergrowth_A', 0, 0.3)
build_undergrowth('Undergrowth_B', 0, 1.7)

bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'jungle.glb'),
    export_format='GLB',
    export_apply=False,
    export_yup=True,
    export_materials='EXPORT',
    export_texcoords=True,
    export_normals=True,
    export_cameras=False,
    export_lights=False,
)
print('EXPORTED jungle.glb')

# ---------------------------------------------------------------------------
# B. Animated Amazon wildlife
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)

RED = mat_solid('MacawRed', (0.55, 0.03, 0.02), 0.7)
BLUE = mat_solid('MacawBlue', (0.02, 0.07, 0.45), 0.7)
YELLOW = mat_solid('BeakYellow', (0.75, 0.48, 0.06), 0.55)
DARK = mat_solid('EyeDark', (0.01, 0.01, 0.01), 0.3)
BROWN = mat_solid('CapyBrown', (0.16, 0.08, 0.04), 0.95)
OLIVE = mat_solid('CaimanOlive', (0.045, 0.10, 0.035), 0.8)
MORPHO = mat_solid('MorphoBlue', (0.02, 0.18, 0.60), 0.55)


def sphere(name, r, mat, loc, scale=(1, 1, 1), parent=None, seg=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=8, radius=r, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o


def box(name, size, mat, loc, parent=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    o.data.materials.append(mat)
    if parent:
        o.parent = parent
    return o


def animate_rot(obj, axis, values, frames, action_name):
    obj.animation_data_create()
    act = bpy.data.actions.new(action_name)
    obj.animation_data.action = act
    for f, v in zip(frames, values):
        rot = [0.0, 0.0, 0.0]
        rot[axis] = v
        obj.rotation_euler = rot
        obj.keyframe_insert(data_path='rotation_euler', frame=f)


def animate_loc(obj, axis, values, frames, action_name):
    obj.animation_data_create()
    act = bpy.data.actions.new(action_name)
    obj.animation_data.action = act
    for f, v in zip(frames, values):
        p = list(obj.location)
        p[axis] = v
        obj.location = p
        obj.keyframe_insert(data_path='location', frame=f)


# Macaw (flying parrot)
macaw = empty('Macaw', (0, 0, 2.2))
sphere('Macaw_Body', 0.22, RED, (0, 0, 0), (0.85, 0.9, 1.5), macaw)
sphere('Macaw_Head', 0.17, RED, (0, 0, 0.42), (1, 1, 1.05), macaw)
cone('Macaw_Beak', 0.08, 0.01, 0.18, 6, YELLOW, (0, -0.22, 0.40), (math.pi / 2, 0, 0), macaw)
sphere('Macaw_EyeL', 0.025, DARK, (0.13, -0.08, 0.47), parent=macaw)
sphere('Macaw_EyeR', 0.025, DARK, (-0.13, -0.08, 0.47), parent=macaw)
box('Macaw_Tail', (0.14, 0.06, 0.72), BLUE, (0, 0.12, -0.62), macaw, (0.2, 0, 0))
wing_l = empty('Macaw_WingL', (0.14, 0, 0.15)); wing_l.parent = macaw
box('Macaw_WingLMesh', (0.55, 0.28, 0.05), BLUE, (0.28, 0, 0), wing_l)
wing_r = empty('Macaw_WingR', (-0.14, 0, 0.15)); wing_r.parent = macaw
box('Macaw_WingRMesh', (0.55, 0.28, 0.05), BLUE, (-0.28, 0, 0), wing_r)
animate_rot(wing_l, 1, [0.0, 0.85, 0.0, -0.65, 0.0], [1, 6, 11, 16, 21], 'Macaw_Fly')
animate_rot(wing_r, 1, [0.0, -0.85, 0.0, 0.65, 0.0], [1, 6, 11, 16, 21], 'Macaw_Fly')

# Capybara (riverbank rodent)
capy = empty('Capybara', (8, 0, 0))
sphere('Capy_Body', 0.42, BROWN, (0, 0, 0.50), (0.85, 1.55, 0.82), capy)
sphere('Capy_Head', 0.28, BROWN, (0, -0.78, 0.62), (0.9, 1.05, 0.9), capy)
sphere('Capy_Snout', 0.16, BROWN, (0, -1.02, 0.54), (1.05, 1.0, 0.78), capy)
sphere('Capy_EarL', 0.055, DARK, (0.17, -0.68, 0.88), parent=capy)
sphere('Capy_EarR', 0.055, DARK, (-0.17, -0.68, 0.88), parent=capy)
sphere('Capy_EyeL', 0.03, DARK, (0.19, -0.92, 0.72), parent=capy)
sphere('Capy_EyeR', 0.03, DARK, (-0.19, -0.92, 0.72), parent=capy)
for side, sx in [('L', 0.22), ('R', -0.22)]:
    for tag, sy in [('F', -0.38), ('B', 0.38)]:
        leg = empty(f'Capy_Leg{side}{tag}', (sx, sy, 0.32)); leg.parent = capy
        cylinder(f'Capy_Leg{side}{tag}Mesh', 0.07, 0.34, BROWN, (0, 0, -0.17), parent=leg, verts=7)
        phase = 0 if (side + tag) in ('LF', 'RB') else math.pi
        animate_rot(leg, 0, [math.sin(i * math.pi / 6 + phase) * 0.45 for i in range(13)],
                    list(range(1, 14)), 'Capybara_Walk')

# Caiman (river predator)
caiman = empty('Caiman', (16, 0, 0))
sphere('Caiman_Body', 0.32, OLIVE, (0, 0, 0.26), (0.95, 2.7, 0.55), caiman)
sphere('Caiman_Snout', 0.20, OLIVE, (0, -1.26, 0.22), (0.85, 2.1, 0.48), caiman)
sphere('Caiman_EyeL', 0.035, YELLOW, (0.14, -0.82, 0.40), parent=caiman)
sphere('Caiman_EyeR', 0.035, YELLOW, (-0.14, -0.82, 0.40), parent=caiman)
for i in range(7):
    cone(f'Caiman_Scute{i}', 0.07, 0.01, 0.14, 4, OLIVE, (0, -0.6 + i * 0.24, 0.46), parent=caiman)
tail = empty('Caiman_Tail', (0, 0.9, 0.24)); tail.parent = caiman
cone('Caiman_TailMesh', 0.24, 0.02, 1.8, 8, OLIVE, (0, 0.85, 0), (math.pi / 2, 0, 0), tail)
animate_rot(tail, 2, [math.sin(i * math.pi / 6) * 0.32 for i in range(13)],
            list(range(1, 14)), 'Caiman_Swim')
for side, sx in [('L', 0.30), ('R', -0.30)]:
    for tag, sy in [('F', -0.6), ('B', 0.6)]:
        leg = empty(f'Caiman_Leg{side}{tag}', (sx, sy, 0.20)); leg.parent = caiman
        cylinder(f'Caiman_Leg{side}{tag}Mesh', 0.075, 0.22, OLIVE, (0, 0, -0.11), parent=leg, verts=6)

# Blue morpho butterfly
butterfly = empty('Butterfly', (24, 0, 1.5))
box('Butterfly_Body', (0.05, 0.05, 0.34), DARK, (0, 0, 0), butterfly)
bl = empty('Butterfly_WingL', (0.03, 0, 0.05)); bl.parent = butterfly
box('Butterfly_WingLMesh', (0.34, 0.02, 0.30), MORPHO, (0.17, 0, 0), bl)
br = empty('Butterfly_WingR', (-0.03, 0, 0.05)); br.parent = butterfly
box('Butterfly_WingRMesh', (0.34, 0.02, 0.30), MORPHO, (-0.17, 0, 0), br)
animate_rot(bl, 1, [0.0, 1.1, 0.0], [1, 5, 9], 'Butterfly_Fly')
animate_rot(br, 1, [0.0, -1.1, 0.0], [1, 5, 9], 'Butterfly_Fly')

bpy.context.scene.frame_start = 1
bpy.context.scene.frame_end = 21
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'wildlife.glb'),
    export_format='GLB',
    export_animations=True,
    export_yup=True,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
)
print('EXPORTED wildlife.glb')
