#!/usr/bin/env python3
"""Gera os ícones da Hélice a partir da arte em build/icon-source.png (1024x1024):
três hélices entrelaçadas (azul, roxa, lavanda) em volta de um >_, num círculo escuro.

- Cada modo acende a sua hélice: Online = as três; Ausente = a azul; Por perto = a lavanda.
- Vigia desligada: >_ lavanda. Vigia ligada ("brasa"): o >_ vira a fonte de luz âmbar, enche o
  centro e ilumina as hélices por dentro.
- App (.png, .ico, .icns), quadros da bandeja (trayFrames.ts) e camadas do logo (logoLayers.ts).
  Nos tamanhos pequenos o centro e o >_ são maiores, senão viram um ponto.
Precisa de Pillow, numpy e opencv. Uso: python3 scripts/make-icons.py"""
import base64, io, os
import cv2
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N = 1024
MID = N / 2 - 0.5
CX, CY = 537, 508  # centro do entrelaçado na arte (vira o centro do círculo e o eixo do giro)
K = 0.94  # as hélices não encostam na borda do círculo
TONES = {'online': ('blue', 'purple', 'lavender'), 'away': ('blue',), 'perto': ('lavender',)}
TILE, AMBER, HOT = np.array([17, 19, 28.]), np.array([242, 181, 58.]), np.array([255, 236, 178.])

src = np.array(Image.open(os.path.join(ROOT, 'build', 'icon-source.png')).convert('RGB')).astype(np.float32)
mx, mn = src.max(2), src.min(2)

