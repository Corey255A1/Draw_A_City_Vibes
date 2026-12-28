import math
from mathutils import Matrix, Vector
from lib import box, circle, cyl, lathe, rrect

TITLE = 'Hot Air Balloon'
LAYOUT = ('v', ('h', 'left', 'right', 'front', 'back'), 'top')
COLORS = {'red stripe': '#ff5d5d', 'yellow stripe': '#ffd447', 'band': '#fff6df', 'crown': '#4aa8ff', 'skirt': '#4aa8ff',
          'spot': '#ff5d8f', 'basket': '#c98a4b', 'rim': '#8f5a2d', 'flower': '#ffffff'}
SIDES = ('left', 'right', 'front', 'back')
R, ZC = 1.9, 3.3                                 # envelope radius and widest height
MOUTH, SKIRT, BAND = 1.55, 1.9, (2.85, 3.85)


def build():
    prof = [(0, MOUTH)]
    for i in range(41):
        t = math.pi * i / 40
        low = t < math.pi / 2                    # slightly teardrop toward the mouth
        z = ZC - R * math.cos(t) * (1.1 if low else 1)
        r = R * max(math.sin(t), 0) ** (0.86 if low else 1)
        if z > MOUTH + 0.02:
            prof.append((r if i < 40 else 0, z))
    prof.insert(1, (prof[1][0] * 0.9, MOUTH))
    e = lathe(prof, 'red stripe', n=64, grid=0.35)
    # gores meet at 0, 45, 90 degrees: no slivers at the drawing's edges, and panel seams fall on a gore line
    e.paint('yellow stripe', lambda c, n: int((math.atan2(c.y, c.x) % (2 * math.pi)) / (math.pi / 4)) % 2 == 1)
    e.slice(2, SKIRT, *BAND)
    e.paint('band', lambda c, n: BAND[0] < c.z < BAND[1])
    e.paint('skirt', lambda c, n: c.z < SKIRT)
    for v in SIDES:
        e.cut(v, circle(0, sum(BAND) / 2, 0.4, n=28), 'spot', facing=0.5)
    e.cut('top', circle(0, 0, 0.8, n=36), 'crown')

    b = box((1.6, 1.6, 1.0), (0, 0, 0.5), 0.22, 'basket', grid=0.18)
    b.deform(lambda p: (p.x * (0.88 + 0.12 * p.z), p.y * (0.88 + 0.12 * p.z), p.z))
    for v in SIDES:
        b.cut(v, circle(0, 0.47, 0.27, n=24), 'flower')
    box((1.78, 1.78, 0.24), (0, 0, 1.0), 0.11, 'rim', grid=0.2).cut('top', rrect(0, 0, 1.36, 1.36, 0.14), '!dark')
    cyl(0.17, 0.2, (0, 0, 1.24), 0.05, '!metal', axis='Z', n=20)
    for sx in (1, -1):
        for sy in (1, -1):
            a, c = Vector((0.72 * sx, 0.72 * sy, 1.02)), Vector((0.66 * sx, 0.66 * sy, 1.74))
            d = c - a
            p = cyl(0.05, d.length, (0, 0, 0), 0.015, '!rope', axis='Z', n=10, group='rope')
            p.xform(Matrix.Translation((a + c) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    c = (0, 0, 1.32)
    lathe([(0, 0), (0.1, 0.05), (0.14, 0.14), (0.08, 0.32), (0, 0.46)], '!flame', loc=c, n=20, node='flame', pivot=c,
          hide=SIDES + ('top',))
