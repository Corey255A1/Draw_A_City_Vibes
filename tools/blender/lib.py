"""Modelling helpers. Forward -Y, up +Z, vehicle left +X. Everything is built in world coordinates.

A Part is a bmesh whose faces carry a region index. Region names starting with '!' are fixed
(never colored by the child).
"""
import math
import bmesh
import bpy
from mathutils import Matrix, Vector

VIEWS = {  # name: (direction toward the viewer, image right, image up)
    'left': (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))),
    'right': (Vector((-1, 0, 0)), Vector((0, -1, 0)), Vector((0, 0, 1))),
    'front': (Vector((0, -1, 0)), Vector((1, 0, 0)), Vector((0, 0, 1))),
    'back': (Vector((0, 1, 0)), Vector((-1, 0, 0)), Vector((0, 0, 1))),
    'top': (Vector((0, 0, 1)), Vector((0, 1, 0)), Vector((-1, 0, 0))),
}

REGIONS = []
PARTS = []
CUTS = 0


def reset():
    REGIONS.clear()
    PARTS.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)


def reg(name):
    if name not in REGIONS:
        REGIONS.append(name)
    return REGIONS.index(name)


class Part:
    def __init__(self, bm, region, node='body', pivot=(0, 0, 0), hide=(), group=None, grid=0.0):
        self.bm = bm
        self.layer = bm.faces.layers.int.new('reg')
        self.node = node
        self.pivot = Vector(pivot)
        self.hide = set(hide)            # views whose drawing leaves this part out
        self.group = group if group is not None else 'g%d' % len(PARTS)
        self.nrm = None
        self.grid = grid
        self.cut_layer = bm.faces.layers.int.new('cut')   # which cut() painted the face (0 = none)
        self.home = bm.faces.layers.int.new('home')
        self.under = bm.faces.layers.int.new('under')     # region a cut replaced
        r = self.base = reg(region)
        for f in bm.faces:
            f[self.layer] = r
        PARTS.append(self)

    def bake_normals(self):
        """Smooth area-weighted normals, taken before cutting so cuts do not disturb the shading."""
        if self.nrm is None:
            self.nrm = self.bm.verts.layers.float_vector.new('nrm')
            self.bm.normal_update()
            for v in self.bm.verts:
                n = Vector((0, 0, 0))
                for f in v.link_faces:
                    n += f.normal * f.calc_area()
                v[self.nrm] = n.normalized()

    def deform(self, fn):
        for v in self.bm.verts:
            v.co = Vector(fn(v.co.copy()))
        return self

    def xform(self, m):
        self.bm.transform(m)
        return self

    def slice(self, axis, *values):
        """Add clean edges all the way round at the given coordinates (then use paint())."""
        self.bake_normals()
        for value in values:
            co, no = Vector((0, 0, 0)), Vector((0, 0, 0))
            co[axis], no[axis] = value, 1
            bmesh.ops.bisect_plane(self.bm, geom=list(self.bm.verts) + list(self.bm.edges) + list(self.bm.faces),
                                   dist=1e-5, plane_co=co, plane_no=no)
        return self

    def paint(self, region, test):
        r = reg(region)
        self.bm.normal_update()
        for f in self.bm.faces:
            if test(f.calc_center_median(), f.normal):
                f[self.layer] = r
        return self

    def cut(self, views, poly, region, only=None, facing=0.15, home=None):
        """Cut a convex polygon, projected along each view, into the surface and paint it.

        poly is in world axes: (y,z) for left/right, (x,z) for front/back, (x,y) for top.
        home: panel this area is always drawn on and textured from, even if it leans toward another."""
        self.bake_normals()
        bm = self.bm
        r = reg(region)
        only = None if only is None else {reg(o) for o in only}
        for view in ([views] if isinstance(views, str) else views):
            d = VIEWS[view][0]
            a, b = {'left': (1, 2), 'right': (1, 2), 'front': (0, 2), 'back': (0, 2), 'top': (0, 1)}[view]
            cx = sum(p[0] for p in poly) / len(poly)
            cy = sum(p[1] for p in poly) / len(poly)
            bm.normal_update()
            cand = [f for f in bm.faces if f.normal.dot(d) > facing and (only is None or f[self.layer] in only)]
            for i, p in enumerate(poly):
                q = poly[(i + 1) % len(poly)]
                nx, ny = q[1] - p[1], p[0] - q[0]
                if abs(nx) + abs(ny) < 1e-9:
                    continue
                if (cx - p[0]) * nx + (cy - p[1]) * ny > 0:
                    nx, ny = -nx, -ny           # outward
                co, no = Vector((0, 0, 0)), Vector((0, 0, 0))
                co[a], co[b], no[a], no[b] = p[0], p[1], nx, ny
                no.normalize()
                geom = list(cand) + list({e for f in cand for e in f.edges}) + list({v for f in cand for v in f.verts})
                res = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no)
                faces = {f for f in res['geom'] if isinstance(f, bmesh.types.BMFace)} | {f for f in cand if f.is_valid}
                cand = [f for f in faces if (f.calc_center_median() - co).dot(no) < 0]
            global CUTS
            CUTS += 1
            for f in cand:
                if not f[self.cut_layer]:         # nested cuts fall back to the uncut surface
                    f[self.under] = f[self.layer]
                f[self.layer] = r
                f[self.cut_layer] = CUTS
                f[self.home] = 1 + list(VIEWS).index(home) if home else 0
        return self


