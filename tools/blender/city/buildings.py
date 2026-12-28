"""Buildings. Every builder takes a Kit and models around the origin, front = -Y."""
import math


# ---- facade pieces, drawn on a wall plane at y=0 facing -Y
def window(k, x, z, w=1.2, h=1.3, frame='white', sill=True, glass='glass', mull=True, box=None):
    k.box(w + .24, .14, h + .24, frame, x, 0, z - .12, r=.05, seg=1)
    with k.using('glow'):
        k.quad(w, h, glass, x, -.075, z)
    if mull:
        k.box(.07, .06, h, frame, x, -.08, z, r=0)
        k.box(w, .06, .07, frame, x, -.08, z + h * .5, r=0)
    if sill:
        k.box(w + .4, .3, .12, frame, x, -.12, z - .22, r=.04, seg=1)
    if box:
        k.box(w, .32, .26, 'brown', x, -.26, z - .18, r=.05, seg=1)
        for i in range(4):
            k.ball(.15, box if i % 2 else 'yellow', x - w / 2 + (i + .5) * w / 4, -.28, z + .16, sub=1)


def door(k, x, w=1.2, h=2.2, color='red', frame='white', glass=True, step=True, double=False):
    k.box(w + .3, .18, h + .15, frame, x, 0, 0, r=.05, seg=1)
    k.box(w, .1, h, color, x, -.08, .02, r=.04, seg=1)
    n = 2 if double else 1
    for i in range(n):
        cx = x + (i - (n - 1) / 2) * w / 2
        if glass:
            with k.using('glow'):
                k.quad(w / n * .62, h * .42, 'glass', cx, -.135, h * .48)
        k.ball(.07, 'yellow', cx + (w / n * .36 if i == 0 else -w / n * .36), -.16, h * .42, sub=1)
    if double:
        k.box(.05, .04, h, frame, x, -.13, .02, r=0)
    if step:
        k.box(w + .7, .7, .14, 'concrete', x, -.3, 0, r=.05, seg=1)


def awning(k, x, z, w, a='red', b='white', depth=1.25, drop=.55, n=None):
    n = n or max(4, round(w / .55))
    s = w / n
    for i in range(n):
        c = a if i % 2 == 0 else b
        cx = x - w / 2 + (i + .5) * s
        k.prism([(0, 0), (-depth, -drop), (-depth, -drop - .06), (0, -.1)], s, c, cx, 0, z, axis='x')
        k.cyl(s / 2, .06, c, cx, -depth + .02, z - drop - .03, n=12, axis='y')


def shopfront(k, x, z, w, h, frame='white', items=()):
    k.box(w + .3, .2, h + .3, frame, x, 0, z - .15, r=.06, seg=1)
    with k.using('glow'):
        k.quad(w, h, 'warm', x, -.105, z)
    n = max(2, round(w / 1.4))
    for i in range(1, n):
        k.box(.07, .06, h, frame, x - w / 2 + i * w / n, -.11, z, r=0)
    k.box(w + .5, .4, .16, frame, x, -.18, z - .28, r=.05, seg=1)
    for i, c in enumerate(items):
        k.ball(.2, c, x - w / 2 + (i + .5) * w / len(items), -.24, z + .1, sub=1, rz=.16)


def sign(k, s, x, z, w, h, bg, fg='white', size=None, y=-.12):
    k.box(w, .22, h, bg, x, y, z, r=.1, seg=2)
    k.text(s, size or h * .72, fg, x, y - .14, z + h / 2, width=w * .88)


def parapet(k, w, d, z, color, h=.45, t=.35):
    for sx in (-1, 1):
        k.box(t, d + t, h, color, sx * w / 2, 0, z, r=.09)
    for sy in (-1, 1):
        k.box(w - t * .4, t, h, color, 0, sy * d / 2, z, r=.09)


def ac(k, x, y, z):
    k.box(1.2, 1, .8, 'steel', x, y, z, r=.1)
    k.cyl(.36, .06, 'dkgrey', x, y, z + .79, n=12)


def chimney(k, x, y, z, h=1.4, c='brick'):
    k.box(.8, .8, h, c, x, y, z, r=.06)
    k.box(1, 1, .22, 'white', x, y, z + h - .05, r=.06)
    k.cyl(.2, .3, 'orange', x, y, z + h + .1, r2=.16, n=10)


