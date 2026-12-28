"""blender -b --factory-startup --python build_city.py -- --out public/assets/city [--only a,b] [--shots dir]"""
import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
import kit, buildings, props  # noqa: E402,E401


def shot(path, lo, hi):
    """Quick Cycles preview from the front right."""
    sc = bpy.context.scene
    c, r = (lo + hi) / 2, (hi - lo).length / 2
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    d = Vector((.55, -1, .55)).normalized()
    cam.location = c + d * r * 4.2
    cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    cam.data.angle = math.radians(29)
    cam.data.clip_end = 1000
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.data.angle = 3, .1
    sun.rotation_euler = (math.radians(45), 0, math.radians(35))
    for o in (cam, sun):
        sc.collection.objects.link(o)
    sc.camera = cam
    if not sc.world:
        sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get('Background') or sc.world.node_tree.nodes.new('ShaderNodeBackground')
    bg.inputs[0].default_value = (.55, .75, 1, 1)
    bg.inputs[1].default_value = .8
    sc.render.engine = 'CYCLES'
    sc.cycles.device, sc.cycles.samples = 'CPU', 12
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x = sc.render.resolution_y = 320
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--only', default='')
    ap.add_argument('--shots', default='')
    a = ap.parse_args(argv)
    os.makedirs(a.out, exist_ok=True)
    jobs = {**buildings.BUILDERS, **props.BUILDERS}
    names = [n for n in a.only.split(',') if n] or list(jobs)
    kj = os.path.join(a.out, 'kit.json')
    info = json.load(open(kj)) if a.only and os.path.exists(kj) else {}
    for n in names:
        k = kit.Kit()
        jobs[n](k)
        info[n], tris, (lo, hi) = k.finish()
        kit.export(os.path.join(a.out, n + '.glb'))
        print('CITY', n, tris, info[n]['size'], 'x %.1f..%.1f y %.1f..%.1f z %.2f' % (lo.x, hi.x, lo.y, hi.y, lo.z))
        if a.shots:
            shot(os.path.join(a.shots, n + '.png'), lo, hi)
    json.dump({n: info[n] for n in jobs if n in info}, open(kj, 'w'), indent=1)


main()
