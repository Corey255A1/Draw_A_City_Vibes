"""Small vertex-colored modelling kit for the city props. Front = -Y, up = +Z, metres."""
import math
from contextlib import contextmanager
import bpy
import bmesh
from mathutils import Matrix, Vector, Euler

C = dict(
    white="#fffaf0", cream="#fff0cf", red="#f0483e", darkred="#c4322f", orange="#ff9233", yellow="#ffcf3a",
    lime="#a4d65e", green="#5bbf5a", dkgreen="#3a9a55", teal="#35b8ac", sky="#7fd0f5", blue="#3f8fe8",
    navy="#31508f", purple="#9a6fe0", pink="#ff8fb8", hotpink="#f2588f", brown="#a9683c", dkbrown="#75452b",
    tan="#e3b57c", sand="#f4d9a0", grey="#b9c0cc", dkgrey="#6d7585", black="#3a3f4d", concrete="#d8dbe0",
    glass="#a8e1fa", warm="#ffe9a0", brick="#d9694a", skin="#f6c39c", steel="#cfd6e0", water="#5cc6f0",
)


def lin(c):
    h = C.get(c, c).lstrip('#')
    out = []
    for i in (0, 2, 4):
        v = int(h[i:i + 2], 16) / 255
        out.append(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4)
    return (*out, 1.0)