def gable(k, w, d, z, h, color, over=.5, t=.32, ridge='x', wall=None):
    """Gable roof; ridge along the given axis. Thick rounded slabs plus gable-end walls."""
    a, b = (d, w) if ridge == 'x' else (w, d)   # a = span, b = length along the ridge
    ang = math.atan2(h, a / 2)
    if wall:
        k.prism([(-a / 2, 0), (a / 2, 0), (0, h)], b - .05, wall, 0, 0, z, axis=ridge)
    ln = math.hypot(a / 2, h) + over
    for s in (-1, 1):
        c, sn = math.cos(ang), math.sin(ang)
        mid = (ln / 2)
        u, v = s * mid * c, z + h - mid * sn + t * .35
        if ridge == 'x':
            with k.at(0, u, v, rx=-s * math.degrees(ang)):
                k.box(b + over * 2, ln, t, color, 0, 0, -t / 2, r=.12)
        else:
            with k.at(u, 0, v, ry=s * math.degrees(ang)):
                k.box(ln, b + over * 2, t, color, 0, 0, -t / 2, r=.12)
    if ridge == 'x':
        k.cyl(.2, b + over * 2 + .1, color, 0, 0, z + h + .18, n=10, axis='x')
    else:
        k.cyl(.2, b + over * 2 + .1, color, 0, 0, z + h + .18, n=10, axis='y')


def helipad(k, x, y, z, r=4.2):
    k.cyl(r, .22, 'dkgrey', x, y, z, n=32, bevel=.06)
    k.torus(r - .5, .13, 'yellow', x, y, z + .2, n=32, m=6)
    k.text('H', r * 1.05, 'white', x, y, z + .24, depth=.06, lay=True)
    with k.using('glow'):
        for i in range(8):
            a = math.pi * (i + .5) / 4
            k.ball(.14, 'yellow', x + (r - .14) * math.cos(a), y + (r - .14) * math.sin(a), z + .26, sub=1)
    k.anchor('helipad', x, y, z + .24)


# ---- shops
def shop_bakery(k):
    w, d, h = 9.4, 8.4, 5.6
    k.box(w + .5, d + .5, .35, 'concrete', r=.1)
    k.box(w, d, h, 'sand', r=.22)
    with k.at(0, -d / 2, .3):
        shopfront(k, -1.5, .75, 4.8, 1.9, 'dkbrown', ['tan', 'orange', 'pink', 'tan', 'hotpink'])
        door(k, 2.9, color='brown', frame='dkbrown')
        awning(k, 0, 3.55, 8.6, 'orange', 'white')
        sign(k, 'BAKERY', 0, 3.75, 6.4, 1.15, 'dkbrown', 'warm')
    for key, ww in k.sides(w, d, 'rl'):
        for x in (-2, 2):
            window(k, x, 1.5, frame='dkbrown')
            window(k, x, 3.8, h=1.0, frame='dkbrown')
    parapet(k, w, d, h - .1, 'brown')
    # giant croissant
    with k.at(0, -1.2, h + 1.05):
        k.box(1.6, 1.2, .9, 'brown', z=-1.1, r=.1)
        for i in range(9):
            a = math.radians(200 + i * 17.5)
            t = 1 - abs(i - 4) / 5.2
            with k.at(math.cos(a) * 2.1, 0, math.sin(a) * -1.5 - .55, ry=math.degrees(a) + 90):
                k.ball(.34, 'tan' if i % 2 else 'orange', ry=.42 + .55 * t, rz=.3 + .6 * t, sub=2)
    chimney(k, 3, 2.4, h - .1)


def shop_toys(k):
    w, d, h = 9.6, 8.4, 6
    k.box(w + .5, d + .5, .35, 'concrete', r=.1)
    k.box(w, d, h, 'blue', r=.22)
    for sx in (-1, 1):      # striped corner towers
        for i in range(6):
            k.cyl(.75, 1.12, 'red' if i % 2 else 'yellow', sx * (w / 2 - .3), -d / 2 + .3, .3 + i * 1.12, n=14, bevel=.06)
        k.lathe([(1, 0), (.95, .12), (0, 1.7)], 'hotpink', sx * (w / 2 - .3), -d / 2 + .3, 7, n=14)
        k.ball(.24, 'yellow', sx * (w / 2 - .3), -d / 2 + .3, 8.75, sub=1)
    with k.at(0, -d / 2, .3):
        shopfront(k, -1.3, .75, 3.8, 1.9, 'yellow', ['red', 'lime', 'purple', 'yellow'])
        door(k, 2.2, color='red', frame='yellow')
        awning(k, 0, 3.4, 7, 'hotpink', 'yellow', depth=1.1)
        for i, (ch, c) in enumerate(zip('TOYS', ('red', 'green', 'purple', 'orange'))):
            with k.at((i - 1.5) * 1.6, -.2, 4.55, ry=(-7, 5, -5, 7)[i]):
                k.box(1.4, .6, 1.4, c, 0, 0, -.7, r=.16)
                k.text(ch, 1.25, 'white', 0, -.32, 0)
    for key, ww in k.sides(w, d, 'rl'):
        for x in (-1.2, 2):
            window(k, x, 1.5, frame='yellow')
            window(k, x, 3.9, h=1.1, frame='yellow')
    parapet(k, w, d, h - .1, 'yellow')
    # stacked blocks, a ball and a bear head on the roof
    with k.at(1.9, .4, h):
        k.box(1.5, 1.5, 1.5, 'red', -.8, 0, 0, r=.15)
        k.box(1.5, 1.5, 1.5, 'green', .9, 0, 0, r=.15)
        k.box(1.4, 1.4, 1.4, 'orange', 0, 0, 1.45, r=.15, rz=18)
    with k.at(-2.1, 0, h + 1.15):
        k.ball(1.25, 'brown')
        for s in (-1, 1):
            k.ball(.48, 'brown', s * .95, 0, .95, ry=.3)
            k.ball(.3, 'tan', s * .95, -.2, .95, ry=.2)
            k.ball(.15, 'black', s * .42, -1.1, .32, sub=1)
        k.ball(.58, 'tan', 0, -.95, -.2, ry=.5, rz=.45)
        k.ball(.18, 'black', 0, -1.42, 0, sub=1, rz=.13)


