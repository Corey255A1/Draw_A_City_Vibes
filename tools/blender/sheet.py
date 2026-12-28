"""Projects parts onto the sheet panels: UVs, line art, region map, template json, GLB."""
import json
import math
import os
import struct
import zlib
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import lib

TEX_W, TEX_H = 2048, 1531
TEX_X, TEX_Y, TEX_MM = 14.0, 14.0, 251.4
PPMM = TEX_W / TEX_MM
ART = (22.0, 42.0, 235.4, 158.5)   # inside template.ts ART_BOX
GAP, LABEL = 6.0, 5.0            # mm between panels, label strip above each panel
CELL, CELLS_X0, CELLS_Y0, PER_ROW = 32, 64, 48, 58
SPINNING = {'rotor', 'prop', 'tailrotor', 'flame'}
LABELS = {'left': 'Left side', 'right': 'Right side', 'front': 'Front', 'back': 'Back', 'top': 'Top'}
FIXED = {'!tire': ('#3a3d46', 205), '!slot': ('#23252c', 150), '!pupil': ('#1b1b22', 40), '!glint': ('#ffffff', 255),
         '!blade': ('#50545f', 205), '!metal': ('#9aa3b2', 215), '!rope': ('#8a6a45', 190), '!dark': ('#2b2d36', 180),
         '!flame': ('#ff9a2e', 255), '!wood': ('#a8744a', 200)}


def write_png(path, a):
    h, w = a.shape
    raw = np.empty((h, w + 1), np.uint8)
    raw[:, 0] = 2                      # "up" filter
    raw[0, 1:] = a[0]
    raw[1:, 1:] = a[1:] - a[:-1]
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(raw.tobytes(), 9)) + chunk(b'IEND', b''))


def blur(a, sigma):
    r = int(sigma * 3 + 1)
    k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * sigma * sigma))
    k = (k / k.sum()).astype(np.float32)
    for ax in (0, 1):
        p = np.pad(a, [(r, r) if i == ax else (0, 0) for i in (0, 1)])
        out = np.zeros_like(a)
        for i, w in enumerate(k):
            out += w * (p[i:i + a.shape[0]] if ax == 0 else p[:, i:i + a.shape[1]])
        a = out
    return a


def layout(tree, dims):
    """tree: panel name, ('h', ...) row or ('v', ...) column. Returns scale (mm/unit) and rects in page mm."""
    def size(t, s):
        if isinstance(t, str):
            return dims[t][0] * s, dims[t][1] * s + LABEL
        ch = [size(c, s) for c in t[1:]]
        g = GAP * (len(ch) - 1)
        if t[0] == 'h':
            return sum(c[0] for c in ch) + g, max(c[1] for c in ch)
        return max(c[0] for c in ch), sum(c[1] for c in ch) + g
    lo, hi = 1.0, 200.0
    for _ in range(40):
        m = (lo + hi) / 2
        w, h = size(tree, m)
        lo, hi = (m, hi) if w <= ART[2] and h <= ART[3] else (lo, m)
    s = lo
    rects = {}

    def place(t, x, y, w, h):
        tw, th = size(t, s)
        if isinstance(t, str):
            rects[t] = (x + (w - tw) / 2, y + (h - th) / 2 + LABEL, tw, th - LABEL)
            return
        kids = [size(c, s) for c in t[1:]]
        n = len(kids)
        if t[0] == 'h':
            slack = (w - sum(k[0] for k in kids) - GAP * (n - 1)) / n
            for c, k in zip(t[1:], kids):
                place(c, x, y, k[0] + slack, h)
                x += k[0] + slack + GAP
        else:
            slack = (h - sum(k[1] for k in kids) - GAP * (n - 1)) / n
            for c, k in zip(t[1:], kids):
                place(c, x, y, w, k[1] + slack)
                y += k[1] + slack + GAP
    place(tree, *ART)
    return s, rects