# ---------- 2D shapes ----------
def rrect(cx, cy, w, h, r=0.08, n=6):
    pts = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + sx * (w / 2 - r) + r * math.cos(a), cy + sy * (h / 2 - r) + r * math.sin(a)))
    return pts


def circle(cx, cy, r, ry=None, n=20, a0=0, a1=360):
    ry = r if ry is None else ry
    k = n if a1 - a0 >= 360 else n + 1
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(k)]


def chaikin(pts, rounds=2):
    """Round the corners of a closed polygon."""
    for _ in range(rounds):
        out = []
        for i, a in enumerate(pts):
            b = pts[(i + 1) % len(pts)]
            out += [(a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25), (a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75)]
        pts = out
    return pts


# ---------- solids ----------
def box(size, loc, bevel, region, seg=4, **kw):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, profile=0.5,
                        affect='EDGES', clamp_overlap=True)
    bmesh.ops.translate(bm, vec=loc, verts=bm.verts)
    return Part(bm, region, **kw)


def extrude(profile, width, bevel, region, seg=3, x=0, **kw):
    """Side profile [(y,z)] extruded across X, all edges rounded."""
    bm = bmesh.new()
    a = [bm.verts.new((x - width / 2, y, z)) for y, z in profile]
    f = bm.faces.new(a)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(width, 0, 0), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, profile=0.5,
                        affect='EDGES', clamp_overlap=True)
    return Part(bm, region, **kw)


def lathe(profile, region, axis='Z', loc=(0, 0, 0), n=40, **kw):
    """profile [(radius, h)] revolved about an axis; r=0 ends close the shape."""
    bm = bmesh.new()
    rings = []
    for r, h in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, h))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), h))
                          for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            vs = []
            for v in (a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]):
                if v not in vs:
                    vs.append(v)
            if len(vs) > 2:
                bm.faces.new(vs)
    for ring in (rings[0], rings[-1]):
        if len(ring) > 1:
            bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == 'X':
        bm.transform(Matrix.Rotation(math.pi / 2, 4, 'Y'))
    elif axis == 'Y':
        bm.transform(Matrix.Rotation(math.pi / 2, 4, 'X'))
    bmesh.ops.translate(bm, vec=loc, verts=bm.verts)
    return Part(bm, region, **kw)


def cyl(r, length, loc, bevel, region, axis='X', n=40, **kw):
    h = length / 2
    prof = [(0, -h)]
    for i in range(4):
        a = math.pi / 2 * i / 3
        prof.append((r - bevel + bevel * math.sin(a), -h + bevel - bevel * math.cos(a)))
    prof += [(p[0], -p[1]) for p in reversed(prof[1:])] + [(0, h)]
    return lathe(prof, region, axis, loc, n, **kw)