def shop_icecream(k):
    w, d, h = 8.6, 8, 5.9
    k.box(w + .5, d + .5, .35, 'concrete', r=.1)
    k.box(w, d, h, 'pink', r=.3)
    k.box(w + .06, d + .06, 1, 'white', z=.3, r=.3)
    with k.at(0, -d / 2, .3):
        shopfront(k, -1.4, .85, 4, 1.7, 'white', ['hotpink', 'teal', 'yellow', 'brown'])
        door(k, 2.5, color='teal')
        awning(k, 0, 3.4, 7.8, 'teal', 'white')
        sign(k, 'ICE CREAM', 0, 3.65, 6.8, 1.15, 'hotpink')
    for key, ww in k.sides(w, d, 'rl'):
        for x in (-2, 2):
            window(k, x, 1.7, 1.4, 1.5)
    # dripping icing roof
    k.box(w + .6, d + .6, .6, 'white', z=h - .2, r=.28)
    for key, ww in k.sides(w + .5, d + .5):
        n = 9
        for i in range(n):
            k.ball(.42, 'white', (i - (n - 1) / 2) * ww / n * .98, .16, h - .25, ry=.22, rz=.35 + .3 * ((i * 5) % 3) / 2, sub=1)
    with k.at(0, .2, h + .3):
        k.lathe([(.35, 0), (1.35, 2.5), (1.5, 2.55), (1.5, 2.85), (1.2, 2.9)], 'tan', n=18)
        for i in range(3):
            k.torus(.62 + i * .33, .06, 'brown', z=.65 + i * .65, n=18, m=5)
        k.ball(1.45, 'hotpink', 0, 0, 3.6, sub=3)
        k.ball(1.2, 'cream', 0, 0, 5, sub=3)
        k.ball(.95, 'teal', 0, 0, 6.2, sub=2)
        k.ball(.32, 'red', 0, 0, 7.25, sub=2)
        for i in range(14):
            a = i * 2.4
            t = .15 + .55 * ((i * 7) % 10) / 10
            k.ball(.12, ('yellow', 'sky', 'lime', 'white')[i % 4], math.cos(a) * 1.45 * math.cos(t), math.sin(a) * 1.45 * math.cos(t), 3.6 + 1.45 * math.sin(t), sub=1)


def diner(k):
    w, d, h = 11, 7.6, 4
    k.slab(w + .7, d + .7, .4, 'concrete', 0, 1.15)
    k.slab(w, d, h, 'steel')
    k.slab(w + .12, d + .12, .5, 'red', .55, .86)
    k.slab(w + .12, d + .12, .2, 'teal', 1.2, .86, .05)
    k.slab(w + .5, d + .5, .5, 'red', h - .15, 1.05, .16)
    k.slab(w - 1, d - 1, .4, 'white', h + .2, .6)
    with k.at(0, -d / 2, .4):
        for x in (-3.4, 3.4):
            shopfront(k, x, 1.25, 2.6, 1.3, 'white')
        door(k, 0, 1.5, 2.3, 'teal', 'white', double=True)
        k.box(2.6, 1.3, .25, 'red', 0, -.5, 2.65, r=.1)
    for key, ww in k.sides(w, d, 'rl'):
        shopfront(k, 0, 1.65, 3.6, 1.3, 'white')
    for x in (-1.9, 1.9):
        k.cyl(.12, 1.4, 'dkgrey', x, -2.2, h + .5, n=8)
    with k.at(0, -2.2, h + 1.6):
        k.box(6.2, .4, 1.8, 'navy', r=.18)
        with k.using('glow'):
            k.text('DINER', 1.35, 'warm', 0, -.25, .9, width=4.8)
            for i in range(12):
                for z in (.14, 1.66):
                    k.ball(.09, 'yellow', -2.8 + i * .51, -.22, z, sub=1)
        k.ball(.95, 'yellow', 0, .1, 2.35, ry=.35, rz=.95)  # burger sign
        k.box(2.1, .5, .22, 'dkbrown', 0, 0, 2.02, r=.1)
        k.box(2.2, .5, .16, 'lime', 0, 0, 2.24, r=.07)
    ac(k, 3.4, 1.6, h + .55)


