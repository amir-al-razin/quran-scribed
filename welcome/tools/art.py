"""Turn the ink drawings into two small alpha masks each: `-ink` (the line and
wash, luminance as alpha) and `-body` (the silhouette, so an object can be cut
out of white paper and laid on black). CSS gives both their colour.

  python welcome/tools/art.py <folder with the original drawings> [only these names]
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
import hills

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / 'art'
OUT.mkdir(exist_ok=True)

# polygons that close open outlines (sleeves), polygons to keep, sizes
SPEC = {
    'hand-pen': dict(close=[[(958, 764), (1010, 1010), (752, 964)]], size=(900, 1024)),
    'finger': dict(close=[[(958, 764), (1010, 1010), (752, 964)]], size=(1000, 1024)),
    'hand-phone': dict(close=[[(38, 962), (150, 1150), (296, 1112)]], size=(864, 864)),
    'inkwell': dict(size=(600, 864)),
    'notebook': dict(size=(1100, 1248)),
    'book-stand': dict(size=(960, 1248)),
    'desk': dict(keep=[[(348, 82), (994, 82), (994, 452), (1013, 454), (1013, 476), (331, 476), (331, 454), (348, 452)],
                       [(345, 505), (450, 488), (560, 488), (560, 507), (902, 507), (1000, 595), (1000, 756), (345, 756)]], size=(1200, 1344)),
    'hills': dict(size=(1000, 1296), nobody=True, crop=1296),
}


def save(alpha, name, width, q):
    im = Image.fromarray((alpha * 255).round().astype('uint8'), 'L')
    if width != im.width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.putalpha(im)
    p = OUT / name
    out.save(p, 'WEBP', quality=10, alpha_quality=q, method=6, exact=False)
    return p.stat().st_size


for name, s in SPEC.items():
    if len(sys.argv) > 2 and name not in sys.argv[2:]:
        continue
    L = np.asarray(Image.open(SRC / f'{name}.png').convert('L')).astype(float)
    L = L[:, :s.get('crop')]
    h, w = L.shape
    a = np.clip((238 - L) / (238 - 14), 0, 1)
    # paper noise: faint specks that touch no real line
    lab, n = nd.label(a > 0.01, structure=np.ones((3, 3)))
    ids = np.arange(1, n + 1)
    area = nd.sum(np.ones_like(a), lab, ids)
    peak = nd.maximum(a, lab, ids)
    bad = ids[(area < 60) & (peak < 0.45) | (peak < 0.06)]
    a[np.isin(lab, bad)] = 0

    # silhouette: everything the white paper cannot reach from the edge
    wall = Image.fromarray(((L < 170) * 255).astype('uint8'))
    d = ImageDraw.Draw(wall)
    for poly in s.get('close', []):
        d.polygon(poly, fill=255)
    solid = nd.binary_closing(np.asarray(wall) > 0, iterations=2)
    free, _ = nd.label(~solid)
    edge = set(free[0]) | set(free[-1]) | set(free[:, 0]) | set(free[:, -1])
    body = ~np.isin(free, [e for e in edge if e])
    body = nd.binary_opening(body, iterations=2)
    lab, n = nd.label(body)
    if n:
        area = nd.sum(body, lab, np.arange(1, n + 1))
        body = np.isin(lab, np.arange(1, n + 1)[area > 1500])
    if name == 'inkwell':
        # the stream turns to solid ink on its way out, so the page can carry it on
        t = np.clip((np.arange(h) - 690) / 380, 0, 1)[:, None]
        a = np.where(body, 1 - (1 - a) * (1 - t), a)
    if s.get('keep'):
        k = Image.new('L', (w, h), 0)
        for poly in s['keep']:
            ImageDraw.Draw(k).polygon(poly, fill=255)
        a = a * (np.asarray(k) > 0)
        body = body & (np.asarray(k) > 0)
        a = a * nd.binary_dilation(body, iterations=2)  # no wall wash around the furniture
    if name == 'hills':
        # two pictures side by side: the drawing, and the low country after it
        both, _ = hills.land(a)
        low = SRC / 'hills-low.png'
        if low.exists():
            both[:, w:] = np.clip((238 - np.asarray(Image.open(low).convert('L').resize((w, h))).astype(float)) / 224, 0, 1)
        a = both[:, :w]
        save(both[:, w:], 'hills-low-ink-s.webp', 1000, 56)
        save(both[:, w:], 'hills-low-ink.webp', 1296, 70)
    b = np.asarray(Image.fromarray((body * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(0.8))) / 255.0
    small, big = s['size']
    r = [save(a, f'{name}-ink-s.webp', small, 62), save(a, f'{name}-ink.webp', big, 74)]
    if not s.get('nobody'):
        r.append(save(b, f'{name}-body.webp', small // 2, 60))
    print(name, w, h, [f'{v / 1024:.0f}k' for v in r])