def ball(c, radii, region, n=32, **kw):
    if not hasattr(radii, '__len__'):
        radii = (radii,) * 3
    m = n // 2
    prof = [(math.sin(math.pi * i / m) if 0 < i < m else 0, -math.cos(math.pi * i / m)) for i in range(m + 1)]
    p = lathe(prof, region, n=n, **kw)
    p.xform(Matrix.Translation(c) @ Matrix.Diagonal((*radii, 1)))
    return p


def loft(sections, region, n=36, **kw):
    """Fuselage along Y. sections: (y, zc, rx, rz, exponent); exponent 2 = ellipse, more = boxier."""
    bm = bmesh.new()
    rings = []
    for y, zc, rx, rz, e in sections:
        if rx < 1e-6:
            rings.append([bm.verts.new((0, y, zc))])
            continue
        ring = []
        for i in range(n):
            t = 2 * math.pi * (i + 0.5) / n
            c, s = math.cos(t), math.sin(t)
            ring.append(bm.verts.new((rx * math.copysign(abs(c) ** (2 / e), c), y,
                                      zc + rz * math.copysign(abs(s) ** (2 / e), s))))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            vs = []
            for v in (a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]):
                if v not in vs:
                    vs.append(v)
            bm.faces.new(vs)
    for ring in (rings[0], rings[-1]):
        if len(ring) > 1:
            bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return Part(bm, region, **kw)


def smooth_sections(keys, steps=6):
    """Catmull-Rom interpolation of loft sections."""
    out = []
    k = [keys[0]] + list(keys) + [keys[-1]]
    for i in range(1, len(k) - 2):
        for s in range(steps):
            t = s / steps
            out.append(tuple(0.5 * (2 * k[i][c] + (k[i + 1][c] - k[i - 1][c]) * t
                                    + (2 * k[i - 1][c] - 5 * k[i][c] + 4 * k[i + 1][c] - k[i + 2][c]) * t * t
                                    + (3 * k[i][c] - k[i - 1][c] - 3 * k[i + 1][c] + k[i + 2][c]) * t ** 3)
                             for c in range(5)))
    out.append(tuple(keys[-1]))
    return [(y, z, max(a, 0), max(b, 0), e) for y, z, a, b, e in out]


def wing(outline, z, thick, region, bevel=None, **kw):
    """Flat rounded slab; outline [(x,y)] seen from the top."""
    bm = bmesh.new()
    outline = chaikin(outline)
    f = bm.faces.new([bm.verts.new((x, y, z - thick / 2)) for x, y in outline])
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    top = [v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=(0, 0, thick), verts=top)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    b = thick * 0.42 if bevel is None else bevel
    edges = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
    bmesh.ops.bevel(bm, geom=edges, offset=b, segments=3, profile=0.5, affect='EDGES', clamp_overlap=True)
    return Part(bm, region, **kw)


# ---------- shared vehicle bits ----------
def wheel(name, x, y, r=0.42, w=0.36, region='wheel'):
    side = ('left', 'right') if abs(x) < 0.01 else 'left' if x > 0 else 'right'
    p = cyl(r, w, (x, y, r), 0.09, '!tire', node=name, pivot=(x, y, r), n=36)
    p.cut(side, circle(y, r, r * 0.66, n=24), region)
    for i in range(5):
        a = math.radians(90 + 72 * i)
        p.cut(side, circle(y + r * 0.40 * math.cos(a), r + r * 0.40 * math.sin(a), r * 0.13, n=10), '!slot')
    return p


def eye(x, y, z, r, look=0.0, region='light'):
    """Big headlight eye facing forward."""
    e = ball((x, y, z), (r, r * 0.62, r), region)
    e.cut('front', circle(x + look, z + r * 0.05, r * 0.46, n=20), '!pupil')
    e.cut('front', circle(x + look + r * 0.16, z + r * 0.24, r * 0.15, n=10), '!glint', only=['!pupil'])
    return e