# ---- homes
def _house(k, wall, roof, doorc, accent):
    w, d, h = 8, 7, 5
    k.box(w + .4, d + .4, .35, 'concrete', r=.1)
    k.box(w, d, h, wall, r=.16)
    gable(k, w, d, h - .05, 3, roof, wall=wall)
    with k.at(0, -d / 2, .3):
        door(k, 0, 1.3, 2.2, doorc)
        for x in (-2.6, 2.6):
            window(k, x, .95, 1.4, 1.3, box=accent)
            window(k, x, 3.05, 1.4, 1.2)
        window(k, 0, 3.05, 1.1, 1.2)
        k.box(2.9, 1.7, .22, roof, 0, -.75, 2.6, r=.09)
        for x in (-1.2, 1.2):
            k.cyl(.11, 2.6, 'white', x, -1.35, 0, n=8)
    for key, ww in k.sides(w, d, 'rl'):
        for x in (-1.7, 1.7):
            window(k, x, 1.2)
            window(k, x, 3.3, h=1.1)
    for key, ww in k.sides(w, d, 'b'):
        for x in (-2.4, 0, 2.4):
            window(k, x, 1.2)
            window(k, x, 3.3, h=1.1)
    for key, ww in k.sides(w, d, 'rl'):
        with k.at(0, 0, 6.2):
            k.cyl(.55, .16, 'white', 0, 0, 0, n=14, axis='y')
            with k.using('glow'):
                k.cyl(.4, .2, 'glass', 0, 0, 0, n=14, axis='y')


def house_a(k):
    _house(k, 'yellow', 'red', 'blue', 'hotpink')
    chimney(k, 2.4, 1.4, 6.3, 2)


def house_b(k):
    w, d, h = 7.6, 7.2, 3
    k.box(w + .5, d + .5, .35, 'concrete', r=.1)
    k.box(w, d, h, 'teal', r=.16)
    gable(k, w, d, h - .05, 3.8, 'purple', ridge='y', wall='cream')
    with k.at(0, -d / 2, 0):
        door(k, 1.8, 1.3, 2.1, 'orange')
        window(k, -1.5, 1, 2.2, 1.3, box='red')
        window(k, 0, 3.9, 1.5, 1.4, box='hotpink')
    for key, ww in k.sides(w, d, 'rl'):
        for x in (-1.7, 1.7):
            window(k, x, 1.05, 1.4, 1.2)
    for key, ww in k.sides(w, d, 'b'):
        window(k, -1.6, 1.05)
        window(k, 1.6, 1.05)
        window(k, 0, 3.9, 1.3, 1.3)
    chimney(k, -2.2, 1.8, 3.8, 2.4, 'cream')
    for i in range(4):        # porch fence
        k.box(.16, .12, .8, 'white', -3.4 + i * .5, -d / 2 - 1.1, 0, r=.04, seg=1, taper=.8)
    k.box(1.9, .08, .12, 'white', -2.65, -d / 2 - 1.1, .45, r=0)


def apartments(k):
    w, d, h = 10, 9, 13.5
    k.box(w + .5, d + .5, .4, 'concrete', r=.1)
    k.box(w, d, h, 'brick', r=.2)
    k.box(w + .16, d + .16, 3, 'cream', r=.18)
    for z in (3, 6.3, 9.6):
        k.box(w + .3, d + .3, .24, 'white', z=z, r=.08, seg=1)
    with k.at(0, -d / 2 - .08, .3):
        door(k, 0, 1.9, 2.3, 'green', double=True)
        k.box(3.2, 1.5, .26, 'green', 0, -.6, 2.55, r=.1)
        for x in (-3.2, 3.2):
            window(k, x, .9, 1.8, 1.4)
    for f in range(3):
        z = 4 + f * 3.3
        for key, ww in k.sides(w, d):
            for x in ((-3.3, 3.3) if key == 'f' else (-2.9, 0, 2.9)):
                window(k, x, z, 1.3, 1.5, mull=key == 'f', box=('hotpink' if (f + int(x)) % 2 else 'red') if key == 'f' else None)
            if key == 'f':    # balcony
                window(k, 0, z - .45, 1.7, 2, sill=False)
                k.box(3, 1.3, .2, 'white', 0, -.6, z - .65, r=.07)
                k.box(3, .12, .12, 'teal', 0, -1.18, z + .3, r=.05, seg=1)
                for i in range(7):
                    k.box(.09, .09, .85, 'teal', -1.44 + i * .48, -1.18, z - .5, r=0)
                for s in (-1, 1):
                    k.box(.12, 1.2, .12, 'teal', s * 1.44, -.6, z + .3, r=0)
    parapet(k, w, d, h - .1, 'white', .6)
    # water tower
    with k.at(-2.6, 1.8, h):
        for a in range(4):
            k.cyl(.1, 1.3, 'dkgrey', math.cos(a * math.pi / 2 + .8) * .85, math.sin(a * math.pi / 2 + .8) * .85, 0, n=6)
        k.cyl(1.25, 1.9, 'brown', z=1.2, n=16)
        for z in (1.5, 2.6):
            k.torus(1.26, .06, 'dkgrey', z=z, n=16, m=4)
        k.lathe([(1.45, 0), (0, 1)], 'dkbrown', z=3.05, n=16)
    ac(k, 2.6, 1.5, h - .05)
    k.box(2.2, 2.2, 1.9, 'cream', 2.2, -2, h - .1, r=.1)


