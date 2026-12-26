"""Shape the project's own ayah text with the project's own Hafs font, and note
the path a pen takes through each letter. Nothing here is drawn: outlines come
straight from the font. The path only decides the order in which ink appears.

  python welcome/tools/ayah.py          (needs uharfbuzz, fonttools, scipy, pillow)
"""
import io, json
from pathlib import Path
import numpy as np
import uharfbuzz as hb
from PIL import Image, ImageDraw
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from scipy.ndimage import gaussian_filter1d, distance_transform_edt

ROOT = Path(__file__).resolve().parents[2]
f = TTFont(ROOT / 'public/fonts/quran/hafs/uthmanic_hafs/UthmanicHafs1Ver18.woff2')
f.flavor = None
buf = io.BytesIO(); f.save(buf)
font = hb.Font(hb.Face(hb.Blob(buf.getvalue())))
gs = f.getGlyphSet()
words = [w['h'] for w in json.loads((ROOT / 'public/data/ayahs/112.json').read_text())[0]]

# vowel marks: separate glyphs in the font, so they can be the scribe's red
MARKS = {'uni06E1', 'afii57455', 'afii57454', 'afii57457_afii57454', 'afii57452'}

# pen paths, in font units, y down, in the order a scribe writes
PEN = [
    [[(1505,-395),(1450,-330),(1360,-320),(1265,-390),(1250,-500),(1300,-610),(1390,-640),(1480,-560),(1550,-420),(1572,-270),(1520,-150),(1400,-90),(1250,-75),(1100,-75),(975,-95),(905,-190),(870,-330)],
     [(765,-1190),(752,-1070),(775,-850),(805,-600),(838,-300),(868,-20),(878,170),(820,350),(700,470),(560,525),(420,525),(280,490),(160,390),(100,240),(110,90),(150,-20),(185,-105)],
     [(1400,-1085),(1460,-960)],[(1210,-1085),(1270,-940)]],
    [[(1045,-790),(1090,-700),(1250,-610),(1400,-510),(1510,-400),(1558,-290),(1520,-170),(1440,-145),(1290,-185),(1150,-225),(1020,-250),(955,-330),(975,-470),(1060,-580),(1160,-570),(1245,-480),(1272,-380),(1230,-275),(1120,-185),(1000,-120),(860,-85),(720,-75),(560,-72),(420,-85),(345,-160),(380,-280),(480,-350),(570,-300),(625,-180),(640,-40),(615,90),(540,240),(430,370),(280,460),(120,500),(-20,500),(-125,482)]],
    [[(1950,-1290),(1930,-1130),(1955,-850),(1990,-580),(2015,-320),(2010,-120),(1990,-5)],
     [(1760,-1395),(1810,-1490),(1850,-1540),(1950,-1490),(2070,-1500),(2180,-1570),(2215,-1660),(2150,-1725),(2060,-1690),(1990,-1600),(1950,-1520)],
     [(1455,-990),(1432,-850),(1470,-660),(1535,-460),(1575,-290),(1540,-140),(1420,-85),(1290,-105),(1180,-190),(1110,-310),(1080,-450)],
     [(1035,-970),(1005,-830),(1035,-620),(1068,-420),(1070,-290),(1010,-160),(890,-60),(760,-30),(640,-80),(570,-200),(548,-360)],
     [(560,-790),(528,-660),(535,-480),(550,-290)],
     [(500,-500),(380,-450),(250,-370),(160,-270),(115,-160),(220,-190),(350,-200),(440,-230),(505,-290)]],
    [[(2380,-1285),(2358,-1110),(2385,-850),(2425,-560),(2452,-300),(2445,-110),(2425,0)],
     [(2430,-1630),(2445,-1690),(2390,-1730),(2300,-1690),(2235,-1610),(2275,-1530),(2340,-1500)],
     [(2565,-1530),(2440,-1500),(2310,-1470),(2180,-1375)],
     [(1045,-355),(1090,-430),(1180,-470),(1300,-470),(1450,-410),(1620,-330),(1800,-285),(1950,-255),(2070,-280)],
     [(2010,-215),(1850,-235),(1690,-235),(1520,-190),(1350,-130),(1150,-85),(970,-75),(840,-105),(740,-190),(680,-320),(640,-450)],
     [(565,-765),(555,-650),(610,-450),(655,-290),(590,-190),(450,-120),(300,-95),(170,-105),(120,-160),(112,-240)]],
]
# mark paths, relative to the mark's own box corner (left, top)
MPEN = {
    'uni06E1': [[(5,190),(60,100),(160,55),(270,90),(355,140),(330,200),(220,270),(60,320)]],
    'afii57455': [[(385,290),(270,240),(165,170),(215,80),(310,40),(345,130),(330,270),(240,380),(120,460),(15,495)]],
    'afii57454': [[(450,5),(5,292)]],
    'afii57457_afii57454': [[(430,5),(5,292)], [(410,320),(410,440),(320,530),(245,350),(200,500),(110,570),(45,500),(70,400)]],
    'afii57452': [[(470,170),(475,60),(370,25),(180,80),(40,240),(30,360),(80,410)],
                  [(420,450),(300,410),(215,345),(260,250),(345,210),(380,330),(360,440),(250,560),(120,640),(15,650)]],
}


