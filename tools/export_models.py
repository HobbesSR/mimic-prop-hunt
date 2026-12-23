"""Run in Blender with an open art/*.blend library to write the game's GLB."""
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy


def export():
    source = Path(bpy.data.filepath)
    if source.stem not in ('props', 'mine', 'crew'):
        raise ValueError('Open props.blend, mine.blend or crew.blend first')

    roots = [obj for obj in bpy.context.scene.objects if 'asset' in obj]
    if not roots or len({obj['asset'] for obj in roots}) != len(roots):
        raise ValueError('Each model needs a unique asset property')
    bpy.ops.object.select_all(action='DESELECT')
    for root in roots:
        if root.parent or root.type != 'EMPTY':
            raise ValueError(f'{root.name}: the asset origin must be a top-level empty')
        root.select_set(True)
        for child in root.children_recursive:
            child.select_set(True)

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


export()
