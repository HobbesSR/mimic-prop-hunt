"""Render close-ups for the latch and the seam from the crew library."""
from pathlib import Path
from math import pi, radians

import bpy
from mathutils import Euler, Matrix, Vector

# Work in a throwaway scene. The source stays laid out on the bench.
assets = {o['asset']: o for o in bpy.context.scene.objects if 'asset' in o}
scene = bpy.data.scenes.new('Close up')
bpy.context.window.scene = scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 20
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.quality = 94
scene.render.image_settings.color_mode = 'RGBA'
scene.render.resolution_x = 1024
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

def stamp(key, centre, rotation, cup=0):
    root = assets[key]
    fit = Matrix.Translation(centre) @ Euler(rotation).to_matrix().to_4x4()
    for child in root.children_recursive:
        if child.type != 'MESH':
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

# A 1 m square spans 1024 px. The left wrist lands at (256, 270).
stamp('glove', (-0.25, 0, 50/1024), (0.42, 0, -0.095), 0.68)
stamp('forearm', (-0.25, 0, 50/1024 - 0.256), (pi, 0, 0))
stamp('upperArm', (-0.25, 0, 50/1024 - 0.546), (pi, 0, 0))
stamp('pick.hand', (0.232, 0, -0.029), (radians(25), radians(3), radians(21)))

camera = add('Tool plate', bpy.data.cameras.new('Tool plate'))
camera.location = (0, -2.5, 0)
camera.rotation_euler.x = pi / 2
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 1
scene.camera = camera

def light(name, position, rgb, watts, size):
    obj = add(name, bpy.data.lights.new(name, 'AREA'))
    obj.location = position
    obj.rotation_euler = (-Vector(position)).to_track_quat('-Z', 'Y').to_euler()
    obj.data.energy = watts
    obj.data.color = rgb
    obj.data.shape = 'DISK'
    obj.data.size = size

light('Work lamp', (-0.52, -0.52, 0.68), (1, 0.84, 0.62), 15, 0.58)
light('Blue edge', (0.89, 0.14, 0.26), (0.34, 0.68, 1), 26, 0.5)
light('Spill', (-0.43, 0.41, -0.04), (1, 0.56, 0.24), 10, 0.44)
scene.render.filepath = str(Path(bpy.data.filepath).parents[1] / 'web' / 'assets' / 'hands.webp')
bpy.ops.render.render(write_still=True)
