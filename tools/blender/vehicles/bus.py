from lib import ball, box, circle, cyl, eye, rrect, wheel

TITLE = 'Bus'
LAYOUT = ('v', ('h', 'left', 'right'), ('h', 'top', 'front', 'back'))
COLORS = {'body': '#ffc62e', 'stripe': '#ff7043', 'roof': '#fff3c9', 'window': '#9fe3ff', 'door': '#4fc3a1',
          'bumper': '#d5dbe6', 'light': '#fffbe6', 'taillight': '#e0304a', 'mouth': '#8a3b2e', 'wheel': '#ff7043',
          'sign': '#ffffff', 'fender': '#e0a010'}
SIDES = ('left', 'right')


def build():
    b = box((2.06, 5.8, 2.1), (0, 0, 1.42), 0.32, 'body', seg=6, grid=0.2)
    b.deform(lambda p: (p.x * (1 - 0.05 * max(0, p.z - 1.5)), p.y, p.z))
    b.cut(SIDES, rrect(0, 1.04, 7, 0.24, 0.02), 'stripe')
    b.cut(('front', 'back'), rrect(0, 1.04, 3, 0.24, 0.02), 'stripe')
    for y in (-0.95, 0.0, 0.95, 1.9):
        b.cut(SIDES, rrect(y, 1.72, 0.78, 0.62, 0.12), 'window')
    b.cut('left', rrect(-1.9, 1.72, 0.78, 0.62, 0.12), 'window')
    b.cut('right', rrect(-2.12, 1.34, 0.36, 1.42, 0.08), 'door')      # curb side
    b.cut('right', rrect(-1.72, 1.34, 0.36, 1.42, 0.08), 'door')
    b.cut('front', rrect(0, 1.68, 1.62, 0.66, 0.16), 'window')
    b.cut('back', rrect(0, 1.72, 1.4, 0.56, 0.14), 'window')
    b.cut('front', circle(0, 0.90, 0.36, 0.24, a0=180, a1=360, n=16), 'mouth')
    b.cut('top', rrect(0, -1.35, 1.3, 1.9, 0.2), 'roof')
    b.cut('top', rrect(0, 1.0, 1.3, 2.3, 0.2), 'roof')
    box((1.3, 0.3, 0.32), (0, -2.72, 2.42), 0.09, 'sign')
    box((1.96, 0.28, 0.26), (0, -2.88, 0.52), 0.11, 'bumper')
    box((1.96, 0.28, 0.26), (0, 2.88, 0.52), 0.11, 'bumper')
    for sx in (1, -1):
        eye(0.64 * sx, -2.86, 1.05, 0.29, look=-0.03 * sx)
        ball((0.72 * sx, 2.86, 1.0), (0.17, 0.1, 0.17), 'taillight')
        for i, y in enumerate((-1.2, 1.75)):
            f = cyl(0.6, 0.2, (0.98 * sx, y, 0.5), 0.07, 'fender', n=36, grid=0.12)
            f.deform(lambda p: (p.x, p.y, max(p.z, 0.44)))
            wheel('wheel_%s%s' % ('fb'[i], 'l' if sx > 0 else 'r'), 1.02 * sx, y, 0.47, 0.34)
