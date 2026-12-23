"""Export room geometry, station anchors and the fitted machinery from art/level.blend.

Run from the repository root:
  blender --factory-startup -b art/level.blend --disable-autoexec --python-exit-code 1 --python tools/export_level.py

Edit object location and scale in metres. Room meshes are unit templates, with
height in the Z scale. Door frames use X/Y scale for their half-width. The
custom properties define order, sector, rock fraction, and door orientation.
The X axis is game x, the Y axis is negative game z, and Z is height.
"""
import math
from pathlib import Path
import struct
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_models import export


def number(value):
    """Round to the same f32 used by the Rust map, then emit a round-trip literal."""
    value = struct.unpack('<f', struct.pack('<f', value))[0]
    if not math.isfinite(value):
        raise ValueError('Plan values must be finite f32 values')
    if value.is_integer() and abs(value) < 1e7:
        return f'{value:.1f}'
    for precision in range(1, 10):
        result = format(value, f'.{precision}g')
        if struct.pack('<f', float(result)) == struct.pack('<f', value):
            return result if '.' in result or 'e' in result else result + '.0'
    raise ValueError('Could not format f32 value')


def ordered(objects, label, object_type='MESH'):
    objects = list(objects)
    if not objects:
        raise ValueError(f'Missing {label}')
    for obj in objects:
        if obj.type != object_type or type(obj.get('order')) is not int:
            raise ValueError(f'{obj.name}: expected {object_type} with an integer order')
    objects.sort(key=lambda obj: obj['order'])
    if [obj['order'] for obj in objects] != list(range(len(objects))):
        raise ValueError(f'{label} order must be consecutive from zero')
    return objects


def check_transform(obj, parent=None):
    if obj.parent != parent or any(abs(angle) > 1e-7 for angle in obj.rotation_euler) or obj.rotation_mode != 'XYZ':
        raise ValueError(f'{obj.name}: check parent and use zero XYZ rotation')
    if obj.location.z != 0 or any(not math.isfinite(v) or v <= 0 for v in obj.scale):
        raise ValueError(f'{obj.name}: place at ground level with positive finite scale')
    if any(not math.isfinite(v) for v in obj.location):
        raise ValueError(f'{obj.name}: location must be finite')


def check_mesh(obj, expected_name):
    # These meshes visualize the analytic shapes. Mesh edits would otherwise
    # silently disagree with the exported parameters, so reject them.
    if obj.data.name != expected_name or obj.data.is_editmode:
        raise ValueError(f'{obj.name}: use the original unit mesh and edit its object transform')
    if expected_name == 'Rectangular room volume':
        expected = [(x, y, z) for z in (0, 1) for y in (-1, 1) for x in (-1, 1)]
    elif expected_name == 'Circular room volume':
        expected = [(math.cos(2 * math.pi * i / 48), math.sin(2 * math.pi * i / 48), z)
                    for z in (0, 1) for i in range(48)]
    elif expected_name == 'Door frame across z':
        expected = [(0, y, z) for z in (0, 1) for y in (-1, 1)]
    else:
        expected = [(x, 0, z) for z in (0, 1) for x in (-1, 1)]
    actual = [tuple(vertex.co) for vertex in obj.data.vertices]
    if len(actual) != len(expected) or any(
        not any(all(abs(a - b) < 1e-6 for a, b in zip(vertex, target)) for target in expected)
        for vertex in actual
    ):
        raise ValueError(f'{obj.name}: unit mesh was edited; edit its object transform instead')


def footprint(obj):
    kind = obj.get('kind')
    x, y, _ = obj.location
    sx, sy, _ = obj.scale
    if kind == 'rect':
        return f'Rect({number(x-sx)}, {number(-y-sy)}, {number(x+sx)}, {number(-y+sy)})'
    if kind == 'disc' and sx == sy:
        return f'Disc({number(x)}, {number(-y)}, {number(sx)})'
    raise ValueError(f'{obj.name}: kind must be rect or a disc with equal X/Y scale')