def office_tall(k):
    w, d, h = 10.4, 10.4, 24
    k.box(w + .6, d + .6, .4, 'concrete', r=.1)
    k.box(w, d, h, 'sky', r=.7, seg=3)
    k.box(w + .24, d + .24, 3.6, 'white', r=.7, seg=3)
    k.box(w + .3, d + .3, 1.1, 'white', z=h - .9, r=.5, seg=3)
    for key, ww in k.sides(w, d):
        for f in range(6):
            z = 4.4 + f * 3.15
            k.box(ww - 1.3, .3, .5, 'white', 0, 0, z - .75, r=.1, seg=1)
            with k.using('glow'):
                for i in range(4):
                    k.box(1.95, .16, 2.05, 'glass' if (i * 3 + f * 5) % 7 else 'warm', (i - 1.5) * 2.2, -.02, z, r=.06, seg=1)
        if key != 'f':
            with k.using('glow'):
                k.box(ww - 3, .2, 1.9, 'glass', 0, -.12, .9, r=.08, seg=1)
    with k.at(0, -d / 2 - .12, .3):
        shopfront(k, -3.2, .5, 2.6, 2.1, 'blue')
        shopfront(k, 3.2, .5, 2.6, 2.1, 'blue')
        door(k, 0, 2.2, 2.5, 'blue', 'white', double=True)
        k.box(4, .9, .3, 'orange', 0, -.2, 2.85, r=.12)
    k.box(w - .4, d - .4, .2, 'concrete', z=h + .1, r=.08)
    helipad(k, 0, 0, h + .28, 4.6)


def hospital(k):
    w, d, h = 18, 10, 9
    with k.at(0, 1, 0):
        k.box(w + .5, d + .5, .4, 'concrete', r=.1)
        k.box(w, d, h, 'white', r=.25)
        k.box(w + .12, d + .12, .8, 'teal', z=.4, r=.2)
        for f in range(3):
            for key, ww in k.sides(w, d):
                xs = {'f': (-7.4, -5, 5, 7.4), 'b': (-7.2, -4.8, -2.4, 0, 2.4, 4.8, 7.2)}.get(key, (-3.2, 0, 3.2))
                for x in xs:
                    window(k, x, 1.5 + f * 2.65, 1.5, 1.25, 'steel', mull=False)
        parapet(k, w, d, h - .1, 'teal')
        helipad(k, 3.8, .4, h - .02, 4.3)
        k.box(3.4, 3, 2.2, 'cream', -5.6, 1.6, h - .1, r=.15)
        ac(k, -5.6, -2, h - .05)
    with k.at(0, -4.5, 0):    # entrance block
        k.box(6.4, 3, 10.2, 'white', r=.25)
        with k.at(0, -1.5, 0):
            door(k, 0, 2.4, 2.4, 'sky', 'teal', double=True)
            k.box(1.05, .3, 3.1, 'red', 0, -.05, 6.1, r=.12)
            k.box(3.1, .32, 1.05, 'red', 0, -.05, 7.12, r=.12)
            sign(k, 'HOSPITAL', 0, 4, 5.6, 1.1, 'teal')
        k.box(6.8, 3.4, .45, 'teal', z=10, r=.18)
    k.box(5, 1.5, .3, 'red', 0, -6.2, 2.9, r=.12)
    k.cyl(.12, 2.9, 'white', -2.1, -6.7, 0, n=8)
    k.cyl(.12, 2.9, 'white', 2.1, -6.7, 0, n=8)