def mat(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        rough = {'city': .85, 'glow': .35, 'water': .15}.get(name, .8)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = 0
        a = m.node_tree.nodes.new('ShaderNodeVertexColor')
        a.layer_name = 'Col'
        m.node_tree.links.new(a.outputs['Color'], b.inputs['Base Color'])
    return m


class Kit:
    def __init__(self):
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)
        for coll in (bpy.data.meshes, bpy.data.curves, bpy.data.materials):
            for d in list(coll):
                coll.remove(d)
        self.nodes = {}
        self.anchors = {}
        self.M = Matrix()
        self.material = 'city'
        self.cur = None
        self.node('main')

    # ---- nodes and transforms
    def node(self, name, origin=(0, 0, 0), parent=None):
        """Following primitives (still in model coordinates) go to this node, pivoting at origin."""
        if name not in self.nodes:
            self.nodes[name] = dict(bm=bmesh.new(), origin=Vector(origin), parent=parent, mats=[], uv=None)
            self.nodes[name]['bm'].loops.layers.float_color.new('Col')
        self.cur = self.nodes[name]

    @contextmanager
    def at(self, x=0, y=0, z=0, rz=0, rx=0, ry=0, s=1):
        old = self.M
        r = Euler((math.radians(rx), math.radians(ry), math.radians(rz))).to_matrix().to_4x4()
        self.M = old @ Matrix.Translation((x, y, z)) @ r @ Matrix.Scale(s, 4)
        yield
        self.M = old

    @contextmanager
    def using(self, material):
        old, self.material = self.material, material
        yield
        self.material = old

    def sides(self, w, d, which='frbl'):
        """Yield (key, width) with the frame placed on each wall, wall plane y=0 facing -Y."""
        t = dict(f=(0, -d / 2, 0, w), r=(w / 2, 0, 90, d), b=(0, d / 2, 180, w), l=(-w / 2, 0, -90, d))
        for k in which:
            x, y, r, ww = t[k]
            with self.at(x, y, 0, r):
                yield k, ww

    def anchor(self, name, x, y, z):
        p = self.M @ Vector((x, y, z))
        self.anchors[name] = [round(-p.x, 3) + 0., round(p.z, 3), round(-p.y, 3) + 0.]

    # ---- primitives
    def _add(self, bm, color, local=None, flat=False):
        if local is not None:
            bmesh.ops.transform(bm, matrix=local, verts=bm.verts)
        bmesh.ops.transform(bm, matrix=self.M, verts=bm.verts)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        layer = bm.loops.layers.float_color.new('Col')
        n = self.cur
        if self.material not in n['mats']:
            n['mats'].append(self.material)
        mi = n['mats'].index(self.material)
        fn = color if callable(color) else None
        c = None if fn else lin(color)
        for f in bm.faces:
            f.smooth = not flat
            f.material_index = mi
            for l in f.loops:
                l[layer] = fn(l.vert.co) if fn else c
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me)
        bm.free()
        n['bm'].from_mesh(me)
        bpy.data.meshes.remove(me)

    def grad(self, low, high, z0, z1):
        """Vertical color gradient between local heights z0 and z1."""
        a, b, inv = lin(low), lin(high), self.M.inverted()

        def f(co):
            t = min(1, max(0, ((inv @ co).z - z0) / (z1 - z0)))
            return tuple(p + (q - p) * t for p, q in zip(a, b))
        return f

    def slab(self, w, d, h, color, z=0, rad=.8, r=.08, n=6):
        """Box with rounded vertical corners (plan view)."""
        pts = []
        for cx, cy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            for i in range(n + 1):
                a = math.radians(a0 + 90 * i / n)
                pts.append((cx * (w / 2 - rad) + rad * math.cos(a), cy * (d / 2 - rad) + rad * math.sin(a)))
        bm = bmesh.new()
        lo, hi = [[bm.verts.new((x, y, zz)) for x, y in pts] for zz in (0, h)]
        caps = [bm.faces.new(lo), bm.faces.new(hi)]
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        self._bevel(bm, r, 2, list({e for f in caps for e in f.edges}))
        self._add(bm, color, Matrix.Translation((0, 0, z)))

    @staticmethod
    def _bevel(bm, r, seg, edges=None):
        if r > 0:
            bmesh.ops.bevel(bm, geom=edges or list(bm.edges), offset=r, segments=seg, profile=.5,
                            affect='EDGES', clamp_overlap=True)

    def box(self, w, d, h, color, x=0, y=0, z=0, r=.08, seg=2, rz=0, rx=0, ry=0, taper=1):
        """z is the bottom of the box."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            k = taper if v.co.z > 0 else 1
            v.co = Vector((v.co.x * w * k, v.co.y * d * k, (v.co.z + .5) * h))
        self._bevel(bm, min(r, w * .49, d * .49, h * .49), seg)
        R = Euler((math.radians(rx), math.radians(ry), math.radians(rz))).to_matrix().to_4x4()
        self._add(bm, color, Matrix.Translation((x, y, z)) @ R)

    def quad(self, w, h, color, x=0, y=0, z=0):
        """Flat pane facing -Y, z = bottom. 2 triangles."""
        bm = bmesh.new()
        vs = [bm.verts.new((x + a * w / 2, y, z + b * h)) for a, b in ((-1, 0), (1, 0), (1, 1), (-1, 1))]
        f = bm.faces.new(vs)
        want = self.M.to_3x3() @ Vector((0, -1, 0))
        self._add(bm, color)
        me = self.cur['bm']
        me.faces.ensure_lookup_table()
        f = me.faces[-1]
        f.normal_update()
        if f.normal.dot(want) < 0:
            f.normal_flip()

    def cyl(self, r, h, color, x=0, y=0, z=0, r2=None, n=16, bevel=0, axis='z', cap=True):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=cap, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
        if bevel:
            rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-5]
            self._bevel(bm, bevel, 2, rim)
        R = {'z': Matrix(), 'x': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'y': Matrix.Rotation(math.pi / 2, 4, 'X')}[axis]
        off = Vector((x, y, z + h / 2)) if axis == 'z' else Vector((x, y, z))
        self._add(bm, color, Matrix.Translation(off) @ R)

    def ball(self, rx, color, x=0, y=0, z=0, ry=None, rz=None, sub=2, squash=0):
        """squash: flatten below this fraction of the lower half (0 = full ellipsoid)."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
        for v in bm.verts:
            if squash and v.co.z < -squash:
                v.co.z = -squash
        S = Matrix.Diagonal((rx, ry or rx, rz or rx, 1))
        self._add(bm, color, Matrix.Translation((x, y, z)) @ S)

    def lathe(self, prof, color, x=0, y=0, z=0, n=16):
        """prof: [(radius, z)], bottom to top."""
        bm = bmesh.new()
        rings = []
        for r, h in prof:
            if r < 1e-4:
                rings.append([bm.verts.new((0, 0, h))])
            else:
                rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), h))
                              for i in range(n)])
        for a, b in zip(rings, rings[1:]):
            for i in range(n):
                j = (i + 1) % n
                vs = [a[0]] if len(a) == 1 else [a[i], a[j]]
                vs += [b[0]] if len(b) == 1 else [b[j], b[i]]
                if len(vs) > 2:
                    bm.faces.new(vs)
        for ring in (rings[0], rings[-1]):
            if len(ring) > 1:
                bm.faces.new(ring)
        self._add(bm, color, Matrix.Translation((x, y, z)))

    def torus(self, R, r, color, x=0, y=0, z=0, n=18, m=8, axis='z', arc=360):
        bm = bmesh.new()
        full = arc >= 360
        k = n if full else n + 1
        g = []
        for i in range(k):
            a = math.radians(arc) * i / n
            g.append([bm.verts.new(((R + r * math.cos(2 * math.pi * j / m)) * math.cos(a),
                                    (R + r * math.cos(2 * math.pi * j / m)) * math.sin(a),
                                    r * math.sin(2 * math.pi * j / m))) for j in range(m)])
        for i in range(n):
            for j in range(m):
                a, b = g[i], g[(i + 1) % k]
                bm.faces.new((a[j], b[j], b[(j + 1) % m], a[(j + 1) % m]))
        if not full:
            bm.faces.new(g[0])
            bm.faces.new(g[-1])
        R_ = {'z': Matrix(), 'x': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'y': Matrix.Rotation(math.pi / 2, 4, 'X')}[axis]
        self._add(bm, color, Matrix.Translation((x, y, z)) @ R_)

    def prism(self, pts, depth, color, x=0, y=0, z=0, r=0, axis='y', seg=1):
        """Extrude the polygon pts [(u, z)] along axis: 'y' -> u is x; 'x' -> u is y. Centered on depth."""
        bm = bmesh.new()
        f = lambda u, v, t: (u, t, v) if axis == 'y' else (t, u, v)
        a = [bm.verts.new(f(u, v, -depth / 2)) for u, v in pts]
        b = [bm.verts.new(f(u, v, depth / 2)) for u, v in pts]
        bm.faces.new(a)
        bm.faces.new(b)
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            bm.faces.new((a[i], a[j], b[j], b[i]))
        self._bevel(bm, r, seg)
        self._add(bm, color, Matrix.Translation((x, y, z)))

    def tube(self, pts, r, color, n=8):
        pts = [Vector(p) for p in pts]
        bm = bmesh.new()
        rings = []
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            q = d.to_track_quat('Z', 'Y')
            rings.append([bm.verts.new(p + q @ Vector((r * math.cos(2 * math.pi * j / n), r * math.sin(2 * math.pi * j / n), 0)))
                          for j in range(n)])
        # align rings to the nearest start vertex so tubes do not twist
        for i in range(1, len(rings)):
            best = min(range(n), key=lambda s: (rings[i][s].co - pts[i] - rings[i - 1][0].co + pts[i - 1]).length)
            rings[i] = rings[i][best:] + rings[i][:best]
        for a, b in zip(rings, rings[1:]):
            for j in range(n):
                bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
        self._add(bm, color)

    def text(self, s, size, color, x=0, y=0, z=0, depth=.08, lay=False, width=None):
        """Centered lettering facing -Y (or up if lay)."""
        cu = bpy.data.curves.new('t', 'FONT')
        cu.body = s
        cu.size = size
        cu.extrude = depth / 2
        cu.offset = size * .018
        cu.resolution_u = 2
        cu.align_x = cu.align_y = 'CENTER'
        o = bpy.data.objects.new('t', cu)
        bpy.context.collection.objects.link(o)
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bm = bmesh.new()
        bm.from_mesh(me)
        if width:
            w = max(v.co.x for v in bm.verts) - min(v.co.x for v in bm.verts)
            if w > width:
                bmesh.ops.scale(bm, vec=(width / w, width / w, 1), verts=bm.verts)
        bpy.data.objects.remove(o)
        bpy.data.curves.remove(cu)
        bpy.data.meshes.remove(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        R = Matrix() if lay else Matrix.Rotation(math.pi / 2, 4, 'X')
        for l in list(bm.loops.layers.uv):
            bm.loops.layers.uv.remove(l)
        self._add(bm, color, Matrix.Translation((x, y, z)) @ R, flat=True)

    # ---- output
    def finish(self):
        objs = {}
        tris = 0
        lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
        for name, n in self.nodes.items():
            bm = n['bm']
            if not bm.verts:
                continue
            for v in bm.verts:
                lo = Vector(map(min, lo, v.co))
                hi = Vector(map(max, hi, v.co))
            bmesh.ops.translate(bm, vec=-n['origin'], verts=bm.verts)
            me = bpy.data.meshes.new(name)
            bm.to_mesh(me)
            bm.free()
            me.color_attributes.active_color = me.color_attributes['Col']
            me.color_attributes.render_color_index = me.color_attributes.active_color_index
            for m in n['mats']:
                me.materials.append(mat(m))
            smooth = [p.use_smooth for p in me.polygons]
            me.set_sharp_from_angle(angle=math.radians(38))
            me.polygons.foreach_set('use_smooth', smooth)
            if n['uv']:
                n['uv'](me)
            o = bpy.data.objects.new(name, me)
            bpy.context.collection.objects.link(o)
            w = o.modifiers.new('wn', 'WEIGHTED_NORMAL')
            w.keep_sharp = True
            o.location = n['origin']
            objs[name] = o
            me.calc_loop_triangles()
            tris += len(me.loop_triangles)
        for name, o in objs.items():
            p = self.nodes[name]['parent']
            if p:
                o.parent = objs[p]
                o.location = self.nodes[name]['origin'] - self.nodes[p]['origin']
        size = [round(hi.x - lo.x, 2), round(hi.z, 2), round(hi.y - lo.y, 2)]
        return dict(size=size, anchors=self.anchors), tris, (lo, hi)


def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True,
                              export_cameras=False, export_lights=False, export_texcoords=True,
                              export_normals=True, export_animations=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False)
