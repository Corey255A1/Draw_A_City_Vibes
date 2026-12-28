from lib import ball, box, circle, cyl, eye, rrect, wheel

TITLE = 'Car'
LAYOUT = ('v', ('h', 'left', 'right'), ('h', 'top', 'front', 'back'))
COLORS = {'body': '#ff5a4f', 'hood': '#ff7d5c', 'trunk': '#ff7d5c', 'door': '#ffb03b', 'roof': '#ffd95a',
          'window': '#8fdcff', 'bumper': '#d5dbe6', 'light': '#fffbe6', 'taillight': '#e0304a', 'mouth': '#7a2740',
          'wheel': '#f4f6fb', 'fender': '#d93f4c', 'handle': '#ffffff'}
SIDES = ('left', 'right')


def build():
    b = box((1.7, 3.05, 0.74), (0, 0, 0.74), 0.24, 'body', seg=5, grid=0.16)
    b.deform(lambda c: (c.x * (1 - 0.05 * max(0, abs(c.y) - 0.7)), c.y, c.z + (0.06 if c.z > 0.8 else 0) * (1 - (c.y / 1.6) ** 2)))
    b.cut('top', rrect(0, -1.08, 1.2, 0.66, 0.14), 'hood')
    b.cut('top', rrect(0, 1.26, 1.2, 0.34, 0.12), 'trunk')
    b.cut(SIDES, rrect(0.05, 0.79, 0.98, 0.52, 0.1), 'door')
    b.cut(SIDES, rrect(0.36, 0.93, 0.22, 0.09, 0.04), 'handle')
    b.cut('front', circle(0, 0.80, 0.34, 0.24, a0=180, a1=360, n=14), 'mouth')

    c = box((1.46, 1.8, 0.86), (0, 0.22, 1.32), 0.2, 'body', seg=4, grid=0.2)
    c.deform(lambda p: (p.x * (1 - 0.2 * max(0, p.z - 1.05)), 0.22 + (p.y - 0.22) * (1 - 0.42 * max(0, p.z - 1.05)), p.z))
    c.cut('top', rrect(0, 0.22, 1.0, 1.0, 0.16), 'roof')
    c.cut(SIDES, rrect(-0.13, 1.37, 0.52, 0.38, 0.1), 'window')
    c.cut(SIDES, rrect(0.51, 1.37, 0.52, 0.38, 0.1), 'window')
    c.cut('front', rrect(0, 1.38, 1.0, 0.38, 0.1), 'window')
    c.cut('back', rrect(0, 1.38, 1.0, 0.38, 0.1), 'window')

    box((1.62, 0.26, 0.24), (0, -1.5, 0.45), 0.1, 'bumper', seg=4)
    box((1.62, 0.26, 0.24), (0, 1.5, 0.45), 0.1, 'bumper', seg=4)
    for sx in (1, -1):
        eye(0.52 * sx, -1.42, 0.98, 0.27, look=-0.03 * sx)
        ball((0.6 * sx, 1.45, 0.86), (0.17, 0.12, 0.17), 'taillight')
        box((0.14, 0.13, 0.17), (0.82 * sx, -0.52, 1.2), 0.05, 'fender')
        for y in (-0.95, 0.95):
            f = cyl(0.55, 0.2, (0.8 * sx, y, 0.46), 0.07, 'fender', n=36, grid=0.12)
            f.deform(lambda p: (p.x, p.y, max(p.z, 0.4)))
            wheel('wheel_%s%s' % ('f' if y < 0 else 'b', 'l' if sx > 0 else 'r'), 0.92 * sx, y, 0.42, 0.34)
