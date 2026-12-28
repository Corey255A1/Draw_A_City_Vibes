"""Street furniture, nature, park and people. Front = -Y."""
import math
import random


def traffic_light(k):
    """Pole on the driver's right; the lamps face -Y (approaching drivers), arm reaches to -X."""
    k.cyl(.32, .3, 'dkgrey', n=12, bevel=.06)
    k.cyl(.12, 5, 'navy', n=10, r2=.1)
    k.ball(.17, 'yellow', z=5.05, sub=1)
    k.tube([(0, 0, 4.5), (-.5, 0, 4.85), (-1.2, 0, 4.95), (-3.3, 0, 4.95)], .08, 'navy', 8)
    k.box(.75, .5, 2, 'yellow', -3.2, 0, 3.3, r=.16)
    k.box(.9, .08, 2.15, 'white', -3.2, .2, 3.22, r=.03, seg=1)
    for i, (n, c) in enumerate((('red', 'red'), ('yellow', 'yellow'), ('green', 'green'))):
        z = 4.95 - i * .62
        k.node('main')
        k.torus(.25, .05, 'black', -3.2, -.27, z, n=14, m=5, axis='y')
        with k.at(-3.2, -.3, z, rx=90):
            k.torus(.27, .04, 'black', n=8, m=4, arc=180)
        k.node(n, (-3.2, -.26, z))
        with k.using('glow'):
            k.ball(.22, c, -3.2, -.26, z, ry=.1, sub=2)
    k.anchor('arm', -3.2, 0, 4.95)


def street_lamp(k):
    """Arm reaches toward the front (-Y)."""
    k.cyl(.26, .4, 'dkgreen', n=12, bevel=.06)
    k.cyl(.09, 4.4, 'dkgreen', n=8, r2=.07)
    k.ball(.13, 'yellow', z=4.45, sub=1)
    k.tube([(0, 0, 4), (0, -.15, 4.45), (0, -.55, 4.7), (0, -1, 4.62), (0, -1.15, 4.4)], .06, 'dkgreen', 6)
    k.lathe([(.4, 0), (.34, .15), (.12, .34), (.08, .4)], 'dkgreen', 0, -1.15, 4.08, n=14)
    with k.using('glow'):
        k.ball(.27, 'warm', 0, -1.15, 4.05, sub=2)
    k.anchor('light', 0, -1.15, 4.0)


def bus_stop(k):
    k.box(4.2, 1.8, .15, 'concrete', r=.05, seg=1)
    for x in (-1.9, 1.9):
        k.cyl(.08, 2.6, 'blue', x, .65, .1, n=8)
        k.cyl(.08, 2.6, 'blue', x, -.6, .1, n=8)
    k.box(4.4, 1.9, .22, 'yellow', z=2.6, r=.1)
    with k.using('glow'):
        k.box(3.6, .07, 1.7, 'glass', 0, .65, .65, r=.02, seg=1)
        k.box(.07, 1.05, 1.7, 'glass', -1.9, .02, .65, r=.02, seg=1)
    k.box(2.6, .5, .12, 'red', .3, .3, .55, r=.05)
    for x in (-.7, 1.3):
        k.box(.12, .4, .45, 'dkgrey', x, .3, .12, r=0)
    k.cyl(.06, 3.5, 'dkgrey', 2.5, -.6, 0, n=8)
    k.cyl(.45, .1, 'blue', 2.5, -.66, 3.35, n=18, axis='y')
    k.text('BUS', .36, 'white', 2.5, -.74, 3.35, width=.7, depth=.04)
    k.anchor('wait', 0, -.5, .15)


def bench(k):
    for x in (-.75, .75):
        k.box(.1, .55, .42, 'dkgrey', x, 0, 0, r=.03, seg=1)
        k.box(.1, .1, .55, 'dkgrey', x, .27, .4, r=.03, seg=1, rx=-10)
    for y in (-.2, 0, .2):
        k.box(2, .17, .08, 'orange', 0, y, .42, r=.03)
    for i in range(2):
        k.box(2, .08, .18, 'orange', 0, .24 + i * .04, .62 + i * .22, r=.03, rx=-10)
    k.anchor('sit', 0, 0, .5)


