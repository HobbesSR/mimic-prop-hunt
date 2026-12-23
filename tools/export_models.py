"""Run in Blender with an open art/*.blend library to write the game's GLB."""
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy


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
        # Alternative machinery layouts overlap in plan view. Artists can
        # hide a layout with H while they edit another one.
        for child in [root, *root.children_recursive]:
            child.hide_set(False)
            child.select_set(True)
            if not child.visible_get() or not child.select_get():
                raise ValueError(f'{child.name}: enable its collection and selection before export')

    target = Path(__file__).resolve().parents[1] / 'web' / 'assets' / source.with_suffix('.glb').name
    target.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as folder:
        temporary = Path(folder) / target.name
        result = bpy.ops.export_scene.gltf(
            filepath=str(temporary), export_format='GLB', use_selection=True,
            export_apply=True, export_extras=True, export_yup=True,
            export_animations=False, export_texcoords=False, export_image_format='NONE',
            export_normals=True, export_materials='EXPORT',
        )
        if result != {'FINISHED'}:
            raise RuntimeError(f'GLB export failed: {result}')
        temporary.replace(target)
    print(f'{target.name}: {len(roots)} models, {target.stat().st_size:,} bytes')


if __name__ == '__main__':
    export(('props', 'mine', 'crew'))
