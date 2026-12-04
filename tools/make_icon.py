# 골프날씨 도트 아이콘 (32x32): python3 tools/make_icon.py site/icon.svg  -> PNG 크기별 그림은 브라우저로 렌더링
import math
N = 32
G = [[None] * N for _ in range(N)]
def put(x, y, c):
    if 0 <= x < N and 0 <= y < N: G[y][x] = c
def shape(pts, fill, outline=None):
    pts = set(pts)
    for x, y in pts: put(x, y, fill)
    if outline:
        for x, y in pts:
            for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                q = (x+dx, y+dy)
                if q not in pts: put(*q, outline)
def disc(cx, cy, r): return [(x, y) for y in range(N) for x in range(N) if (x-cx)**2 + (y-cy)**2 <= r*r]
def rect(x0, y0, x1, y1): return [(x, y) for y in range(y0, y1+1) for x in range(x0, x1+1)]
def tri(xl, xr, ytop, ybot):   # roof: apex at middle top
    out = []; h = ybot - ytop
    for y in range(ytop, ybot+1):
        k = (y - ytop) / max(h, 1); half = (xr - xl) / 2 * k; mid = (xl + xr) / 2
        out += [(x, y) for x in range(math.floor(mid - half), math.ceil(mid + half) + 1)]
    return out

def ell(cx, cy, rx, ry): return [(x, y) for y in range(N) for x in range(N) if ((x-cx)/rx)**2 + ((y-cy)/ry)**2 <= 1]
# sky
for y in range(N):
    for x in range(N): G[y][x] = "#a9dcff" if y < 7 else "#c3e7ff" if y < 13 else "#dcf2ff"
# smiling sun (top left)
cx, cy = 7.5, 7
shape(disc(cx, cy, 4.2), "#ffcf33", "#ef9f00")
for dx, dy in ((0,-7),(0,7),(-7,0),(7,0),(-5,-5),(5,5),(5,-5),(-5,5)): put(int(cx+dx), int(cy+dy), "#ffcf33")
for x, y in ((6,6),(9,6),(6,8),(7,9),(8,9),(9,8)): put(x, y, "#5a3a10")
put(5, 8, "#ff9a7a"); put(10, 8, "#ff9a7a")
# cloud (top right)
shape(disc(21, 7, 2.4) + disc(24.5, 5.6, 3) + disc(28, 7.3, 2.3) + rect(19, 7, 29, 9), "#ffffff", "#b4d6ee")
# far hill + fairway with mowing stripes
shape(ell(6, 21, 12, 6) + ell(27, 20, 10, 5), "#4fae4f", "#3d8f3f")
for y in range(19, N):
    for x in range(N):
        if y >= 20 or (x + y) % 1 == 0 and y == 19 and False: pass
for y in range(20, N):
    for x in range(N): G[y][x] = "#6cc24a" if ((x + y) // 4) % 2 == 0 else "#79cd56"
# bunker
shape(ell(5, 28, 4.5, 1.8), "#f6e3a1", "#d8b86a")
# putting green + hole
shape(ell(17, 23.5, 10, 3.6), "#a6e47f", "#56a83a")
put(17, 23, "#1f2a1a"); put(18, 23, "#1f2a1a")
# flag pole + flag
for y in range(9, 23): put(17, y, "#ffffff")
for y in range(14, 23): put(16, y, "#c9d2cc")
fl = [(18 + k, 9 + r) for r, w in enumerate([3, 5, 7, 5, 3]) for k in range(w)]
shape(fl, "#ff5c5c", "#c63b3b")
put(19, 10, "#ff8f8f"); put(20, 10, "#ff8f8f")
# golf ball
shape(disc(25, 26, 2.3), "#ffffff", "#8fa39a"); put(24, 25, "#d6e0db"); put(26, 26, "#d6e0db"); put(25, 27, "#d6e0db")
for x in (24, 25, 26): put(x, 29, "#4a9a35")
def svg(size=None):
    w = f' width="{size}" height="{size}"' if size else ""
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}"{w} shape-rendering="crispEdges"><clipPath id="r"><rect width="{N}" height="{N}" rx="7"/></clipPath><g clip-path="url(#r)">']
    for y in range(N):
        x = 0
        while x < N:
            c = G[y][x]; x1 = x
            while x1 + 1 < N and G[y][x1 + 1] == c: x1 += 1
            out.append(f'<rect x="{x}" y="{y}" width="{x1 - x + 1}" height="1" fill="{c}"/>'); x = x1 + 1
    out.append("</g></svg>"); return "".join(out)
import sys
open(sys.argv[1], "w").write(svg())
