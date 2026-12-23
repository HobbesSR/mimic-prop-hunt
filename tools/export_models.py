"""Run in Blender with an open art/*.blend library to write the game's GLB."""
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from mathutils import Matrix


def export_lattice(root):
    """Store the displacement field so even new vertices on a cut follow it."""
    cages = [child for child in root.children if child.type == 'LATTICE']
    if len(cages) != 1:
        raise ValueError(f'{root.name}: expected one lattice under the prop')
    cage = cages[0]
    data = cage.data
    u, v, w = data.points_u, data.points_v, data.points_w
    if min(u, v, w) < 2 or not data.shape_keys or 'Wake' not in data.shape_keys.key_blocks:
        raise ValueError(f'{root.name}: expected a volume with a Wake shape key')
    for axis in 'uvw':
        if getattr(data, 'interpolation_type_' + axis) != 'KEY_LINEAR':
            raise ValueError(f'{root.name}: use Linear lattice interpolation')
    keys = data.shape_keys.key_blocks
    wake = keys['Wake']
    # Convert local Blender axes to game axes. Lattice points run U first.
    axes = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
    local = axes.to_4x4() @ cage.matrix_local
    origin = data.points[0].co
    basis = Matrix([data.points[i].co - origin for i in (1, u, u * v)]).transposed().to_4x4()
    basis.translation = origin
    grid = (local @ basis).inverted()
    offsets = []
    linear = local.to_3x3()
    for point, rest, target in zip(data.points, keys[0].data, wake.data):
        if (point.co - rest.co).length > 1e-5:
            raise ValueError(f'{root.name}: sculpt the Wake key, keep the basis regular')
        offsets.extend(round(x, 6) for x in linear @ (target.co - rest.co))
    root['wake'] = {
        'size': [u, v, w],
        'grid': [value for row in grid for value in row],
        'offsets': offsets,
    }
    # Export the intact prop even if the artist saved a reveal in progress.
    wake.value = 0


def export(allowed):
    source = Path(bpy.data.filepath)
    if source.stem not in allowed:
        raise ValueError(f'Open one of these libraries first: {", ".join(allowed)}')

    roots = [obj for obj in bpy.context.scene.objects if 'asset' in obj]
    if not roots or len({obj['asset'] for obj in roots}) != len(roots):
        raise ValueError('Each model needs a unique asset property')
    bpy.ops.object.select_all(action='DESELECT')
    for root in roots:
        if root.parent or root.type != 'EMPTY':
            raise ValueError(f'{root.name}: the asset origin must be a top-level empty')
        if source.stem == 'props':
            export_lattice(root)
        # Alternative machinery layouts overlap in plan view. Artists can
        # hide a layout with H while they edit another one.
        for child in [root, *root.children_recursive]:
            if child.type == 'LATTICE':
                continue
            child.hide_set(False)
            child.select_set(True)
            if not child.visible_get() or not child.select_get():
                raise ValueError(f'{child.name}: enable its collection and selection before export')

    bpy.context.view_layer.update()
    target = Path(__file__).resolve().parents[1] / 'web' / 'assets' / source.with_suffix('.glb').name
    target.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as folder:
        temporary = Path(folder) / target.name
        living = source.stem == 'mimic'
        keyed = living or source.stem == 'crew'
        result = bpy.ops.export_scene.gltf(
            filepath=str(temporary), export_format='GLB', use_selection=True,
            export_apply=not keyed, export_extras=True, export_yup=True,
            export_animations=False, export_texcoords=False, export_image_format='NONE',
            export_normals=not living, export_materials='NONE' if living else 'EXPORT',
            export_attributes=living, export_vertex_color='ACTIVE' if living else 'MATERIAL',
            export_morph=keyed, export_morph_normal=source.stem == 'crew',
        )
        if result != {'FINISHED'}:
            raise RuntimeError(f'GLB export failed: {result}')
        temporary.replace(target)
    print(f'{target.name}: {len(roots)} models, {target.stat().st_size:,} bytes')


if __name__ == '__main__':
    export(('props', 'mine', 'crew', 'mimic'))