def fire_station(k):
    w, d, h = 11, 9, 6
    k.box(w + .5, d + .5, .3, 'concrete', r=.1)
    k.box(w, d, h, 'red', r=.2)
    k.box(w + .1, d + .1, .7, 'white', z=.25, r=.2)
    with k.at(0, -d / 2, .2):
        for x in (-2.9, 1.1):
            k.box(3.7, .24, 3.5, 'white', x, 0, 0, r=.08)
            for i in range(5):
                k.box(3.2, .14, .58, 'cream', x, -.1, .04 + i * .62, r=.05, seg=1)
            with k.using('glow'):
                for j in range(3):
                    k.quad(.8, .4, 'glass', x - 1 + j, -.18, 1.99)
        door(k, 4.3, 1.2, 2.2, 'yellow')
        sign(k, 'FIRE STATION', -.9, 4.15, 7.6, 1.1, 'white', 'red')
        window(k, 4.3, 3.6, 1.2, 1.2)
    for key, ww in k.sides(w, d, 'rlb'):
        for x in (-2.8, 0, 2.8):
            window(k, x, 1.4)
            window(k, x, 3.8, h=1.2)
    parapet(k, w, d, h - .1, 'white', .55)
    # hose tower with bell
    with k.at(3.6, 1.8, 0):
        k.box(3, 3, 10.5, 'red', r=.18)
        for key, ww in k.sides(3, 3):
            window(k, 0, 7.6, 1.1, 1.6)
        k.lathe([(2.45, 0), (2.4, .25), (0, 2.1)], 'white', z=10.4, n=4 * 4)
        k.ball(.26, 'yellow', z=12.6, sub=1)
    with k.at(-2.6, 0, h):    # siren
        k.cyl(.12, 1.2, 'dkgrey', n=8)
        with k.using('glow'):
            k.ball(.5, 'orange', z=1.35)


def warehouse(k):
    w, d, h = 18, 9.5, 6.4
    with k.at(0, 1.7, 0):
        k.box(w + .4, d + .4, .3, 'concrete', r=.1)
        k.box(w, d, h, 'orange', r=.18)
        k.box(w + .1, d + .1, 1.1, 'white', z=.2, r=.16)
        # low arched roof
        pts = [(d / 2 + .4, 0)] + [((d / 2 + .4) * math.cos(math.pi * i / 10), 2.1 * math.sin(math.pi * i / 10)) for i in range(1, 10)] + [(-d / 2 - .4, 0)]
        k.prism(pts, w + .7, 'steel', z=h - .1, axis='x')
        for i in range(7):
            x = (i - 3) * 2.9
            k.prism([(u * 1.015, v * 1.06) for u, v in pts], .3, 'grey', x, 0, h - .1, axis='x')
        with k.at(0, -d / 2, 0):
            for x in (-5.6, 0, 5.6):
                k.box(4, .24, 3.6, 'white', x, 0, .95, r=.08)
                for i in range(6):
                    k.box(3.5, .14, .52, 'blue' if x else 'yellow', x, -.1, 1.02 + i * .55, r=.05, seg=1)
                k.box(4.2, 1.2, .22, 'red', x, -.5, 4.55, r=.09)
            sign(k, 'WAREHOUSE', 0, 4.95, 9, 1.2, 'navy', 'yellow')
        for key, ww in k.sides(w, d, 'rl'):
            for x in (-2.6, 0, 2.6):
                window(k, x, 3.6, 1.5, 1.1)
    # raised dock along the front
    k.box(16.6, 2.6, .95, 'grey', .4, -4.2, 0, r=.08)
    for i in range(12):
        k.box(.7, .12, .3, 'yellow' if i % 2 else 'black', -7.3 + i * 1.4, -5.52, .55, r=0)
    for x in (-7, -3, 3, 7):
        k.cyl(.28, .2, 'black', x, -5.6, .4, n=10, axis='y')
    k.prism([(-1.3, 0), (1.3, 0), (1.3, .95)], 1.6, 'grey', -8.6, -4.2, 0, axis='y')
    k.anchor('dock', 0, -6.6, 0)
    k.anchor('crates', 2.9, -4.3, .95)


