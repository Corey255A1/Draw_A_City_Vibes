import math
from mathutils import Matrix
from lib import ball, box, circle, cyl, eye, lathe, loft, rrect, smooth_sections, wheel, wing

TITLE = 'Airplane'
LAYOUT = ('v', ('h', 'left', 'right'), ('h', 'top', ('v', 'front', 'back')))
COLORS = {'body': '#ff6b5e', 'belly': '#fff3dc', 'wing': '#ffd04a', 'wing tip': '#38b6ff', 'tail': '#ffd04a',
          'fin': '#38b6ff', 'window': '#a6e8ff', 'cockpit': '#a6e8ff', 'nose': '#ffd04a', 'light': '#fffbe6',
          'mouth': '#7a2740', 'wheel': '#f4f6fb', 'spinner': '#ff6b5e', 'gear': '#d5dbe6'}
SIDES = ('left', 'right')


def build():
    keys = [(-2.75, 1.35, 0.50, 0.50, 2.2), (-2.35, 1.38, 0.72, 0.72, 2.3), (-1.4, 1.45, 0.86, 0.86, 2.4),
            (-0.2, 1.48, 0.88, 0.88, 2.4), (1.0, 1.55, 0.70, 0.72, 2.3), (2.1, 1.72, 0.42, 0.48, 2.1),
            (2.95, 1.88, 0.16, 0.24, 2.0), (3.05, 1.9, 0.0, 0.0, 2.0)]
    b = loft(smooth_sections(keys, 5), 'body', n=40, grid=0.2)
    b.cut(SIDES, rrect(0, 1.0, 8, 0.62, 0.02), 'belly')
    for y in (-0.55, 0.1, 0.75):
        b.cut(SIDES, circle(y, 1.72, 0.22, n=20), 'window')
    # bubble canopy
    ball((0, -1.15, 2.12), (0.56, 0.72, 0.5), 'cockpit', n=36, grid=0.2)
    lathe([(0, 0.0), (0.52, 0.0), (0.52, 0.12), (0.44, 0.24), (0, 0.26)], 'nose', axis='Y', loc=(0, -2.70, 1.35), n=36).cut(
        'front', circle(0, 1.18, 0.37, 0.25, a0=180, a1=360, n=14), 'mouth')

    def slab(outline, z, t, region, **kw):
        return wing(outline + [(-x, y) for x, y in reversed(outline)], z, t, region, **kw)
    w = slab([(0.2, -1.05), (2.3, -0.92), (2.75, -0.78), (2.95, -0.5), (2.95, -0.1), (2.75, 0.18), (2.3, 0.3), (0.2, 0.55)],
             1.12, 0.24, 'wing', grid=0.2)
    w.deform(lambda p: (p.x, p.y, p.z + 0.09 * abs(p.x)))
    w.slice(0, -2.27, 2.27).paint('wing tip', lambda c, n: abs(c.x) > 2.27)
    slab([(0.05, 2.0), (1.0, 2.2), (1.2, 2.36), (1.2, 2.68), (1.02, 2.84), (0.05, 2.9)], 1.95, 0.16, 'tail', grid=0.2)
    f = wing([(1.75, 1.8), (2.3, 2.65), (2.55, 2.86), (2.9, 2.86), (3.02, 2.65), (2.95, 1.85)], 0, 0.18, 'fin', grid=0.2)
    f.deform(lambda p: (p.z, p.x, p.y))
    for sx in (1, -1):
        eye(0.39 * sx, -2.3, 2.23, 0.33, look=-0.03 * sx)
        box((0.14, 0.3, 0.6), (0.72 * sx, 0.3, 0.68), 0.06, 'gear')
        wheel('wheel_%s' % ('l' if sx > 0 else 'r'), 0.86 * sx, 0.3, 0.34, 0.26)
    box((0.12, 0.26, 0.6), (0, -1.9, 0.62), 0.05, 'gear')
    wheel('wheel_n', 0.001, -1.9, 0.3, 0.24)
    # propeller
    c = (0, -3.02, 1.35)
    lathe([(0, 0.24), (0.09, 0.2), (0.15, 0.08), (0.165, -0.06), (0, -0.06)], 'spinner', axis='Y', loc=c, n=28,
          node='prop', pivot=c, group='prop')
    for i in range(3):
        p = wing([(-0.07, 0.1), (-0.15, 0.6), (-0.13, 0.92), (0, 1.0), (0.13, 0.92), (0.15, 0.6), (0.07, 0.1)], 0, 0.07,
                 '!blade', node='prop', pivot=c, hide=('front', 'back'), group='prop')
        p.xform(Matrix.Translation(c) @ Matrix.Rotation(math.radians(120 * i), 4, 'Y')
                @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Rotation(math.radians(18), 4, 'Y'))