def room_record(obj):
    check_transform(obj)
    sector = obj.get('sector')
    rock = obj.get('rock')
    if type(sector) is not int or not 0 <= sector <= 5:
        raise ValueError(f'{obj.name}: sector must be an integer from 0 to 5')
    if not isinstance(rock, (int, float)) or not 0 <= rock <= 1:
        raise ValueError(f'{obj.name}: rock must be between 0 and 1')
    expected_mesh = {'rect': 'Rectangular room volume', 'disc': 'Circular room volume'}.get(obj.get('kind'))
    check_mesh(obj, expected_mesh)
    return f'        ({footprint(obj)}, {sector}, {number(obj.scale.z)}, {number(rock)}),'


def door_record(obj):
    check_transform(obj)
    along_x = obj.get('along_x')
    if type(along_x) is not bool or obj.scale.x != obj.scale.y:
        raise ValueError(f'{obj.name}: along_x must be boolean and X/Y scales must match')
    if obj.scale.x not in (1.25, 1.5, 2) or obj.scale.z != 3:
        raise ValueError(f'{obj.name}: choose a portal half-width of 1.25, 1.5 or 2, and height 3')
    expected_mesh = 'Door frame across z' if along_x else 'Door frame across x'
    check_mesh(obj, expected_mesh)
    return f'        ({number(obj.location.x)}, {number(-obj.location.y)}, {number(obj.scale.x)}, {str(along_x).lower()}),'


def stations():
    anchors = bpy.data.collections['Wall stations'].objects
    lines = []
    for obj in ordered(anchors, 'wall stations', 'EMPTY'):
        check_transform(obj)
        key, sector = obj.get('station'), obj.get('sector')
        if key not in ('Manifold', 'Resupply', 'Node') or type(sector) is not int or not 0 <= sector <= 5:
            raise ValueError(f'{obj.name}: check station and sector')
        x, y, _ = obj.location
        lines.append(f'    (Station::{key}, {number(x)}, {number(-y)}, {sector}),')
    return lines


def machinery(key):
    layouts = {obj['asset']: obj for obj in bpy.context.scene.objects
               if obj.get('asset', '').startswith(key + '.')}
    if not layouts or set(layouts) != {f'{key}.{i}' for i in range(len(layouts))}:
        raise ValueError(f'Use consecutive layouts starting at {key}.0')
    for i in range(len(layouts)):
        root = layouts[f'{key}.{i}']
        check_transform(root)
        if any(root.location) or tuple(root.scale) != (1, 1, 1):
            raise ValueError(f'{root.name}: keep layout at the origin with unit scale')
        shapes = []
        for obj in ordered(root.children, root.name, 'EMPTY'):
            check_transform(obj, root)
            if not obj.children:
                raise ValueError(f'{obj.name}: missing machine model')
            shapes.append(footprint(obj))
        yield '    &[' + ', '.join(shapes) + '],'


def main():
    root = bpy.data.collections.get('Mine plan')
    doors = bpy.data.collections.get('Door controls')
    if root is None or doors is None or doors.name not in root.children:
        raise ValueError('Expected Mine plan and its Door controls collection')
    rooms = [obj for collection in root.children if collection != doors for obj in collection.objects]
    room_lines = [room_record(obj) for obj in ordered(rooms, 'rooms')]
    door_lines = [door_record(obj) for obj in ordered(doors.objects, 'doors')]
    output = '\n'.join([
        '//! Generated by tools/export_level.py from art/level.blend. Do not edit by hand.',
        '', 'use super::{Door, Room, Shape, Shape::*, Station};', '',
        'pub(super) fn rooms() -> Vec<Room> {', '    vec![', *room_lines, '    ]', '}', '',
        'pub(super) fn doors() -> Vec<Door> {', '    vec![', *door_lines, '    ]', '}', '',
        'pub(super) const STATIONS: &[(Station, f32, f32, usize)] = &[', *stations(), '];', '',
        'pub(super) const PRESSES: &[&[Shape]] = &[', *machinery('press'), '];', '',
        'pub(super) const TANKS: &[&[Shape]] = &[', *machinery('tank'), '];', '',
    ])
    export(('level',))
    destination = Path(__file__).resolve().parent.parent / 'core' / 'src' / 'map' / 'plan.rs'
    destination.write_text(output, encoding='utf-8', newline='\n')
    print(f'Exported {destination}')


main()