def hydrant(k):
    k.lathe([(.27, 0), (.27, .1), (.19, .13), (.19, .6), (.25, .62), (.25, .7), (.2, .74), (.13, .86), (0, .9)], 'red', n=14)
    k.cyl(.06, .1, 'yellow', z=.88, n=6)
    k.cyl(.09, .56, 'yellow', z=.45, n=10, axis='x')
    k.cyl(.12, .3, 'yellow', 0, -.12, .42, n=10, axis='y')


def mailbox(k):
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.cyl(.05, .3, 'black', sx * .22, sy * .2, 0, n=6)
    k.box(.62, .56, .75, 'blue', z=.25, r=.06)
    k.cyl(.285, .625, 'blue', 0, 0, .98, n=16, axis='x')
    k.box(.42, .06, .07, 'black', 0, -.28, 1.02, r=0)
    k.text('MAIL', .17, 'white', 0, -.29, .68, depth=.03)


def trash_bin(k):
    k.lathe([(.25, 0), (.32, .75), (.35, .78), (.35, .86)], 'green', n=14)
    k.lathe([(.36, 0), (.34, .1), (.2, .24), (0, .3)], 'dkgreen', z=.86, n=14)
    k.torus(.3, .03, 'white', z=.45, n=14, m=5)


def fence(k):
    for i in range(6):
        k.prism([(-.12, 0), (.12, 0), (.12, .8), (0, .98), (-.12, .8)], .07, 'white', -1 + i * .4, 0, 0, r=.015)
    for z in (.25, .6):
        k.box(2.4, .06, .11, 'white', 0, .06, z, r=.02, seg=1)


def planter(k):
    k.box(1.7, .7, .5, 'brick', r=.08, taper=1.06)
    k.box(1.6, .6, .1, 'dkbrown', z=.46, r=0)
    rnd = random.Random(3)
    for i in range(7):
        x = -.66 + i * .22
        y = rnd.uniform(-.12, .12)
        k.ball(.17, 'green', x, y, .6, sub=2)
        k.ball(.11, ('hotpink', 'yellow', 'white', 'purple')[i % 4], x, y - .04, .79 + .05 * (i % 2), sub=1)


def crate(k):
    k.box(.9, .9, .9, 'tan', z=.03, r=.03, seg=1)
    for key, w in k.sides(.92, .92):
        for x in (-.4, .4):
            k.box(.14, .06, .96, 'brown', x, 0, 0, r=.015, seg=1)
        for z in (0, .82):
            k.box(.66, .06, .14, 'brown', 0, 0, z, r=.015, seg=1)
        k.box(.13, .04, .95, 'brown', -.33, 0, .15, r=0, ry=45)
    k.box(.98, .98, .05, 'brown', z=.93, r=.015, seg=1)


def cone(k):
    k.box(.6, .6, .07, 'orange', r=.03, seg=1)
    k.lathe([(.23, 0), (.175, .25)], 'orange', z=.06, n=14)
    k.lathe([(.178, .25), (.125, .45)], 'white', z=.06, n=14)
    k.lathe([(.125, .45), (.05, .74), (0, .77)], 'orange', z=.06, n=14)


def billboard(k):
    for x in (-2, 2):
        k.cyl(.17, 3.4, 'dkgrey', x, .1, 0, n=10)
        k.cyl(.35, .25, 'concrete', x, .1, 0, n=12, bevel=.05)
    k.box(6.4, .3, 3.7, 'red', z=3, r=.14)
    k.box(6.4, .7, .1, 'dkgrey', 0, -.35, 2.95, r=.03, seg=1)
    with k.using('glow'):
        for x in (-2, 0, 2):
            k.ball(.12, 'warm', x, -.68, 3.12, sub=1)
    k.node('screen', (0, -.17, 4.85))
    k.quad(6, 3.3, 'white', 0, -.17, 3.2)

    def uv(me):
        l = me.uv_layers.new(name='UVMap')
        for loop in me.loops:
            v = me.vertices[loop.vertex_index].co
            l.data[loop.index].uv = ((v.x + 3) / 6, (v.z + 1.65) / 3.3)
    k.cur['uv'] = uv


