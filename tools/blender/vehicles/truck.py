from lib import ball, box, circle, cyl, eye, rrect, wheel

TITLE = 'Truck'
LAYOUT = ('v', ('h', 'left', 'right'), ('h', 'top', 'front', 'back'))
COLORS = {'cab': '#2f9bff', 'cargo': '#fff1cf', 'stripe': '#ff8a3c', 'spot': '#ffd23f', 'door': '#64b8ff',
          'cargo door': '#ffe08a', 'roof': '#ff8a3c', 'window': '#a9e6ff', 'bumper': '#d5dbe6', 'light': '#fffbe6',
          'taillight': '#e0304a', 'grille': '#1f5fb0', 'wheel': '#ffd23f', 'fender': '#2373cc', 'frame': '#5d6675',
          'handle': '#ffffff', 'beacon': '#ffb020'}
SIDES = ('left', 'right')


def build():
    box((1.3, 4.5, 0.3), (0, 0.1, 0.6), 0.08, 'frame', grid=0.2)
    # cab
    c = box((1.9, 1.6, 1.65), (0, -1.62, 1.33), 0.26, 'cab', seg=5, grid=0.18)
    c.deform(lambda p: (p.x * (1 - 0.10 * max(0, p.z - 1.3)), p.y + (0.24 * max(0, p.z - 1.35) if p.y < -1.7 else 0), p.z))
    c.cut(SIDES, rrect(-1.56, 1.14, 0.84, 0.84, 0.12), 'door')
    c.cut(SIDES, rrect(-1.50, 1.72, 0.76, 0.44, 0.1), 'window')
    c.cut(SIDES, rrect(-1.3, 1.36, 0.2, 0.09, 0.04), 'handle')
    c.cut('front', rrect(0, 1.75, 1.42, 0.5, 0.12), 'window')
    c.cut('front', rrect(0, 0.88, 0.62, 0.42, 0.12), 'grille')
    c.cut('top', rrect(0, -1.45, 1.1, 0.8, 0.14), 'roof')
    cyl(0.17, 0.34, (0, -1.4, 2.2), 0.08, 'beacon', axis='Z', n=24)
    # cargo box
    b = box((2.04, 3.0, 1.9), (0, 0.82, 1.68), 0.16, 'cargo', seg=4, grid=0.22)
    b.cut(SIDES, rrect(0.82, 1.08, 3.4, 0.42, 0.02), 'stripe')
    b.cut(('front', 'back'), rrect(0, 1.08, 3, 0.42, 0.02), 'stripe')
    b.cut(SIDES, circle(0.82, 1.92, 0.47, n=32), 'spot')
    b.cut('top', rrect(0, 0.82, 1.4, 2.3, 0.2), 'stripe')
    b.cut('back', rrect(-0.44, 1.72, 0.78, 1.4, 0.08), 'cargo door')
    b.cut('back', rrect(0.44, 1.72, 0.78, 1.4, 0.08), 'cargo door')
    box((1.86, 0.26, 0.26), (0, -2.42, 0.56), 0.1, 'bumper')
    box((1.86, 0.2, 0.24), (0, 2.34, 0.6), 0.08, 'bumper')
    for sx in (1, -1):
        eye(0.58 * sx, -2.36, 1.14, 0.29, look=-0.03 * sx)
        ball((0.82 * sx, 2.33, 0.86), (0.13, 0.1, 0.13), 'taillight')
        box((0.16, 0.12, 0.34), (1.03 * sx, -2.12, 1.62), 0.055, 'fender')
        for i, y in enumerate((-1.62, 0.55, 1.6)):
            if i == 0:
                f = cyl(0.6, 0.22, (0.88 * sx, y, 0.5), 0.07, 'fender', n=36, grid=0.12)
                f.deform(lambda p: (p.x, p.y, max(p.z, 0.44)))
            wheel('wheel_%d%s' % (i, 'l' if sx > 0 else 'r'), 0.98 * sx if i == 0 else 0.9 * sx, y, 0.47, 0.36)
