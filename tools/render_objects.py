"""Render miniature cutouts from the original libraries.

Run from the repository root with Blender 5.3:
  blender --factory-startup -b --disable-autoexec --python-exit-code 1 --python tools/render_objects.py
"""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[1]
RECIPES = json.loads((ROOT / 'art' / 'miniatures.json').read_text(encoding='utf-8'))['models']
RECIPES.update({f'open-{name}': {**recipe, 'opened': True}
                for name, recipe in RECIPES.items() if recipe.get('opens')})

# Give item names after -- to refresh just those cutouts.
names = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if set(names) - RECIPES.keys():
    raise ValueError('Unknown item in ' + ', '.join(names))

# Load scene datablocks without altering the originals on disk.
libraries = {}
for library in sorted({r['library'] for r in RECIPES.values()}):
    with bpy.data.libraries.load(str(ROOT / 'art' / (library + '.blend'))) as (source, target):
        target.scenes = source.scenes
    for source_scene in target.scenes:
        bpy.context.window.scene = source_scene
        # Props can be saved halfway through the hunter's reveal. Photograph
        # the rigid model just as export_lattice does for the game.
        for obj in source_scene.objects:
            if obj.type == 'LATTICE' and obj.data.shape_keys:
                wake = obj.data.shape_keys.key_blocks.get('Wake')
                if wake:
                    wake.value = 0
        bpy.context.view_layer.update()
    libraries[library] = {o['asset']: o for s in target.scenes for o in s.objects if 'asset' in o}

scene = bpy.data.scenes.new('Miniature studio')
bpy.context.window.scene = scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 256
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 90
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Studio fill')
scene.world.color = (0.28, 0.28, 0.28)

def add_light(name, color):
    data = bpy.data.lights.new(name, 'AREA')
    data.shape = 'DISK'
    data.color = color
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj


camera = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.type = 'ORTHO'
lights = [
    (add_light('Key', (1, .86, .70)), (4, -6, 8), 800),
    (add_light('Fill', (.70, .82, 1)), (-5, -2, 4), 500),
    (add_light('Rim', (1, .91, .76)), (1, 5, 6), 900),
]


def light_materials(obj, helmet, opened):
    """Use the colours and signed lamp strengths the player sees in the mine."""
    for slot in obj.material_slots:
        source = slot.material
        if not source:
            continue
        shade = source.get('suit') if helmet else None
        glow = source.get('glow', 0)
        if not shade and not glow:
            continue
        material = source.copy()
        slot.link = 'OBJECT'
        slot.material = material
        inputs = material.node_tree.nodes['Principled BSDF'].inputs
        if shade:
            inputs['Base Color'].default_value = (0.68 * shade, 0.38 * shade, 0.035 * shade, 1)
        if glow:
            # Negative values belong to the red lamps under a missing cell.
            active = opened if glow < 0 else not opened
            inputs['Emission Color'].default_value = inputs['Base Color'].default_value
            inputs['Emission Strength'].default_value = abs(glow) if active else 0


def opened_mesh(child, root, transform):
    """Apply the in-game hinge in Blender's Z-up space, omitting loose contents."""
    owner = child
    while owner != root and 'hinge' not in owner:
        owner = owner.parent
    if 'hinge' not in owner:
        return transform
    kind, a, b, travel = owner['hinge']
    if kind == 4:
        return None
    if kind == 3:
        return Matrix.Translation((0, -travel, 0)) @ transform
    if kind == 1:
        pivot, axis = Vector((0, -b, a)), 'X'
    elif kind == 2:
        pivot, axis = Vector((a, -b, 0)), 'Z'
    else:
        raise ValueError(f'Unsupported hinge type {kind} on {child.name}')
    rotation = Matrix.Rotation(-travel, 4, axis)
    return Matrix.Translation(pivot) @ rotation @ Matrix.Translation(-pivot) @ transform


for name, recipe in RECIPES.items():
    if names and name not in names:
        continue
    view = Vector(recipe.get('view', (6, -8, 6))).normalized()
    camera.rotation_euler = (-view).to_track_quat('-Z', 'Y').to_euler()
    library = libraries[recipe['library']]
    excluded = recipe.get('omit', [])
    base = library[recipe['models'][0]]
    mounts = {o['mount']: base.matrix_world.inverted() @ o.matrix_world
              for o in base.children_recursive if 'mount' in o}
    objects = []
    for key in recipe['models']:
        root = library[key]
        attach = recipe.get('mounts', {}).get(key)
        placement = root.matrix_world.inverted()
        if attach:
            placement = mounts[attach] @ placement
        for child in root.children_recursive:
            if child.type != 'MESH' or any(part in child.name for part in excluded):
                continue
            transform = placement @ child.matrix_world
            if recipe.get('opened'):
                transform = opened_mesh(child, root, transform)
                if transform is None:
                    continue
            obj = child.copy()
            obj.hide_render = False
            scene.collection.objects.link(obj)
            obj.parent = None
            obj.matrix_world = transform
            light_materials(obj, key == 'head', recipe.get('opened', False))
            objects.append(obj)
    bpy.context.view_layer.update()
    # Fit the actual silhouette. A wheel or helmet leaves most of a rotated
    # bounding box empty, making it look tiny beside a rectangular item.
    graph = bpy.context.evaluated_depsgraph_get()
    inverse = camera.rotation_euler.to_matrix().inverted()
    projected = []
    for obj in objects:
        model = obj.evaluated_get(graph)
        transform = inverse.to_4x4() @ model.matrix_world
        projected.extend(transform @ v.co for v in model.data.vertices)
    lo = Vector(tuple(min(p[i] for p in projected) for i in range(3)))
    hi = Vector(tuple(max(p[i] for p in projected) for i in range(3)))
    center = camera.rotation_euler.to_matrix() @ ((lo + hi) / 2)
    span = max(hi.x - lo.x, hi.y - lo.y)
    camera.location = center + view * span * 4
    camera.data.ortho_scale = span / .90
    # The same softbox rig scales with each object.
    for light, offset, energy in lights:
        light.location = center + Vector(offset) * span
        light.rotation_euler = (center - light.location).to_track_quat('-Z', 'Y').to_euler()
        light.data.size = span * 4
        light.data.energy = span * span * energy
    scene.render.filepath = str(ROOT / 'web' / 'assets' / ('item-' + name + '.webp'))
    bpy.ops.render.render(write_still=True)
    for obj in objects:
        bpy.data.objects.remove(obj, do_unlink=True)