# ---- nature
def _blob(k, blobs, color, hi, sub=2):
    for x, y, z, r in blobs:
        k.ball(r, k.grad(color, hi, z - r * .5, z + r), x, y, z, rz=r * .92, sub=sub)


def tree_round(k):
    k.lathe([(.36, 0), (.22, .35), (.18, 1.7), (.26, 2.2)], 'brown', n=10)
    k.tube([(0, 0, 1.2), (.5, 0, 1.9)], .09, 'brown', 6)
    _blob(k, [(0, 0, 3.1, 1.45), (.95, .2, 2.7, .9), (-.9, -.3, 2.75, .95), (.1, -.8, 2.7, .85), (-.1, .3, 4.1, .95)], 'green', 'lime')


def tree_tall(k):
    k.lathe([(.32, 0), (.2, .4), (.15, 1.8)], 'dkbrown', n=10)
    k.lathe([(.2, 0), (.95, .5), (1.2, 1.5), (1.05, 2.9), (.6, 4.1), (.2, 4.7), (0, 4.8)], k.grad('dkgreen', 'green', 1.4, 5.8), z=1.1, n=16)


def tree_pine(k):
    k.cyl(.24, 1.2, 'dkbrown', n=10, r2=.18)
    for i, (r, z, h) in enumerate(((1.55, .85, 1.7), (1.25, 1.95, 1.6), (.92, 2.95, 1.45), (.6, 3.9, 1.3))):
        k.lathe([(r * .55, .12), (r * .93, 0), (r, .1), (r * .9, .28), (r * .3, h * .8), (0, h)], k.grad('dkgreen', 'green', z + .1, z + h * .8), z=z, n=14)


def bush(k):
    _blob(k, [(0, 0, .42, .58), (.5, .08, .33, .42), (-.5, -.05, .35, .45), (.1, -.3, .3, .38)], 'dkgreen', 'green')
    for i in range(6):
        a = i * 1.05
        k.ball(.07, 'hotpink', math.cos(a) * .62, math.sin(a) * .45 - .1, .55 + .12 * (i % 3), sub=1)


def flowers(k):
    rnd = random.Random(5)
    for i in range(7):
        a = i * 2.4
        r = .13 * math.sqrt(i) * 1.4
        x, y, h = r * math.cos(a), r * math.sin(a), rnd.uniform(.28, .45)
        k.cyl(.02, h, 'green', x, y, 0, n=4)
        c = ('red', 'yellow', 'hotpink', 'purple', 'white')[i % 5]
        for j in range(5):
            b = j * 2 * math.pi / 5
            k.lathe([(.0, 0), (.05, .02), (0, .045)], c, x + .065 * math.cos(b), y + .065 * math.sin(b), h, n=5)
        k.ball(.045, 'orange' if c == 'yellow' else 'yellow', x, y, h + .035, sub=1)
    k.ball(.32, 'green', 0, 0, .02, rz=.1, sub=1)


def rock(k):
    rnd = random.Random(2)
    for x, y, r in ((0, 0, .7), (.65, .2, .4), (-.5, -.35, .3)):
        with k.at(x, y, r * .35, rz=rnd.uniform(0, 360), rx=12):
            k.ball(r, k.grad('dkgrey', 'steel', -r * .9, r * .5), ry=r * .8, rz=r * .65, sub=2)


def fountain(k):
    k.lathe([(3.4, 0), (3.5, .12), (3.4, .6), (3.5, .72), (3.35, .82), (3, .82), (2.95, .3), (0, .3)], 'concrete', n=28)
    with k.using('water'):
        k.cyl(2.98, .06, 'water', z=.58, n=28)
        k.cyl(1.42, .05, 'water', z=2.03, n=20)
        k.cyl(.7, .05, 'water', z=3.12, n=16)
        for i in range(8):
            a = i * math.pi / 4
            p = lambda r, z: (r * math.cos(a), r * math.sin(a), z)
            k.tube([p(1.4, 2.05), p(1.75, 1.95), p(2, 1.4), p(2.1, .62)], .07, 'white', 5)
        k.lathe([(.1, 0), (.14, .5), (.28, .75), (.1, .92), (0, .95)], 'white', z=3.15, n=10)
    k.lathe([(.75, .3), (.55, .55), (.3, .9), (.3, 1.6), (.6, 1.75), (1.5, 1.95), (1.6, 2.05), (1.5, 2.12), (1.4, 2.05), (.3, 2.02),
             (.2, 2.4), (.22, 2.85), (.76, 3.05), (.8, 3.14), (.7, 3.16), (0, 3.12)], 'cream', n=20)


