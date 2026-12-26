"""Continue the hills to the right without repeating them.

The drawing is one range, 1296 wide. The memory scene walks across two widths.
Single hills are cut out of the drawing along their own contour, never flipped,
and laid over each other from far to near at other places and scales.
`land(a)` takes the ink of the drawing and returns the ink of both widths.

To swap in a real drawing later, save it as hills-low.png (1296 x 756 or the
same shape) beside hills.png and run art.py: it is used instead of all this.
"""
import numpy as np
from scipy import ndimage as nd

W = 1296
# contours in the drawing, traced roughly; the pen line itself is found nearby
HILLS = {
    'peak': [(296, 362), (350, 356), (415, 347), (470, 364), (520, 380), (552, 390)],
    'back': [(566, 392), (610, 380), (655, 375), (700, 384), (740, 392), (800, 396), (850, 408), (900, 419), (960, 430)],
    'far': [(806, 396), (860, 391), (920, 387), (985, 380), (1050, 376), (1110, 382), (1180, 391), (1230, 398)],
    'fold': [(462, 466), (510, 450), (560, 437), (620, 431), (690, 436), (750, 448), (810, 462), (860, 474), (905, 486)],
    'long': [(840, 462), (900, 448), (960, 437), (1010, 429), (1060, 426), (1110, 431), (1170, 440), (1240, 444), (1290, 446)],
    'broad': [(345, 574), (400, 556), (460, 543), (510, 531), (560, 527), (620, 532), (680, 545), (720, 553), (760, 564), (810, 580), (880, 591), (940, 599), (985, 606)],
    'swell': [(668, 541), (720, 528), (780, 514), (840, 498), (900, 484), (960, 478), (1020, 480), (1080, 488), (1140, 487), (1200, 483), (1270, 486), (1294, 488)],
    'near': [(990, 607), (1010, 603), (1060, 597), (1100, 596), (1150, 595), (1215, 590), (1290, 596)],
}
HILLS['long tail'] = HILLS['long'][6:]
HILLS['swell tail'] = HILLS['swell'][8:]
HILLS['near tail'] = HILLS['near'][3:]
# Far to near: hill, left end, right end, y of the contour at both ends, height
# scale, and how its two ends finish: 'foot' (it bends down behind a nearer
# hill), a number (it dissolves over that many pixels) or 'same' (it continues
# a line that is already there). None in place of numbers: where it was drawn.
PLAN = [
    ('far', 1850, 2640, 398, 392, 1.1, 'foot', 0),
    ('peak', 1640, 2130, 400, 424, 0.95, 'foot', 'foot'),
    ('back', 1140, 1800, 386, 424, 1.15, 'foot', 'foot'),
    ('long', None, None, None, None, 1, 60, 0),
    ('long tail', 1210, 1520, 444, 452, 1.0, 'same', 'foot'),
    ('long', 1960, 2640, 478, 440, 1.05, 'foot', 0),
    ('fold', 1262, 2040, 470, 526, 1.15, 'foot', 'foot'),
    ('swell', None, None, None, None, 1, 60, 0),
    ('swell tail', 1206, 1720, 486, 512, 1.0, 'same', 'foot'),
    ('swell', 1985, 2640, 560, 500, 1.0, 'foot', 0),
    ('broad', 1505, 2330, 572, 606, 1.15, 'foot', 'foot'),
]
# the ground the ink walks on: the drawing's last ridge goes on, then a new rise
GROUND = [
    ('near', None, None, None, None, 1, 60, 0),
    ('near tail', 1200, 1960, 591, 618, 1.0, 'same', 0),
    ('swell', 1330, 2640, 672, 632, 1.25, 330, 0),
]


def contour(a, guess):
    x0, x1 = guess[0][0], guess[-1][0]
    xs = np.arange(x0, x1 + 1)
    g = np.interp(xs, *zip(*guess))
    R = 9
    cost = np.stack([1 - nd.map_coordinates(a, [g + d, xs], order=1) for d in range(-R, R + 1)])
    cost += (np.abs(np.arange(-R, R + 1)) * 0.012)[:, None]
    acc = cost.copy()
    back = np.zeros(cost.shape, int)
    for i in range(1, len(xs)):
        prev = np.stack([np.roll(acc[:, i - 1], s) + abs(s) * 0.15 for s in (-1, 0, 1)])
        prev[0, -1] = prev[2, 0] = 9e9
        k = prev.argmin(0)
        acc[:, i] += prev.min(0)
        back[:, i] = np.arange(2 * R + 1) - (k - 1)
    j = int(acc[:, -1].argmin())
    path = np.zeros(len(xs))
    for i in range(len(xs) - 1, -1, -1):
        path[i] = g[i] + j - R
        j = back[j, i] if i else j
    return xs, nd.gaussian_filter1d(path, 2)


def lay(canvas, a, spec):
    name, X0, X1, Y0, Y1, sy, left, right = spec
    xs, ys = contour(a, HILLS[name])
    if X0 is None:
        X0, X1, Y0, Y1 = xs[0], xs[-1] + 1, ys[0], ys[-1]
    H, WW = canvas.shape
    X = np.arange(max(0, X0), min(WW, X1))
    u = (X - X0) / (X1 - X0)
    sx = xs[0] + u * (xs[-1] - xs[0])
    top = np.interp(sx, xs, ys)
    base = ys[0] + u * (ys[-1] - ys[0])
    line = (Y0 + u * (Y1 - Y0)) + (top - base) * sy  # the contour, in its new place
    ends = np.ones(len(X))
    for kind, d in ((left, X - X0), (right, X1 - 1 - X)):
        if kind == 'foot':
            line = line + 54 * np.clip(1 - d / 210, 0, 1) ** 2
        elif kind:
            t = np.clip(d / (90 if kind == 'same' else kind), 0, 1)
            ends = ends * t * t * (3 - 2 * t)
    Y = np.arange(H)[:, None]
    depth = Y - line[None, :]
    src = nd.map_coordinates(a, [np.broadcast_to(top + depth / sy, (H, len(X))), np.broadcast_to(sx, (H, len(X)))], order=1, cval=0)
    m = np.clip((depth + 4) / 1.5, 0, 1) * ends[None, :]
    canvas[:, X] = canvas[:, X] * (1 - m) + src * m
    return X, line


def land(a):
    a = a[:, :W].copy()
    a[612:646, 1090:1146] = nd.median_filter(a, 19)[612:646, 1090:1146]  # two stray birds
    c = np.zeros((a.shape[0], W * 2))
    c[:, :W] = a
    for spec in PLAN:
        lay(c, a, spec)
    lines = [lay(c, a, s) for s in GROUND]
    y = np.arange(c.shape[0])
    c *= np.clip((c.shape[0] - 1 - y) / 60, 0, 1)[:, None]
    c *= np.clip(np.arange(W * 2) / 46, 0, 1)[None, :]
    return np.clip(c, 0, 1), lines


if __name__ == '__main__':
    # print the ground line, for RIDGE in scripts/welcome-data-plugin.mjs
    import sys
    from PIL import Image
    L = np.asarray(Image.open(sys.argv[1]).convert('L')).astype(float)
    _, ls = land(np.clip((238 - L) / 224, 0, 1))
    g = np.full(W * 2, 9e9)
    for X, y in ls:
        g[X] = np.minimum(g[X], y)
    print([[x, round(float(g[x]))] for x in range(1000, 2561, 40)])
