"""Builds the ornament SVGs and ornament.css for the mockups. Run: python3 design/prototype/make.py
Every ornament is a one-colour SVG used as a CSS mask, so CSS colours it per theme (--orn, --orn-soft).
The two margin vines are drawn in two colours, so they are two masks each (stem+leaves, blossoms)."""
import math, os, urllib.parse
HERE = os.path.dirname(os.path.abspath(__file__))
SVG = os.path.join(HERE, 'svg')

def svg(vb, body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">{body}</svg>'

LEAF = 'M0 0 C3 -4.2 9 -4.2 12 0 C9 4.2 3 4.2 0 0Z'
def leaf(x, y, a, s=1.0):
    return f'<path d="{LEAF}" fill="#000" stroke="none" transform="translate({x} {y}) rotate({a}) scale({s})"/>'
def petal4(cx, cy, r):
    p = f'M{cx} {cy-r} Q{cx+r*0.35} {cy-r*0.45} {cx} {cy} Q{cx-r*0.35} {cy-r*0.45} {cx} {cy-r}Z'
    return ''.join(f'<path d="{p}" fill="#000" stroke="none" transform="rotate({a} {cx} {cy})"/>' for a in (0, 90, 180, 270))

# --- Corner flourish (top-left; others are mirrors) -------------------------------------------------------------
corner_body = (
    '<defs><linearGradient id="h" x2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>'
    '<linearGradient id="v" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>'
    # fine double frame lines fading out along the edges
    '<rect x="24" y="4.8" width="92" height="1.6" fill="url(#h)" stroke="none"/>'
    '<rect x="4.8" y="24" width="1.6" height="92" fill="url(#v)" stroke="none"/>'
    # main scrolls along the top and the left, each ending in a curl
    '<path stroke-width="3.2" d="M20 14 C34 8 44 22 58 16 C68 12 74 6 84 10 C92 13 92 22 85 23 C80 24 78 19 82 17"/>'
    '<path stroke-width="3.2" d="M14 20 C8 34 22 44 16 58 C12 68 6 74 10 84 C13 92 22 92 23 85 C24 80 19 78 17 82"/>'
    # tendril into the corner of the page
    '<path stroke-width="2.2" d="M19 19 C25 29 34 35 44 33 C50 31 49 24 44 25 C41 26 42 29 44 29"/>'
    + leaf(34, 15, -55, 1.45) + leaf(57, 16, 28, 1.3) + leaf(70, 9, -30, 1.05)
    + leaf(15, 34, 145, 1.45) + leaf(16, 57, 62, 1.3) + leaf(9, 70, 120, 1.05)
    + leaf(29, 31, 35, 1.1)
    + '<circle cx="49" cy="23" r="2.4" fill="#000" stroke="none"/><circle cx="23" cy="49" r="2.4" fill="#000" stroke="none"/>'
    + '<circle cx="92" cy="9" r="1.1" fill="#000" stroke="none"/><circle cx="9" cy="92" r="1.1" fill="#000" stroke="none"/>'
    + petal4(13, 13, 9) + '<circle cx="13" cy="13" r="2.6" fill="#000" stroke="none"/>'
)
def mirrored(body, w, h, fx, fy):
    sx, sy = (-1 if fx else 1), (-1 if fy else 1)
    tx, ty = (w if fx else 0), (h if fy else 0)
    return f'<g transform="translate({tx} {ty}) scale({sx} {sy})">{body}</g>'

files = {}
for name, fx, fy in (('tl', 0, 0), ('tr', 1, 0), ('bl', 0, 1), ('br', 1, 1)):
    files[f'corner-{name}.svg'] = svg('0 0 120 120', mirrored(corner_body, 120, 120, fx, fy))

# --- Fleuron for the middle of rules ----------------------------------------------------------------------------
fl = ('<path stroke-width="2" d="M31 10 C27 3 18 3 16 9 C15 13 19 15 21 12"/>'
      '<path stroke-width="2" d="M49 10 C53 3 62 3 64 9 C65 13 61 15 59 12"/>'
      '<path stroke-width="1" d="M31 10 C26 15 20 16 14 13"/><path stroke-width="1" d="M49 10 C54 15 60 16 66 13"/>'
      + petal4(40, 10, 8.5) + '<circle cx="40" cy="10" r="1.8" fill="#000" stroke="none"/>'
      + leaf(25, 15, 160, 0.55) + leaf(55, 15, 20, 0.55)
      + '<circle cx="8" cy="12.5" r="1" fill="#000" stroke="none"/><circle cx="72" cy="12.5" r="1" fill="#000" stroke="none"/>')
files['fleuron.svg'] = svg('0 0 80 20', fl)

# --- Sprig (title, "+ Instrument") ------------------------------------------------------------------------------
files['sprig.svg'] = svg('0 0 40 20', '<path stroke-width="1.3" d="M2 15 C12 13 22 11 36 6"/>'
    + leaf(11, 13.4, -65, 0.62) + leaf(15, 12.6, 35, 0.62) + leaf(22, 10.8, -60, 0.6) + leaf(26, 9.6, 30, 0.55)
    + '<circle cx="37" cy="5.5" r="1.6" fill="#000" stroke="none"/>')

# --- Ivy leaf (hedera), for instrument swatches and side tabs -----------------------------------------------------
files['ivy.svg'] = svg('0 0 20 20', '<path fill="#000" stroke="none" d="M10 18.5 C6.5 14.5 1 12.5 1.6 7.3 C2.2 3.4 6.6 2.6 10 6 C13.4 2.6 17.8 3.4 18.4 7.3 C19 12.5 13.5 14.5 10 18.5Z"/>')

# --- Swash under the active window tab --------------------------------------------------------------------------
files['swash.svg'] = svg('0 0 100 12', '<path stroke-width="1.3" d="M3 7 C18 2 32 10 44 6.5"/><path stroke-width="1.3" d="M97 7 C82 2 68 10 56 6.5"/>'
    + petal4(50, 6.5, 5) + '<circle cx="50" cy="6.5" r="1.2" fill="#000" stroke="none"/>')

# --- Curled end caps for the transport cartouche ----------------------------------------------------------------
cap = ('<path stroke-width="1.8" d="M16 20 C12 20 10 17 10.5 14.5 C11 12 14 11.5 15 13.5 C15.8 15 14.5 16.5 13.3 16"/>'
       '<path stroke-width="1.8" d="M16 20 C12 20 10 23 10.5 25.5 C11 28 14 28.5 15 26.5 C15.8 25 14.5 23.5 13.3 24"/>'
       + leaf(10, 20, 180, 0.8) + '<circle cx="1.6" cy="20" r="1.2" fill="#000" stroke="none"/>')
files['cap-l.svg'] = svg('0 0 16 40', cap)
files['cap-r.svg'] = svg('0 0 16 40', mirrored(cap, 16, 40, 1, 0))

# --- Small lozenge between toolbar groups -----------------------------------------------------------------------
files['lozenge.svg'] = svg('0 0 10 30', '<path fill="#000" stroke="none" d="M5 10 L8 15 L5 20 L2 15Z"/>'
    '<circle cx="5" cy="5" r="1" fill="#000" stroke="none"/><circle cx="5" cy="25" r="1" fill="#000" stroke="none"/>')

# --- Margin vine: climbs from the bottom of a gutter, tapering, with blossoms near the top ------------------------
def vine(seed_flip=False):
    W, H = 70, 520
    pts = []
    for i in range(0, 61):
        t = i / 60
        y = H - 6 - t * (H - 90)
        x = 30 + 9 * math.sin(t * 7.2 + (1.4 if seed_flip else 0)) * (1 - 0.3 * t)
        pts.append((x, y, t))
    stem = ''
    for i in range(len(pts) - 1):
        (x0, y0, t), (x1, y1, _) = pts[i], pts[i + 1]
        stem += f'<path stroke-width="{3.6 - 2.4 * t:.2f}" d="M{x0:.1f} {y0:.1f} L{x1:.1f} {y1:.1f}"/>'
    leaves = blossoms = ''
    for k, i in enumerate(range(4, 58, 5)):
        x, y, t = pts[i]
        side = -1 if k % 2 else 1
        a = (-30 if side > 0 else -150) + 10 * math.sin(k)
        s = 1.9 - 0.9 * t
        leaves += leaf(x, y, a, s)
        # small curling tendril on every third leaf
        if k % 3 == 1:
            leaves += f'<path stroke-width="0.9" d="M{x:.1f} {y:.1f} c{side*6} -3 {side*9} -10 {side*5} -13 c-2 -1.5 -4 1 -2 2.5"/>'
    # Hanging clusters (wisteria / lilac): beads that shrink as they drop from a short stalk.
    for (i, side, n) in ((59, 1, 7), (54, -1, 6), (48, 1, 5), (42, -1, 4)):
        x, y, t = pts[i]
        bx, by = x + side * 9, y + 2
        stem += f'<path stroke-width="1" d="M{x:.1f} {y:.1f} Q{x + side*6:.1f} {y-3:.1f} {bx:.1f} {by:.1f}"/>'
        for j in range(n):
            r = 3.1 - j * 0.32
            off = (1.6 if j % 2 else -1.6)
            blossoms += f'<circle cx="{bx + off:.1f}" cy="{by + 3 + j*4.6:.1f}" r="{r:.2f}" fill="#000" stroke="none"/>'
    return svg(f'0 0 {W} {H}', stem + leaves), svg(f'0 0 {W} {H}', blossoms)
files['vine-l.svg'], files['vine-l-bloom.svg'] = vine(False)
files['vine-r.svg'], files['vine-r-bloom.svg'] = vine(True)

# Full-colour vines per theme: stem and leaves in the theme's --orn, blossoms in --orn-soft (keep in step with the CSS).
INKS = {'light': ('#4f6b7d', '#8f7fb8'), 'papyrus': ('#6f7d4e', '#c27a5a'), 'dark': ('#c2a35e', '#b98e93'),
        'rosesmoke': ('#93a874', '#d48aa9'), 'inkmoon': ('#9aaac3', '#c8695d'), 'heathermist': ('#85769a', '#c99db2'),
        'jade': ('#5a785c', '#d08a97'), 'mossbrook': ('#677d4c', '#8d82c4'),
        'charcoal': ('#a6a6a6', '#cfcfcf'), 'silverpoint': ('#6e6e6e', '#a0a0a0')}
for side in ('l', 'r'):
    base, bloom = files[f'vine-{side}.svg'], files[f'vine-{side}-bloom.svg']
    inner = lambda x: x[x.index('>') + 1:x.rindex('</svg>')]
    for theme, (orn, soft) in INKS.items():
        a = inner(base).replace('fill="#000"', f'fill="{orn}"')
        b = inner(bloom).replace('fill="#000"', f'fill="{soft}"')
        files[f'vine-{side}-{theme}.svg'] = base[:base.index('>') + 1].replace('stroke="#000"', f'stroke="{orn}"') + a + b + '</svg>'

for n, s in files.items():
    open(os.path.join(SVG, n), 'w').write(s)
# The app's copies (only the ones it uses): src/assets/art. Keep them in step when an ornament changes.
APP = os.path.join(HERE, '..', '..', 'src', 'assets', 'art')
for n, s in files.items():
    if os.path.exists(os.path.join(APP, n)) or n.startswith('vine-') and n[7:-4] in INKS:
        open(os.path.join(APP, n), 'w').write(s)

def uri(n):
    return 'url("data:image/svg+xml,' + urllib.parse.quote(files[n], safe=' =:/,;-') + '")'

css = open(os.path.join(HERE, 'ornament.src.css')).read()
for n in files:
    css = css.replace(f'svg({n})', uri(n))
open(os.path.join(HERE, 'ornament.css'), 'w').write(css)
print('wrote', len(files), 'svgs and ornament.css', len(css) // 1024, 'KB')