def playground(k):
    k.box(9, 6, .12, 'sand', r=.05, seg=1)
    # tower and slide
    with k.at(-2.3, .8, 0):
        for sx in (-1, 1):
            for sy in (-1, 1):
                k.box(.18, .18, 3.1, 'red', sx * .8, sy * .8, 0, r=.05, seg=1)
        k.box(1.9, 1.9, .16, 'yellow', z=1.6, r=.05)
        for x in (-.85, .85):
            k.box(.1, 1.6, .5, 'sky', x, 0, 1.75, r=.04, seg=1)
        with k.at(0, 0, 3, rz=45):
            k.lathe([(1.75, 0), (1.7, .1), (0, 1.25)], 'blue', n=4)
        pr = [(-.8, 1.75), (-1.3, 1.6), (-2.7, .5), (-3.4, .25)]
        for (y0, z0), (y1, z1) in zip(pr, pr[1:]):
            k.prism([(y0, z0), (y1, z1), (y1, z1 - .1), (y0, z0 - .1)], .8, 'orange', axis='x')
            for s in (-1, 1):
                k.prism([(y0, z0 + .24), (y1, z1 + .24), (y1, z1 - .1), (y0, z0 - .1)], .09, 'hotpink', s * .43, axis='x')
        for i in range(5):
            k.box(.9, .09, .09, 'green', 0, 1.05, .3 + i * .3, r=.03, seg=1)
        for s in (-1, 1):
            k.box(.09, .09, 1.7, 'green', s * .45, 1.05, 0, r=0)
    # swings
    with k.at(2.2, 1.2, 0):
        for s in (-1, 1):
            k.tube([(s * 1.7, -.7, 0), (s * 1.5, 0, 2.5)], .08, 'purple', 6)
            k.tube([(s * 1.7, .7, 0), (s * 1.5, 0, 2.5)], .08, 'purple', 6)
            k.box(.6, .3, .07, 'red', s * .65, 0, .55, r=.03, seg=1)
            for t in (-.25, .25):
                k.cyl(.02, 1.95, 'dkgrey', s * .65 + t, 0, .58, n=4)
        k.cyl(.08, 3.1, 'purple', 0, 0, 2.5, n=8, axis='x')
    # seesaw
    with k.at(2.2, -1.7, 0):
        k.prism([(-.35, 0), (.35, 0), (0, .55)], .4, 'blue', axis='y')
        k.box(3, .32, .1, 'yellow', z=.52, r=.04, ry=10)
        for s in (-1, 1):
            k.torus(.14, .03, 'red', s * 1.1, 0, .68 - s * .2, n=10, m=5, axis='x')


def duck(k):
    k.ball(.24, 'yellow', 0, .02, .17, ry=.32, rz=.19, sub=2)
    k.lathe([(.09, 0), (0, .2)], 'yellow', 0, .27, .22, n=8)
    k.ball(.15, 'yellow', 0, -.2, .43, sub=2)
    k.ball(.08, 'orange', 0, -.36, .41, ry=.1, rz=.035, sub=1)
    for s in (-1, 1):
        k.ball(.028, 'black', s * .085, -.31, .48, sub=1)
        k.ball(.08, 'warm', s * .2, .06, .2, ry=.18, rz=.12, sub=2)


def _cloud(k, blobs):
    for x, y, z, r in blobs:
        k.ball(r, 'white', x, y, z, rz=r * .85, sub=2, squash=.45)


def cloud_a(k):
    _cloud(k, [(0, 0, 1.5, 2.2), (2.2, .3, 1.1, 1.6), (-2.3, -.2, 1.2, 1.7), (3.6, 0, .85, 1), (-3.8, .1, .85, 1.05), (.6, -1.1, 1, 1.4), (-.8, 1, 1, 1.5)])