def school(k):
    w, d, h = 11.2, 8.4, 6
    with k.at(0, .6, 0):
        k.box(w + .4, d + .4, .35, 'concrete', r=.1)
        k.box(w, d, h, 'brick', r=.18)
        for z in (.3, 3.2):
            k.box(w + .14, d + .14, .3, 'cream', z=z, r=.1, seg=1)
        gable(k, w, d, h - .05, 2.2, 'dkgreen', wall='brick', over=.3)
        for key, ww in k.sides(w, d):
            for x in {'f': (-4.2, -2.6, 2.6, 4.2), 'b': (-4, -1.3, 1.3, 4)}.get(key, (-2.5, 0, 2.5)):
                window(k, x, 1.1)
                window(k, x, 4, h=1.3)
    with k.at(0, -4, 0):
        k.box(3.6, 2, 8, 'cream', r=.16)
        with k.at(0, -1, .2):
            door(k, 0, 2, 2.4, 'yellow', double=True)
            sign(k, 'SCHOOL', 0, 3.05, 3.4, .85, 'yellow', 'navy')
            k.cyl(.95, .16, 'white', 0, -.02, 5.6, n=20, axis='y')
            k.torus(.95, .1, 'dkgreen', 0, -.08, 5.6, n=20, m=6, axis='y')
            k.box(.1, .08, .6, 'black', 0, -.14, 5.6, r=0)
            k.box(.45, .08, .1, 'black', .18, -.14, 5.56, r=0)
        k.box(4, 2.4, .3, 'white', z=7.9, r=.1)
        for sx in (-1, 1):
            for sy in (-1, 1):
                k.box(.24, .24, 1.3, 'white', sx * 1.05, sy * .6, 8.15, r=.05, seg=1)
        k.lathe([(.12, .85), (.2, .8), (.36, .4), (.46, .05), (.5, 0)][::-1], 'yellow', z=8.45, n=12)
        with k.at(0, 0, 9.4, rz=45):
            k.lathe([(1.95, 0), (1.9, .15), (0, 1.5)], 'dkgreen', n=4)
    k.cyl(.07, 6, 'white', -4.9, -4.7, 0, n=8)
    k.box(1.4, .06, .85, 'red', -4.2, -4.7, 5, r=0)


def clock_tower(k):
    k.box(8, 8, .4, 'concrete', r=.12)
    k.box(7, 7, .4, 'grey', z=.35, r=.12)
    k.box(5.4, 5.4, 4, 'sand', z=.6, r=.2)
    k.box(5.9, 5.9, .4, 'white', z=4.4, r=.14)
    k.box(4.4, 4.4, 9.5, 'cream', z=4.6, r=.2)
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box(.7, .7, 9.4, 'brick', sx * 2.05, sy * 2.05, 4.7, r=.12)
    k.box(5.4, 5.4, .45, 'white', z=13.8, r=.16)
    k.box(4.9, 4.9, 4.2, 'brick', z=14.2, r=.2)
    k.box(5.8, 5.8, .45, 'white', z=18.3, r=.16)
    for key, ww in k.sides(4.9, 4.9):
        with k.at(0, 0, 16.3):
            k.cyl(1.85, .3, 'yellow', n=28, axis='y')
            with k.using('glow'):
                k.cyl(1.6, .4, 'white', n=28, axis='y')
            for i in range(12):
                a = i * math.pi / 6
                k.box(.12, .06, .26 if i % 3 else .4, 'navy', math.sin(a) * 1.3, -.21, math.cos(a) * 1.3 - .15, r=0)
            k.box(.18, .1, 1.05, 'navy', 0, -.25, -.1, r=.04, seg=1, ry=-58)
            k.box(.14, .1, 1.35, 'red', 0, -.3, -.1, r=.04, seg=1, ry=60)
            k.ball(.17, 'yellow', 0, -.3, 0, sub=1)
    for key, ww in k.sides(4.4, 4.4):
        window(k, 0, 6.2, 1.1, 2.2)
        window(k, 0, 10.2, 1.1, 2.2)
    for key, ww in k.sides(5.4, 5.4):
        with k.at(0, 0, .75):
            if key == 'f':
                door(k, 0, 1.7, 2.6, 'blue', double=True)
            else:
                window(k, 0, 1, 1.6, 1.7)
    with k.at(0, 0, 18.7, rz=45):
        k.lathe([(3.9, 0), (3.8, .2), (2, 2.4), (.5, 5.2), (0, 6)], 'teal', n=4)
    k.ball(.35, 'yellow', z=24.7, sub=2)
    k.cyl(.07, 1.3, 'yellow', z=24.8, n=6)


# ---- airport
def terminal(k):
    w, d = 11.6, 9
    k.box(w + .2, d + 1, .3, 'concrete', r=.1)
    k.box(w, d, 4.6, 'white', r=.25)
    pts = [(-5.4, 0), (5.2, 0), (5.2, .4), (3.4, 1.7), (.5, 2.5), (-2.8, 2.3), (-5.6, 1.4), (-5.8, .9)]
    k.prism(pts, w + .4, 'blue', z=4.4, axis='x', r=.12, seg=2)
    for key, ww in k.sides(w, d):
        n = round((ww - 1) / 1.5)
        for i in range(n):
            x = (i - (n - 1) / 2) * 1.5
            if key == 'f' and abs(x) < 1.6:
                continue
            with k.using('glow'):
                k.box(1.3, .2, 2.4, 'glass', x, -.02, .9, r=.08, seg=1)
    with k.at(0, -d / 2, .2):
        door(k, 0, 2.6, 2.6, 'orange', 'white', double=True)
        k.box(4.2, 1.1, .3, 'orange', 0, -.3, 2.95, r=.12)
    sign(k, 'AIRPORT', 0, 4.75, 7.2, 1.5, 'navy', 'warm', y=-5.8)
    with k.at(0, .4, 6.6):    # little plane on the roof
        k.ball(.55, 'red', 0, 0, .75, ry=1.7)
        k.box(3.4, .8, .16, 'yellow', 0, -.1, .75, r=.07)
        k.box(1.3, .45, .12, 'yellow', 0, 1.45, .95, r=.05)
        k.box(.12, .5, .8, 'yellow', 0, 1.5, .95, r=.05)
        k.cyl(.12, .6, 'dkgrey', n=8)