def subdivide(part, step):
    bm = part.bm
    lo = [min(v.co[i] for v in bm.verts) for i in range(3)]
    hi = [max(v.co[i] for v in bm.verts) for i in range(3)]
    for ax in range(3):
        n = int((hi[ax] - lo[ax]) / step)
        for i in range(1, n + 1):
            co, no = Vector((0, 0, 0)), Vector((0, 0, 0))
            co[ax] = lo[ax] + (hi[ax] - lo[ax]) * i / (n + 1)
            no[ax] = 1
            bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), dist=1e-5,
                                   plane_co=co, plane_no=no)


def exposure_dirs(n=40):
    out = []
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n
        a = i * 2.399963
        r = math.sqrt(1 - z * z)
        out.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    return out


def drop_buried(parts):
    """Delete body faces nobody can ever see; remember how exposed the rest are (for the report)."""
    dirs = exposure_dirs()
    vs, fs = [], []
    for p in parts:
        if p.node not in SPINNING:
            base = len(vs)
            p.bm.verts.index_update()
            vs += [v.co.copy() for v in p.bm.verts]
            fs += [[base + v.index for v in f.verts] for f in p.bm.faces]
    bvh = BVHTree.FromPolygons(vs, fs, all_triangles=True)
    for p in parts:
        p.exposed = p.bm.faces.layers.float.new('exposed')
        dead = []
        for f in p.bm.faces:
            c = f.calc_center_median()
            pts = [c] + [c.lerp(v.co, 0.85) for v in f.verts]
            front = [d for d in dirs if d.dot(f.normal) > 0.05]
            free = sum(bvh.ray_cast(q + f.normal * 0.003, d)[2] is None for q in pts for d in front)
            f[p.exposed] = free / max(1, len(front) * len(pts))
            if free == 0 and p.node == 'body':
                dead.append(f)
        bmesh.ops.delete(p.bm, geom=dead, context='FACES')