def cloud_b(k):
    _cloud(k, [(-.8, 0, 1.3, 1.7), (1.1, .2, 1.1, 1.45), (2.4, 0, .75, .9), (-2.3, .1, .8, 1), (.2, -.8, .9, 1.1)])


def bird(k):
    k.ball(.12, 'white', 0, 0, 0, ry=.24, rz=.11, sub=2)
    k.ball(.095, 'white', 0, -.21, .07, sub=1)
    k.ball(.03, 'orange', 0, -.32, .06, ry=.07, sub=1)
    k.box(.14, .2, .03, 'grey', 0, .28, .02, r=.01, seg=1)
    for s in (-1, 1):
        k.ball(.018, 'black', s * .07, -.26, .1, sub=1)
    for s, n in ((1, 'wing_l'), (-1, 'wing_r')):
        k.node(n, (s * .08, 0, .04))
        pts = [(0, -.12), (.32, -.16), (.6, .02), (.34, .1), (0, .1)]
        with k.at(s * .08, 0, .04, rx=-90):
            k.prism([(s * x, -y) for x, y in pts], .03, 'grey', r=.008, axis='y')


def person(k):
    k.node('body', (0, 0, .62))
    k.lathe([(.17, 0), (.21, .06), (.22, .22), (.18, .4), (.09, .47), (0, .48)], '#ffffff', z=.6, n=14)
    k.node('pants', (0, 0, .62), 'body')
    k.lathe([(.12, 0), (.205, .05), (.215, .16), (.2, .18)], '#ffffff', z=.5, n=14)
    k.node('head', (0, 0, 1.07), 'body')
    k.cyl(.07, .1, 'skin', z=1.02, n=8)
    k.ball(.25, 'skin', 0, 0, 1.33, ry=.235, rz=.245, sub=2)
    k.ball(.035, 'skin', 0, -.24, 1.3, sub=1)
    for s in (-1, 1):
        k.ball(.034, 'black', s * .09, -.222, 1.36, rz=.045, ry=.02, sub=2)
        k.ball(.045, 'pink', s * .14, -.2, 1.27, ry=.02, rz=.03, sub=1)
        k.ball(.05, 'skin', s * .245, 0, 1.32, sub=1)
    k.tube([(-.055, -.226, 1.235), (0, -.232, 1.215), (.055, -.226, 1.235)], .012, 'darkred', 4)
    k.node('hair', (0, 0, 1.07), 'head')
    with k.at(0, .02, 1.36, rx=-28):
        k.ball(.272, '#ffffff', squash=.02, ry=.262, rz=.25, sub=2)
    for x, r in ((-.13, .075), (-.03, .085), (.08, .08), (.16, .06)):
        k.ball(r, '#ffffff', x, -.17, 1.525, ry=.07, rz=.05, sub=1)
    for s, n in ((1, 'l'), (-1, 'r')):
        k.node('arm_' + n, (s * .2, 0, .99), 'body')
        k.tube([(s * .2, 0, .99), (s * .27, 0, .85), (s * .29, -.02, .7)], .06, 'skin', 8)
        k.ball(.085, 'skin', s * .2, 0, .985, sub=1)
        k.ball(.07, 'skin', s * .295, -.03, .66, sub=2)
        k.node('leg_' + n, (s * .1, 0, .56), 'body')
        k.cyl(.075, .46, 'navy', s * .1, 0, .1, r2=.095, n=10)
        k.ball(.1, 'red', s * .1, -.045, .07, ry=.15, rz=.075, sub=2, squash=.8)


BUILDERS = dict(traffic_light=traffic_light, street_lamp=street_lamp, bus_stop=bus_stop, bench=bench, hydrant=hydrant,
                mailbox=mailbox, trash_bin=trash_bin, fence=fence, planter=planter, crate=crate, cone=cone, billboard=billboard,
                tree_round=tree_round, tree_tall=tree_tall, tree_pine=tree_pine, bush=bush, flowers=flowers, rock=rock,
                fountain=fountain, playground=playground, duck=duck, cloud_a=cloud_a, cloud_b=cloud_b, bird=bird, person=person)