def control_tower(k):
    k.box(6, 6, .4, 'concrete', r=.12)
    k.box(5, 5, 3, 'cream', z=.3, r=.2)
    with k.at(0, -2.5, .3):
        door(k, 0, 1.2, 2.2, 'blue')
        window(k, -1.7, 1, .8, 1)
        window(k, 1.7, 1, .8, 1)
    for i in range(7):
        r = lambda t: 1.75 - .5 * math.sin(t * math.pi / 2)
        k.lathe([(r(i / 7), 0), (r((i + 1) / 7), 1.45)], 'red' if i % 2 else 'white', z=3 + i * 1.45, n=20)
    z = 13.1
    k.lathe([(1.2, 0), (2.7, 1), (2.9, 1.1), (2.9, 1.5), (2.7, 1.55)], 'blue', z=z, n=20)
    with k.using('glow'):
        k.lathe([(2.55, 1.5), (3.1, 3.2)], 'glass', z=z, n=20)
    for i in range(10):
        a = i * math.pi / 5
        k.tube([(2.6 * math.cos(a), 2.6 * math.sin(a), z + 1.5), (3.15 * math.cos(a), 3.15 * math.sin(a), z + 3.25)], .08, 'white', 6)
    k.lathe([(3.4, 3.2), (3.5, 3.35), (3.3, 3.65), (1.6, 4.1), (0, 4.2)], 'white', z=z, n=20)
    k.cyl(.09, 2.2, 'dkgrey', .7, 0, z + 4, n=6)
    with k.using('glow'):
        k.ball(.22, 'red', .7, 0, z + 6.3, sub=1)
    k.torus(.55, .12, 'orange', -.7, 0, z + 4.7, n=12, m=6, axis='x')


def hangar(k):
    w, d, H = 11.6, 11, 6.4
    N = 14
    arc = lambda s, h: [(s * math.cos(math.pi * i / N), h * math.sin(math.pi * i / N) ** .8) for i in range(N + 1)]
    out, inn = arc(w / 2, H), arc(w / 2 - .4, H - .4)
    k.box(w, d, .12, 'concrete', r=0)
    k.prism(out + inn[::-1], d - .4, 'teal', axis='y')
    for i in range(5):
        o2, i2 = arc(w / 2 + .12, H + .12), arc(w / 2 - .1, H - .1)
        k.prism(o2 + i2[::-1], .45, 'white', 0, -d / 2 + .25 + i * (d - .5) / 4, 0, axis='y')
    k.prism(inn, .2, 'cream', 0, d / 2 - .4, 0, axis='y')
    for s in (-1, 1):    # open sliding doors
        k.box(1.5, .2, 3.3, 'orange', s * (w / 2 - 1.15), -d / 2 + .3, .1, r=.07)
    k.box(5, .3, 1, 'navy', 0, -d / 2 - .05, H - 1.35, r=.12)
    k.text('HANGAR', .75, 'white', 0, -d / 2 - .25, H - .85, width=4.4)


def windsock(k):
    k.cyl(.5, .2, 'concrete', n=14, bevel=.05)
    k.cyl(.09, 4.6, 'white', n=8)
    k.torus(.42, .05, 'dkgrey', 0, -.42, 4.5, n=14, m=6, axis='y')
    k.node('sock', (0, 0, 4.5))
    with k.at(0, -.42, 4.5, rx=90):
        for i in range(5):
            r = lambda j: .42 - .05 * j
            k.lathe([(r(i), i * .5), (r(i + 1), (i + 1) * .5)], 'orange' if i % 2 == 0 else 'white', n=14)


def helipad_ground(k):
    helipad(k, 0, 0, 0, 5)


BUILDERS = dict(shop_bakery=shop_bakery, shop_toys=shop_toys, shop_icecream=shop_icecream, diner=diner, house_a=house_a,
                house_b=house_b, apartments=apartments, office_tall=office_tall, hospital=hospital, fire_station=fire_station,
                warehouse=warehouse, school=school, clock_tower=clock_tower, terminal=terminal, control_tower=control_tower,
                hangar=hangar, windsock=windsock, helipad=helipad_ground)