def build(vid, title, tree, colors, out, version=1):
    parts = lib.PARTS
    for p in parts:
        p.bake_normals()
        if p.grid:
            subdivide(p, p.grid * 1.6)
        bmesh.ops.triangulate(p.bm, faces=list(p.bm.faces))
        bmesh.ops.dissolve_degenerate(p.bm, dist=1e-6, edges=list(p.bm.edges))
        bmesh.ops.triangulate(p.bm, faces=[f for f in p.bm.faces if len(f.verts) > 3])
        p.bm.normal_update()

    drop_buried(parts)
    names = lib.REGIONS
    groups = {g: i + 1 for i, g in enumerate(dict.fromkeys(p.group for p in parts))}
    panels = [v for v in lib.VIEWS if v in str(tree)]

    # one BVH per view (some parts are left out of some drawings)
    trees = {}
    for v in panels:
        vs, fs, info = [], [], []
        for pi, p in enumerate(parts):
            if v in p.hide:
                continue
            base = len(vs)
            p.bm.verts.index_update()
            vs += [x.co.copy() for x in p.bm.verts]
            for f in p.bm.faces:
                fs.append([base + x.index for x in f.verts])
                # a cut belongs on this panel only if most of it faces this way (decided per cut below)
                nd = f.normal.dot(lib.VIEWS[v][0])
                good = nd > 0.4 and all(f.normal.dot(lib.VIEWS[o][0]) < nd + 0.15 for o in panels)
                if f[p.home]:
                    good = v == list(lib.VIEWS)[f[p.home] - 1]
                info.append((f[p.layer] + 1, groups[p.group], f[p.under] + 1, f[p.cut_layer], good))
        trees[v] = (BVHTree.FromPolygons(vs, fs, all_triangles=True), info, vs)

    dims, origin = {}, {}
    for v in panels:
        d, r, u = lib.VIEWS[v]
        vs = trees[v][2]
        a, b = [x.dot(r) for x in vs], [x.dot(u) for x in vs]
        dims[v] = (max(a) - min(a), max(b) - min(b))
        origin[v] = (min(a), max(b))
    s, rects = layout(tree, dims)
    k = s * PPMM                        # texture px per unit
    rects = {v: tuple(c * PPMM for c in (x - TEX_X, y - TEX_Y, w, h)) for v, (x, y, w, h) in rects.items()}

    def to_px(v, p):
        _, r, u = lib.VIEWS[v]
        return rects[v][0] + (p.dot(r) - origin[v][0]) * k, rects[v][1] + (origin[v][1] - p.dot(u)) * k

    # raycast the drawings
    region = np.zeros((TEX_H, TEX_W), np.int16)      # region index + 1
    obj = np.zeros((TEX_H, TEX_W), np.int16)
    depth = np.full((TEX_H, TEX_W), -99, np.float32)
    panel_of = np.zeros((TEX_H, TEX_W), np.uint8)
    face = np.full((TEX_H, TEX_W), -1, np.int32)
    for vi, v in enumerate(panels):
        bvh, info, _ = trees[v]
        d, r, u = lib.VIEWS[v]
        x0, y0, w, h = rects[v]
        ray = bvh.ray_cast
        for py in range(int(y0) - 2, int(y0 + h) + 3):
            up = u * (origin[v][1] - (py + 0.5 - y0) / k) + d * 50
            for px in range(int(x0) - 2, int(x0 + w) + 3):
                hit = ray(up + r * (origin[v][0] + (px + 0.5 - x0) / k), -d)
                if hit[2] is not None:
                    face[py, px], depth[py, px], panel_of[py, px] = hit[2], 50 - hit[3], vi
        m = (face >= 0) & (panel_of == vi)
        reg_, obj_, base_, cut_, good_ = np.array(info, np.int64)[face[m]].T
        n_all, n_good = np.bincount(cut_), np.bincount(cut_, good_)
        hide = (cut_ > 0) & (n_good[cut_] < 0.5 * n_all[cut_])
        region[m], obj[m] = np.where(hide, base_, reg_), obj_

    # region ids
    regs, ids = [], {}
    idmap = np.zeros((TEX_H, TEX_W), np.uint8)
    for vi, v in enumerate(panels):
        for ri, name in enumerate(names):
            m = (region == ri + 1) & (panel_of == vi)
            if m.sum() > 40:
                ids[(name, v)] = len(regs) + 1
                idmap[m] = len(regs) + 1
                regs.append((name, v))
    for name in names:
        ids[(name, 'all')] = len(regs) + 1
        regs.append((name, 'all'))
        if not name.startswith('!') and not any((name, v) in ids for v in panels):
            print('  WARNING region never visible:', name)
    assert len(regs) < 255

    def swatch(i):
        return CELLS_X0 + (i - 1) % PER_ROW * CELL, CELLS_Y0 + (i - 1) // PER_ROW * CELL

    margin = 5                          # px kept clear of the outline of a neighbouring object

    def clear(p, v, q, n, r):
        """Is q (surface point, normal n) visible in panel v and away from object outlines?"""
        d = lib.VIEWS[v][0]
        if trees[v][0].ray_cast(q + d * 0.004 + n * 0.002, d)[2] is not None:
            return False
        x, y = to_px(v, q)
        x, y, g = int(x), int(y), groups[p.group]
        if not (region[max(y - 3, 0):y + 4, max(x - 3, 0):x + 4] == r + 1).any():
            return False     # drawn as something else here
        for dx, dy in ((margin, 0), (-margin, 0), (0, margin), (0, -margin)):
            yy, xx = min(max(y + dy, 0), TEX_H - 1), min(max(x + dx, 0), TEX_W - 1)
            if obj[yy, xx] != g:
                return False
        return True

    def points(f):
        c = f.calc_center_median()
        return [c] + [c.lerp(x.co, 0.75) for x in f.verts]

    # refine triangles that straddle an occluder so the changeover follows its outline
    for p in parts:
        if p.node != 'body':
            continue
        for _ in range(4):
            es = set()
            for f in p.bm.faces:
                if names[f[p.layer]].startswith('!') or max(e.calc_length() for e in f.edges) < 0.05:
                    continue
                v = max(panels, key=lambda v: f.normal.dot(lib.VIEWS[v][0]))
                if f.normal.dot(lib.VIEWS[v][0]) < 0.48 or v in p.hide:
                    continue
                if len({clear(p, v, q, f.normal, f[p.layer]) for q in points(f)}) == 2:
                    es.update(e for e in f.edges if e.calc_length() > 0.04)
            if not es:
                break
            bmesh.ops.subdivide_edges(p.bm, edges=list(es), cuts=1)
            bmesh.ops.triangulate(p.bm, faces=[f for f in p.bm.faces if len(f.verts) > 3])
            p.bm.normal_update()

    # Slivers whose scan would be mostly outline ink are not used, not even their average color.
    # Same 6 px interior rule as src/shared/textureOps.ts.
    q = 6
    core = np.zeros_like(idmap)
    c = idmap[q:-q, q:-q]
    core[q:-q, q:-q] = c * ((idmap[q:-q, :-2 * q] == c) & (idmap[q:-q, 2 * q:] == c)
                            & (idmap[:-2 * q, q:-q] == c) & (idmap[2 * q:, q:-q] == c))
    inside = np.bincount(core.ravel(), minlength=256)
    usable = {key for key, i in ids.items() if key[1] != 'all' and inside[i] >= 150}

    # UVs
    area = {'view': 0.0, 'swatch': 0.0, 'under': 0.0}
    worst = {}
    nodes = {}
    for p in parts:
        nodes.setdefault(p.node, []).append(p)
    for p in parts:
        for f in p.bm.faces:
            name = names[f[p.layer]]
            fixed = name.startswith('!')
            n = f.normal
            fa = f.calc_area() * f[p.exposed]
            order = sorted(panels, key=lambda v: -n.dot(lib.VIEWS[v][0]))
            pick = None
            if f[p.home]:
                order = [list(lib.VIEWS)[f[p.home] - 1]]
            for v in ([] if fixed else order):
                if n.dot(lib.VIEWS[v][0]) < (0.2 if f[p.home] else 0.48):
                    break
                if v not in p.hide and (name, v) in usable and all(clear(p, v, q, n, f[p.layer]) for q in points(f)):
                    pick = v
                    break
            if pick:
                area['view'] += fa
                f.material_index = panels.index(pick)
                continue
            under = n.z < -0.5
            v = order[0]
            key = (name, v) if (name, v) in usable and not under and not fixed else (name, 'all')
            f.material_index = 10 + ids[key]
            if not fixed:
                area['under' if under else 'swatch'] += fa
                if not under:
                    worst[(p.node, name, v)] = worst.get((p.node, name, v), 0) + fa
        # a projection is linear, so coplanar faces sharing one can be merged without changing the look
        bmesh.ops.dissolve_limit(p.bm, angle_limit=math.radians(0.6), verts=list(p.bm.verts), edges=list(p.bm.edges),
                                 delimit={'MATERIAL'})
        bmesh.ops.triangulate(p.bm, faces=list(p.bm.faces))
    for node, ps in nodes.items():
        verts, faces, uvs, nrms = [], [], [], []
        for p in ps:
            p.bm.verts.index_update()
            base = len(verts)
            verts += [x.co - ps[0].pivot for x in p.bm.verts]
            nrms += [x[p.nrm].normalized() for x in p.bm.verts]
            for f in p.bm.faces:
                faces.append([base + x.index for x in f.verts])
                if f.material_index < 10:
                    uvs += [to_px(panels[f.material_index], x.co) for x in f.verts]
                else:
                    x, y = swatch(f.material_index - 10)
                    uvs += [(x + CELL / 2, y + CELL / 2)] * 3
        me = bpy.data.meshes.new(node)
        me.from_pydata(verts, [], faces)
        uv = me.uv_layers.new(name='UVMap')
        uv.data.foreach_set('uv', [c for x, y in uvs for c in (x / TEX_W, 1 - y / TEX_H)])
        me.shade_smooth()
        me.normals_split_custom_set_from_vertices(nrms)
        mat = bpy.data.materials.get('paint') or bpy.data.materials.new('paint')
        mat.use_nodes = True
        for nd in mat.node_tree.nodes:
            if nd.type == 'BSDF_PRINCIPLED':
                nd.inputs['Roughness'].default_value = 0.7
                nd.inputs['Metallic'].default_value = 0
        me.materials.append(mat)
        o = bpy.data.objects.new(node, me)
        o.location = ps[0].pivot
        bpy.context.scene.collection.objects.link(o)
    tot = sum(area.values())
    print('  %s: scale %.1f mm/unit, tris %d, drawn %.1f%%, hidden swatch %.1f%%, underside %.1f%%' % (
        vid, s, sum(len(p.bm.faces) for p in parts), *(100 * area[x] / tot for x in ('view', 'swatch', 'under'))))
    for key, a in sorted(worst.items(), key=lambda t: -t[1])[:6]:
        print('    hidden %-28s %.1f%%' % ('/'.join(key), 100 * a / tot))

    # line art
    def edges(diff_fn):
        e = np.zeros((TEX_H, TEX_W), bool)
        e[:, :-1] |= diff_fn(np.s_[:, :-1], np.s_[:, 1:])
        e[:-1] |= diff_fn(np.s_[:-1], np.s_[1:])
        return e

    inner = edges(lambda a, b: (region[a] != region[b]) | (obj[a] != obj[b]) | (abs(depth[a] - depth[b]) > 0.15))
    outer = edges(lambda a, b: (region[a] == 0) != (region[b] == 0))

    def ink(mask, mm):
        up = np.repeat(np.repeat(mask, 2, 0), 2, 1).astype(np.float32)
        half = mm / 2 * PPMM * 2
        sig = half * 0.72
        t = 2 / (sig * 2.5066) * math.exp(-half * half / (2 * sig * sig))
        b = blur(up, sig)
        return np.clip((b - t * 0.8) / (t * 0.4), 0, 1)
    dark = np.maximum(ink(inner, 0.55), ink(outer, 0.85))
    fill = np.full(len(names) + 1, 255, np.float32)
    for i, n in enumerate(names):
        if n.startswith('!'):
            fill[i + 1] = FIXED[n][1]
    paper = np.repeat(np.repeat(fill[region], 2, 0), 2, 1)
    lines = np.minimum(paper, 255) * (1 - dark) + 20 * dark

    sd = os.path.join(out, 'sheets')
    os.makedirs(sd, exist_ok=True)
    os.makedirs(os.path.join(out, 'vehicles'), exist_ok=True)
    write_png(os.path.join(sd, vid + '_lines.png'), lines.round().astype(np.uint8))
    write_png(os.path.join(sd, vid + '_regions.png'), idmap)
    js = {'id': vid, 'version': version, 'title': title, 'texW': TEX_W, 'texH': TEX_H, 'regions': [], 'panels': []}
    for i, (name, v) in enumerate(regs, 1):
        fixed = name.startswith('!')
        js['regions'].append({'id': i, 'name': name.lstrip('!'), 'panel': v, 'fixed': fixed,
                              'color': FIXED[name][0] if fixed else colors[name], 'swatch': [*swatch(i), CELL, CELL]})
    for v in panels:
        js['panels'].append({'name': v, 'label': LABELS[v], 'rect': [round(c, 1) for c in rects[v]]})
    with open(os.path.join(sd, vid + '.json'), 'w') as f:
        json.dump(js, f, indent=1)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'vehicles', vid + '.glb'), export_format='GLB',
                              export_apply=True, export_yup=True, export_cameras=False, export_lights=False,
                              export_animations=False)