# ---- Hélices: o que é claro e tem cor (o fundo e a sombra são escuros; o branco de fora não tem cor)
raw = ((mx > 88) & (mx - mn > 22)).astype(np.uint8)
_, lab, st, _ = cv2.connectedComponentsWithStats(raw)
body = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
body = cv2.morphologyEx(body, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
soft = cv2.GaussianBlur(body.astype(np.float32), (0, 0), 2.0)  # contorno liso
ring_alpha = np.clip((soft - 0.5) * 3.2 + 0.4, 0, 1)
# As beiradas da arte já vêm misturadas com o fundo: usa a cor de 4px para dentro
inner = cv2.erode(body, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
_, near = cv2.distanceTransformWithLabels(1 - inner, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
iy, ix = np.where(inner > 0)
order = np.zeros(near.max() + 1, int)
order[near[iy, ix]] = np.arange(len(iy))
pick = order[near]
art = np.where((inner > 0)[..., None], src, src[iy[pick], ix[pick]])

# De qual hélice é cada pixel: azul pela matiz; roxa e lavanda pela saturação
hsv = cv2.cvtColor((art / 255).astype(np.float32), cv2.COLOR_RGB2HSV)
hue, sat = cv2.GaussianBlur(hsv[..., 0], (0, 0), 1.2), cv2.GaussianBlur(hsv[..., 1], (0, 0), 1.2)
group = cv2.medianBlur(np.where(hue < 238, 0, np.where(sat > 0.455, 1, 2)).astype(np.uint8), 9)
dist = []
for k in range(3):  # só o pedaço grande de cada uma; os farelos das bordas vão para a vizinha
    m = ((group == k) & (ring_alpha > 0)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    big = np.isin(lab, [i for i in range(1, n) if st[i, 4] > 4000])
    dist.append(cv2.distanceTransform((~big).astype(np.uint8), cv2.DIST_L2, 5))
group = np.argmin(np.stack(dist), 0)
weight = {n: cv2.GaussianBlur((group == k).astype(np.float32), (0, 0), 1.0) for k, n in enumerate(('blue', 'purple', 'lavender'))}


def tone_rgb(tone):
    """As hélices que não são do modo viram cinza, mantendo o volume"""
    lit = sum(weight[n] for n in TONES[tone])[..., None]
    gray = 34 + (art @ np.array([0.3, 0.59, 0.11], np.float32))[..., None] * 0.42
    return art * lit + np.concatenate([gray, gray, gray * 1.08], 2) * (1 - lit)


# ---- Peças
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
R = np.hypot(xx - MID, yy - MID)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def place(img, angle):
    m = cv2.getRotationMatrix2D((CX, CY), -angle, K)
    m[0, 2] += MID - CX
    m[1, 2] += MID - CY
    return cv2.warpAffine(img.astype(np.float32), m, (N, N), flags=cv2.INTER_CUBIC)


def symbol(small):
    k, w, s = (1.28, 40, 4) if small else (1, 27, 4)
    m = np.zeros((N * s, N * s), np.uint8)
    q = lambda x, y: (int((MID + x * k) * s), int((MID + y * k) * s))
    for a, b in (((-62, -50), (-10, 0)), ((-10, 0), (-62, 50)), ((10, 50), (66, 50))):
        cv2.line(m, q(*a), q(*b), 255, w * s, cv2.LINE_AA)
    return cv2.resize(m, (N, N), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def blur(m, s):
    d = cv2.resize(m, (N // 4, N // 4), interpolation=cv2.INTER_AREA)
    return cv2.resize(cv2.GaussianBlur(d, (0, 0), s / 4), (N, N), interpolation=cv2.INTER_CUBIC)


def screen(a, c, w):
    return a + (255 - a) * (c / 255) * np.clip(w, 0, 1)[..., None]


def over(a, c, w):
    return a * (1 - w[..., None]) + c * w[..., None]


def core(watch, small):
    """O miolo com o >_ e a luz dele: (cor, opacidade), para pôr por cima das hélices"""
    r = 128 * (1.2 if small else 1)
    s = symbol(small)
    hole = 1 - step(r - 1.2, r + 1.2, R)
    out = np.clip(R - r, 0, None)
    if not watch:
        c = over(np.broadcast_to(np.array([15, 16, 24.]), (N, N, 3)), np.array([190, 172, 240.]), s)
        shade = 0.28 * np.exp(-out / 16) * (R < r + 90)
        return c * hole[..., None], hole + shade * (1 - hole)
    t = np.clip(R / r, 0, 1)[..., None]
    c = (np.array([226, 142, 30.]) * (1 - t) + np.array([170, 96, 16.]) * t) if small else (np.array([196, 120, 22.]) * (1 - t) + np.array([92, 48, 8.]) * t)
    for col, sig, w in ((AMBER, 26, 1.5), (AMBER, 11, 1.1), (HOT, 5, 0.7)):
        c = screen(c, col, blur(s, sig) * w)
    c = over(c, np.array([255, 248, 224.]), s)
    # luz nas paredes de dentro das hélices: âmbar com um fio quente rente ao centro
    rim = 0.68 * np.exp(-out / 7)
    glow = 0.72 * np.exp(-out / 34) * (1 - step(150, 230, out))
    a = rim + glow * (1 - rim)
    lit = (np.broadcast_to(HOT, c.shape) * rim[..., None] + AMBER * (glow * (1 - rim))[..., None]) / np.maximum(a, 1e-4)[..., None]
    alpha = hole + a * (1 - hole)
    rgb = (c * hole[..., None] + lit * (a * (1 - hole))[..., None]) / np.maximum(alpha, 1e-4)[..., None]
    return rgb * alpha[..., None], alpha


CORES = {(w, s): core(w, s) for w in (False, True) for s in (False, True)}
RGB = {t: tone_rgb(t) for t in TONES}
circle = 1 - step(507, 509, R)


def tile_rgb(watch, small):
    out = np.broadcast_to(TILE, (N, N, 3)).copy()
    if watch:
        r = 128 * (1.2 if small else 1)
        out = screen(out, AMBER, (0.62 if small else 0.5) * np.exp(-(np.clip(R - r, 0, None) / 150) ** 1.25))
    return out


def image(rgb, alpha):
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), np.clip(alpha, 0, 1) * 255]).astype(np.uint8), 'RGBA')


def render(tone='online', watch=False, angle=0, small=False):
    al = np.clip(place(ring_alpha, angle), 0, 1)
    out = tile_rgb(watch, small) * (1 - 0.45 * blur(al, 16) * (1 - al))[..., None]
    out = over(out, np.clip(place(RGB[tone], angle), 0, 255), al)
    c, a = CORES[watch, small]
    return image(out * (1 - a[..., None]) + c, circle)


def size(img, s):
    return img.resize((s, s), Image.LANCZOS)


def data_url(img):
    buf = io.BytesIO()
    img.save(buf, 'PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


# ---- App (a Vigia não muda o ícone instalado: ele é fixo no sistema)
big, tiny = render(), render(small=True)
pick_size = lambda s: size(tiny if s <= 48 else big, s)
icons = os.path.join(ROOT, 'build', 'icons')
os.makedirs(icons, exist_ok=True)
for s in [16, 32, 48, 64, 128, 256, 512, 1024]:
    pick_size(s).save(os.path.join(icons, f'{s}x{s}.png'))
size(big, 512).save(os.path.join(ROOT, 'build', 'icon.png'))
ico = [16, 32, 48, 64, 128, 256]
pick_size(256).save(os.path.join(ROOT, 'build', 'icon.ico'), sizes=[(s, s) for s in ico], append_images=[pick_size(s) for s in ico[:-1]])
# Mac: margem em volta, como pede a grade da Apple
mac = Image.new('RGBA', (N, N), (0, 0, 0, 0))
mac.alpha_composite(size(big, 864), (80, 80))
mac.save(os.path.join(ROOT, 'build', 'icon.icns'))

# ---- Bandeja: 12 quadros do giro por modo, com e sem Vigia
ts = ['// Gerado por scripts/make-icons.py: quadros da hélice na bandeja (64px). Não edite à mão.',
      "export type TrayTone = 'online' | 'away' | 'perto' | 'online-vigia' | 'away-vigia' | 'perto-vigia'",
      'export const TRAY_FRAMES: Record<TrayTone, string[]> = {']
for tone in TONES:
    for watch in (False, True):
        ts.append(f"  '{tone}{'-vigia' if watch else ''}': [")
        ts += [f"    '{data_url(size(render(tone, watch, k * 30, True), 64))}'," for k in range(12)]
        ts.append('  ],')
ts.append('}')
open(os.path.join(ROOT, 'src', 'main', 'trayFrames.ts'), 'w').write('\n'.join(ts) + '\n')

# ---- Logo do app (React), 192px: fundo, hélices de cada modo (giram) e o centro (parado)
layer = lambda img: data_url(size(img, 192))
lg = ['// Gerado por scripts/make-icons.py: camadas do logo da Hélice. Não edite à mão.',
      "export const LOGO_RINGS: Record<'online' | 'away' | 'perto', string> = {"]
for tone in TONES:
    lg.append(f"  {tone}: '{layer(image(place(RGB[tone], 0), place(ring_alpha, 0)))}',")
lg.append('}')
lg.append(f"export const LOGO_TILE = '{layer(image(tile_rgb(False, True), circle))}'")
for name, watch in (('OFF', False), ('ON', True)):
    c, a = CORES[watch, True]
    lg.append(f"export const LOGO_CORE_{name} = '{layer(image(c / np.maximum(a, 1e-3)[..., None], a))}'")
open(os.path.join(ROOT, 'src', 'renderer', 'src', 'components', 'logoLayers.ts'), 'w').write('\n'.join(lg) + '\n')

# Prévia para conferir
os.makedirs('/tmp/ic', exist_ok=True)
prev = Image.new('RGBA', (1240, 640), (236, 239, 243, 255))
prev.alpha_composite(size(big, 400), (10, 10))
prev.alpha_composite(size(render(watch=True), 400), (420, 10))
for i, t in enumerate(TONES):
    for j, w in enumerate((False, True)):
        prev.alpha_composite(size(render(t, w, 60 * i, True), 128), (840 + j * 140, 10 + i * 135))
for i, s in enumerate([16, 24, 32, 48, 64]):
    prev.alpha_composite(pick_size(s), (10 + i * 80, 430))
    prev.alpha_composite(size(render(watch=True, small=True), s), (430 + i * 80, 430))
# como o app monta em camadas
ls = {}
exec('\n'.join(l.replace('export const ', '').replace(": Record<'online' | 'away' | 'perto', string>", '').replace('  online:', "  'online':").replace('  away:', "  'away':").replace('  perto:', "  'perto':") for l in lg[1:]), ls)
dec = lambda u: Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))).convert('RGBA')
for i, (t, w) in enumerate((t, w) for t in TONES for w in ('OFF', 'ON')):
    im = dec(ls['LOGO_TILE'])
    im.alpha_composite(dec(ls['LOGO_RINGS'][t]))
    im.alpha_composite(dec(ls['LOGO_CORE_' + w]))
    prev.alpha_composite(size(im, 110), (10 + i * 125, 515))
prev.save('/tmp/ic/preview-final.png')
big.crop((560, 400, 900, 960)).resize((510, 840), Image.LANCZOS).save('/tmp/ic/edge.png')
print('ok')