def shape(text):
    b = hb.Buffer(); b.add_str(text); b.guess_segment_properties(); hb.shape(font, b)
    x, out = 0, []
    for i, p in zip(b.glyph_infos, b.glyph_positions):
        n = font.glyph_to_string(i.codepoint)
        t = (1, 0, 0, -1, x + p.x_offset, -p.y_offset)
        sp = SVGPathPen(gs, ntos=lambda v: str(int(round(v))))
        gs[n].draw(TransformPen(sp, t))
        e = font.get_glyph_extents(i.codepoint)
        out.append(dict(n=n, mark=n in MARKS, d=sp.getCommands(), t=t,
                        x0=x + p.x_offset + e.x_bearing, y0=-p.y_offset - e.y_bearing))
        x += p.x_advance
    return out, x


def spline(pts, step=22):
    """Catmull-Rom through the points, resampled at an even step."""
    P = np.array(pts, float)
    if len(P) == 2:
        q = P
    else:
        E = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
        q = []
        for i in range(1, len(E) - 2):
            for t in np.linspace(0, 1, 24, endpoint=False):
                a, b, c, d = E[i - 1:i + 3]
                q.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
        q = np.array(q + [P[-1]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    n = max(3, int(s[-1] / step))
    u = np.linspace(0, s[-1], n)
    return np.c_[np.interp(u, s, q[:, 0]), np.interp(u, s, q[:, 1])]


S = 0.125  # raster scale used to measure how wide the ink is around the pen


def raster(glyphs):
    W, H, ox, oy = 420, 440, 40, 285
    acc = np.zeros((H, W), bool)
    for g in glyphs:
        rec = DecomposingRecordingPen(gs); gs[g['n']].draw(TransformPen(rec, g['t']))
        polys, cur = [], None
        for op, a in rec.value:
            if op == 'moveTo': cur = [a[0]]
            elif op == 'lineTo': cur.append(a[0])
            elif op == 'curveTo':
                p0 = cur[-1]
                for t in np.linspace(.1, 1, 10):
                    cur.append(tuple((1-t)**3*np.array(p0)+3*(1-t)**2*t*np.array(a[0])+3*(1-t)*t*t*np.array(a[1])+t**3*np.array(a[2])))
            elif op == 'qCurveTo':
                pts = list(a); p0 = cur[-1]
                for k in range(len(pts) - 1):
                    c = np.array(pts[k]); e = np.array(pts[k + 1]) if k == len(pts) - 2 else (c + np.array(pts[k + 1])) / 2
                    for t in np.linspace(.125, 1, 8):
                        cur.append(tuple((1-t)**2*np.array(p0)+2*(1-t)*t*c+t*t*e))
                    p0 = e
            elif op in ('closePath', 'endPath'): polys.append(cur)
        m = np.zeros((H, W), bool)
        for p in polys:
            im = Image.new('1', (W, H)); ImageDraw.Draw(im).polygon([(x*S+ox, y*S+oy) for x, y in p], fill=1)
            m ^= np.asarray(im)
        acc |= m
    ys, xs = np.nonzero(acc)
    return np.c_[(xs - ox + .5) / S, (ys - oy + .5) / S]


def widths(strokes, px):
    """Give every step of the pen the width that covers the ink nearest to it."""
    allp = np.vstack(strokes)
    r = np.zeros(len(allp))
    near = np.empty(len(px), int); dist = np.empty(len(px))
    for i in range(0, len(px), 2000):
        d = np.hypot(px[i:i+2000, None, 0] - allp[None, :, 0], px[i:i+2000, None, 1] - allp[None, :, 1])
        near[i:i+2000] = d.argmin(1); dist[i:i+2000] = d.min(1)
    np.maximum.at(r, near, dist)
    out, k = [], 0
    for s in strokes:
        w = r[k:k+len(s)]; k += len(s)
        w = np.maximum(w, gaussian_filter1d(w, 1.5)) + 14
        out.append([v for (x, y), q in zip(s, w) for v in (int(round(x)), int(round(y)), int(round(2 * q)))])
    return out, dist.max()


out = []
for text, pen in zip(words, PEN):
    glyphs, adv = shape(text)
    base = [g for g in glyphs if not g['mark']]
    marks = [g for g in glyphs if g['mark']]
    ink, worst = widths([spline(p) for p in pen], raster(base))
    ms = []
    for g in sorted(marks, key=lambda g: -g['x0']):
        st, _ = widths([spline([(x + g['x0'], y + g['y0']) for x, y in p]) for p in MPEN[g['n']]], raster([g]))
        ms.append(dict(d=g['d'], s=st))
    out.append(dict(text=text, adv=int(adv), base=''.join(g['d'] for g in base), marks=ms, pen=ink))
    print(ascii(text), adv, 'steps', sum(len(s) // 3 for s in ink), 'furthest ink', int(worst))
p = ROOT / 'welcome/ayah.json'
p.write_text(json.dumps(out, separators=(',', ':'), ensure_ascii=False))
print(p.stat().st_size)


# Surah names, basmala and the single letters this ayah needs, as outlines, so the
# page does not have to download two whole fonts for a handful of shapes.
import re, unicodedata
def outline(fnt, glyphset, text):
    b = hb.Buffer(); b.add_str(text); b.guess_segment_properties(); hb.shape(fnt, b)
    x, d, bx = 0, '', []
    for i, p in zip(b.glyph_infos, b.glyph_positions):
        n = fnt.glyph_to_string(i.codepoint)
        sp = SVGPathPen(glyphset, ntos=lambda v: str(int(round(v))))
        glyphset[n].draw(TransformPen(sp, (1, 0, 0, -1, x + p.x_offset, -p.y_offset)))
        e = fnt.get_glyph_extents(i.codepoint)
        if e.width:
            bx.append((x + p.x_offset + e.x_bearing, -p.y_offset - e.y_bearing, x + p.x_offset + e.x_bearing + e.width, -p.y_offset - e.y_bearing - e.height))
        d += sp.getCommands(); x += p.x_advance
    b = np.array(bx)
    x0, y0, x1, y1 = b[:, 0].min(), b[:, 1].min(), b[:, 2].max(), b[:, 3].max()
    return dict(text=text, d=d, box=[int(x0), int(y0), int(x1 - x0), int(y1 - y0)])

nf = TTFont(ROOT / 'public/fonts/quran/surah-names/v1/sura_names.woff2'); nf.flavor = None
nb = io.BytesIO(); nf.save(nb); nfont = hb.Font(hb.Face(hb.Blob(nb.getvalue()))); ngs = nf.getGlyphSet()
basmala = re.search(r"BASMALA_HAFS = '([^']+)'", (ROOT / 'src/data/index.ts').read_text()).group(1)
letters = []
for w in words:
    for ch in unicodedata.normalize('NFC', w):
        ch = '\u0627' if ch == '\u0671' else ch
        if unicodedata.category(ch) == 'Lo' and ch not in letters: letters.append(ch)
shapes = dict(names={str(n): outline(nfont, ngs, f'{n:03d}') for n in range(109, 115)},
              basmala=outline(font, gs, basmala),
              letters=[outline(font, gs, c) for c in letters])
q = ROOT / 'welcome/shapes.json'
q.write_text(json.dumps(shapes, separators=(',', ':'), ensure_ascii=False))
print(q.stat().st_size, ascii(letters))
