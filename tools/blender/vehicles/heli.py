import math
from mathutils import Matrix
from lib import ball, box, circle, cyl, eye, lathe, loft, rrect, smooth_sections, wing

TITLE = 'Helicopter'
LAYOUT = ('v', ('h', 'left', 'right'), ('h', 'top', 'front', 'back'))
COLORS = {'body': '#36c28f', 'window': '#b4ecff', 'door': '#ffe066', 'stripe': '#ff7f50', 'boom': '#2a9d78',
          'fin': '#ff7f50', 'light': '#fffbe6', 'skid': '#d5dbe6', 'mast': '#ff7f50', 'mouth': '#7a2740', 'hub': '#ffe066'}
SIDES = ('left', 'right')


def build():
    keys = [(-1.95, 1.2, 0.0, 0.0, 2.1), (-1.88, 1.2, 0.42, 0.40, 2.1), (-1.55, 1.25, 0.80, 0.76, 2.2),
            (-0.9, 1.32, 0.99, 0.96, 2.4), (-0.1, 1.38, 0.98, 0.94, 2.4), (0.55, 1.5, 0.74, 0.72, 2.2),
            (1.05, 1.62, 0.36, 0.40, 2.0), (1.2, 1.65, 0.0, 0.0, 2.0)]
    b = loft(smooth_sections(keys, 5), 'body', n=40, grid=0.18)
    b.cut(('left', 'right', 'front', 'back'), rrect(0, 0.86, 8, 0.24, 0.02), 'stripe', facing=0.05)
    b.cut(SIDES, rrect(-0.28, 1.42, 0.84, 0.92, 0.16), 'door')
    b.cut(SIDES, rrect(-0.28, 1.62, 0.6, 0.38, 0.12), 'window')
    b.cut(SIDES, rrect(-1.12, 1.62, 0.52, 0.44, 0.14), 'window')
    b.cut('front', rrect(0, 1.93, 1.1, 0.42, 0.14), 'window', facing=0.05, home='front')
    b.cut('front', circle(0, 1.2, 0.27, 0.18, a0=180, a1=360, n=12), 'mouth', facing=0.05)
    b.cut('top', circle(0, -0.25, 0.55, 0.72, n=28), 'stripe')
    # tail
    loft(smooth_sections([(0.7, 1.58, 0.32, 0.34, 2), (2.0, 1.72, 0.2, 0.22, 2), (3.0, 1.84, 0.15, 0.17, 2),
                          (3.15, 1.86, 0.0, 0.0, 2)], 4), 'boom', n=24, grid=0.2)
    box((0.16, 0.62, 1.0), (0, 2.95, 2.1), 0.07, 'fin', grid=0.2).deform(lambda p: (p.x, p.y + 0.32 * (p.z - 1.8), p.z))
    box((1.3, 0.4, 0.13), (0, 2.45, 1.78), 0.055, 'fin', grid=0.2)
    box((0.7, 1.0, 0.34), (0, -0.15, 2.36), 0.13, 'mast')
    cyl(0.11, 0.5, (0, -0.15, 2.62), 0.03, '!metal', axis='Z', n=20)
    for sx in (1, -1):
        eye(0.46 * sx, -1.80, 1.5, 0.29, look=0)
        cyl(0.085, 2.3, (0.82 * sx, -0.35, 0.1), 0.05, 'skid', axis='Y', n=18, group='skid')
        ball((0.82 * sx, -1.52, 0.15), (0.1, 0.13, 0.12), 'skid', n=16, group='skid')
        for y in (-0.95, 0.25):
            s = cyl(0.06, 0.62, (0, 0, 0), 0.02, 'skid', axis='Z', n=14, group='skid')
            s.xform(Matrix.Translation((0.68 * sx, y, 0.36)) @ Matrix.Rotation(math.radians(-28 * sx), 4, 'Y'))
    # main rotor
    c = (0, -0.15, 2.86)
    lathe([(0, -0.09), (0.24, -0.09), (0.27, 0.0), (0.2, 0.12), (0, 0.16)], 'hub', loc=c, n=28, node='rotor', pivot=c,
          group='rotor')
    for i in range(4):
        w = wing([(0.12, -0.1), (0.5, -0.15), (1.9, -0.17), (2.05, -0.08), (2.05, 0.08), (1.9, 0.17), (0.5, 0.15), (0.12, 0.1)],
                 0, 0.07, '!blade', node='rotor', pivot=c, hide=('top',), group='rotor')
        w.xform(Matrix.Translation(c) @ Matrix.Rotation(math.radians(90 * i + 45), 4, 'Z'))
    t = (0.17, 3.12, 2.02)
    cyl(0.09, 0.14, t, 0.03, 'hub', axis='X', n=18, node='tailrotor', pivot=t, group='tr')
    for i in range(3):
        w = wing([(0.05, -0.05), (0.42, -0.08), (0.48, 0), (0.42, 0.08), (0.05, 0.05)], 0, 0.04, '!blade',
                 node='tailrotor', pivot=t, hide=('left', 'right'), group='tr')
        w.xform(Matrix.Translation((t[0] + 0.03, t[1], t[2])) @ Matrix.Rotation(math.radians(120 * i + 90), 4, 'X')
                @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
