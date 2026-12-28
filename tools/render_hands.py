"""Render the close-up gloves and pick, or the tool grips with -- --workshop."""
import json
import sys
from pathlib import Path
from math import pi, radians

import bpy
from mathutils import Euler, Matrix, Vector

# Work in a throwaway scene. The source stays laid out on the bench.
assets = {o['asset']: o for o in bpy.context.scene.objects if 'asset' in o}
workshop = '--workshop' in sys.argv
if workshop:
    book = json.loads(Path(bpy.data.filepath).with_name('miniatures.json').read_text(encoding='utf-8'))
    with bpy.data.libraries.load(str(Path(bpy.data.filepath).with_name('mine.blend'))) as (src, dest):
        dest.scenes = src.scenes
    for library in dest.scenes:
        bpy.context.window.scene = library
        bpy.context.view_layer.update()
        assets.update({o['asset']: o for o in library.objects if o.get('workshop')})
scene = bpy.data.scenes.new('Close up')
bpy.context.window.scene = scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 20
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.quality = 94
scene.render.image_settings.color_mode = 'RGBA'
scene.render.resolution_x = 2048 if workshop else 1024
scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Cool fill')
scene.world.color = (0.21, 0.24, 0.29)

def add(name, data):
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj

def stamp(key, centre, rotation, cup=0, scale=(1, 1, 1), parts=None, lever=None):
    root = assets[key]
    fit = Matrix.Translation(centre) @ Euler(rotation).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
    for child in root.children_recursive:
        if child.type != 'MESH' or (parts and not child.name.endswith(parts)):
            continue
        if lever is not None and child.parent != lever:
            continue
        obj = child.copy()
        scene.collection.objects.link(obj)
        obj.parent = None
        obj.matrix_world = fit @ root.matrix_world.inverted() @ child.matrix_world
        if obj.data.shape_keys:
            obj.data.shape_keys.key_blocks['Cup'].value = cup
            obj.data.shape_keys.key_blocks['Grip'].value = 1 - cup
        for slot in obj.material_slots:
            if slot.material.get('suit'):
                cloth = slot.material.copy()
                slot.link = 'OBJECT'
                slot.material = cloth
                base = slot.material.node_tree.nodes.get('Principled BSDF')
                shade = slot.material.get('suit', 1)
                base.inputs['Base Color'].default_value = (0.064 * shade, 0.123 * shade, 0.16 * shade, 1)

def grip(x, z, side):
    stamp('pick.hand', (x, 0, z), (radians(29), 0, side * radians(5)),
          scale=(side * 0.74, 0.88, 0.77), parts=('Gauntlet', 'Wrapped fingers', 'Ratchet'))

# Lay the tip on the same pixel the panel will pivot about. The library
# supplies the grips, and the two arms of the crimper share one pivot.
def tool(key, pose):
    parts = assets[key].children
    tip = next(p.location for p in parts if p.get('tip'))
    turn = (0, radians(pose.get('turn', 0)), 0)
    rotation = Euler(turn).to_matrix()
    hands = [p.location for p in parts if p.get('handle') or p.get('support')]
    levers = sorted((p for p in parts if p.get('lever')), key=lambda p: p['lever'])
    x, y = pose['tip']
    if levers:
        scale = (pose['pin'] - y) / (tip.z - levers[0].location.z) / 1024
    else:
        scale = pose['scale']
    for column, lever in enumerate(levers or [None], pose['column']):
        centre = Vector(((column * 512 + x) / 1024 - 0.5, 0, (320 - y) / 1024)) - rotation @ tip * scale
        stamp(key, centre, turn, scale=(scale,) * 3, lever=lever)
        for point in hands:
            at = centre + rotation @ point * scale
            side = 1 if at.x > centre.x else -1
            if pose.get('twoHands') or side == (lever['lever'] if lever else 1):
                grip(at.x, at.z, side)

if workshop:
    for name, pose in book['workshop'].items():
        tool(book['models'][name]['models'][0], pose)
else:
    stamp('glove', (-0.25, 0, 50/1024), (0.42, 0, -0.095), 0.68)
    stamp('forearm', (-0.25, 0, 50/1024 - 0.256), (pi, 0, 0))
    stamp('upperArm', (-0.25, 0, 50/1024 - 0.546), (pi, 0, 0))
    stamp('pick.hand', (0.232, 0, -0.029), (radians(25), radians(3), radians(21)))

camera = add('Tool plate', bpy.data.cameras.new('Tool plate'))
camera.location = (0.5 if workshop else 0, -2.5, 0)
camera.rotation_euler.x = pi / 2
camera.data.type = 'ORTHO'
camera.data.ortho_scale = scene.render.resolution_x / 1024
scene.camera = camera

def light(name, position, rgb, watts, size):
    obj = add(name, bpy.data.lights.new(name, 'AREA'))
    obj.location = position
    target = Vector((0.5 if workshop else 0, 0, 0))
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()
    obj.data.energy = watts
    obj.data.color = rgb
    obj.data.shape = 'DISK'
    obj.data.size = size

light('Work lamp', (-0.52, -0.52, 0.68), (1, 0.84, 0.62), 15, 0.58)
light('Blue edge', (0.89, 0.14, 0.26), (0.34, 0.68, 1), 12 if workshop else 26, 0.5)
light('Spill', (-0.43, 0.41, -0.04), (1, 0.56, 0.24), 10, 0.44)
if workshop:
    light('Tool fill', (1.53, -0.82, 0.53), (1, 0.92, 0.8), 18, 1.1)
    light('Cool rim', (1.82, 0.09, 0.17), (0.34, 0.68, 1), 17, 0.55)
filename = 'workshop.webp' if workshop else 'hands.webp'
scene.render.filepath = str(Path(bpy.data.filepath).parents[1] / 'web' / 'assets' / filename)
bpy.ops.render.render(write_still=True)
