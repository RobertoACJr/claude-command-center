#!/usr/bin/env python3
"""Gera os ícones da Hélice a partir da arte em build/icon-source.png (1024x1024):
três hélices cheias entrelaçadas (azul, roxa, lavanda) num quadrado escuro arredondado.

- App (.png de vários tamanhos, .ico e .icns do Mac): a arte com os cantos transparentes.
- Bandeja e logo do app: as hélices são separadas do fundo para girar sozinhas,
  e cada modo acende a sua cor: Online = as três; Ausente = a azul; Por perto = a lavanda.
  A Vigia ligada ganha um selo âmbar com um olhinho no canto (não é presença, então não tem hélice).
Precisa de Pillow, numpy e opencv. Uso: python3 scripts/make-icons.py"""
import base64, io, os
import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'build', 'icon-source.png')
TONES = {'online': ('blue', 'purple', 'lavender'), 'away': ('blue',), 'perto': ('lavender',)}
VIGIA_BADGE = (242, 181, 58, 255)
TILE_RGB = np.array([19, 20, 31], float)

src = np.array(Image.open(SRC).convert('RGB')).astype(float)
H, W = src.shape[:2]
mx, mn = src.max(2), src.min(2)

# ---- Fundo: a arte vem com branco fora do quadrado arredondado
outside = (mn > 128).astype(np.uint8)
_, lab = cv2.connectedComponents(outside)
corners = np.isin(lab, [v for v in {lab[0, 0], lab[0, -1], lab[-1, 0], lab[-1, -1]} if v])
near = cv2.dilate(corners.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
tile_alpha = np.where(near, np.clip((225 - mn) / (225 - 35), 0, 1), 1.0)
# as beiradas da imagem também têm um fio claro
edge = np.zeros((H, W), bool)
edge[:4], edge[-4:], edge[:, :4], edge[:, -4:] = True, True, True, True
tile_alpha = np.where(edge, np.clip((225 - mn) / (225 - 35), 0, 1), tile_alpha)

# ---- Hélices: o que tem cor (a sombra em volta é quase sem cor e fica no fundo)
ring_alpha = np.clip(((mx - mn) - 24) / 55, 0, 1) * (tile_alpha > 0.99)
solid = (ring_alpha > 0.5).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(solid)
body = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
body = cv2.morphologyEx(body, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
inner = cv2.erode(body, np.ones((7, 7), np.uint8)).astype(bool)
ring_alpha = np.where(inner, 1.0, ring_alpha * cv2.dilate(body, np.ones((5, 5), np.uint8)))

# De qual hélice é cada pixel: azul pela matiz; roxa e lavanda pela saturação
hsv = cv2.cvtColor((src / 255).astype(np.float32), cv2.COLOR_RGB2HSV)
hue, sat = cv2.GaussianBlur(hsv[..., 0], (0, 0), 1.2), cv2.GaussianBlur(hsv[..., 1], (0, 0), 1.2)
group = np.where(hue < 238, 0, np.where(sat > 0.455, 1, 2)).astype(np.uint8)
group = cv2.medianBlur(group, 9)


def largest(k):
    """Só o pedaço grande de cada hélice; os farelos das bordas vão para a vizinha"""
    m = ((group == k) & (ring_alpha > 0)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    return np.isin(lab, [i for i in range(1, n) if st[i, 4] > 4000])


seeds = np.zeros((H, W), np.int32)
for k in range(3):
    seeds[largest(k)] = k + 1
dist = np.stack([cv2.distanceTransform((seeds != k + 1).astype(np.uint8), cv2.DIST_L2, 5) for k in range(3)])
group = np.argmin(dist, 0)
NAMES = {'blue': 0, 'purple': 1, 'lavender': 2}
weight = {n: cv2.GaussianBlur((group == k).astype(np.float32), (0, 0), 1.0) for n, k in NAMES.items()}


def tone_rgb(tone):
    """As hélices que não são do modo viram cinza, mantendo o volume"""
    lit = sum(weight[n] for n in TONES[tone])[..., None]
    gray = (src @ np.array([0.3, 0.59, 0.11]))[..., None]
    gray = 34 + gray * 0.42
    return src * lit + np.concatenate([gray, gray, gray * 1.08], 2) * (1 - lit)


def rgba(rgb, alpha):
    a = np.dstack([np.clip(rgb, 0, 255), np.clip(alpha, 0, 1) * 255]).astype(np.uint8)
    return Image.fromarray(a, 'RGBA')


def data_url(img):
    buf = io.BytesIO()
    img.save(buf, 'PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


# ---- App
app_rgb = np.where((tile_alpha < 1)[..., None], TILE_RGB, src)
app = rgba(app_rgb, tile_alpha)
icons = os.path.join(ROOT, 'build', 'icons')
os.makedirs(icons, exist_ok=True)
for s in [16, 32, 48, 64, 128, 256, 512, 1024]:
    app.resize((s, s), Image.LANCZOS).save(os.path.join(icons, f'{s}x{s}.png'))
app.resize((512, 512), Image.LANCZOS).save(os.path.join(ROOT, 'build', 'icon.png'))
app.save(os.path.join(ROOT, 'build', 'icon.ico'), sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
# Mac (.icns): a grade da Apple deixa uma margem em volta (o ícone ocupa ~81% do quadro), senão ele fica maior que os outros no Dock
mac = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
small = app.resize((832, 832), Image.LANCZOS)
mac.paste(small, (96, 96), small)
mac.save(os.path.join(ROOT, 'build', 'icon.icns'))

# ---- Camadas: fundo (quadrado) e hélices (giram em volta do próprio centro)
tile = rgba(np.broadcast_to(TILE_RGB, src.shape).copy(), tile_alpha)
ys, xs = np.where(ring_alpha > 0.5)
DX, DY = 512 - round(xs.mean()), 512 - round(ys.mean())
reach = np.hypot(xs + DX - 512, ys + DY - 512).max()
SCALE = min(1.0, 478 / reach)  # girando, a ponta não pode sair do quadrado


def centered(img):
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.paste(img, (DX, DY))
    if SCALE < 1:
        k = round(1024 * SCALE)
        sm = out.resize((k, k), Image.LANCZOS)
        out = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
        out.paste(sm, ((1024 - k) // 2,) * 2)
    return out


rings = {t: centered(rgba(tone_rgb(t), ring_alpha)) for t in TONES}
print('ok deslocamento', (DX, DY), 'alcance', round(reach), 'escala', round(SCALE, 3))


def with_badge(img):
    d = ImageDraw.Draw(img)
    cx, cy, r = 818, 818, 178
    d.ellipse([cx - r - 26, cy - r - 26, cx + r + 26, cy + r + 26], fill=(19, 20, 31, 255))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=VIGIA_BADGE)
    d.ellipse([cx - 112, cy - 66, cx + 112, cy + 66], fill=(19, 20, 31, 255))
    d.ellipse([cx - 44, cy - 44, cx + 44, cy + 44], fill=VIGIA_BADGE)
    return img


def tray_frame(tone, angle, size=64, badge=False):
    base = tile.copy()
    base.alpha_composite(rings[tone].rotate(-angle, resample=Image.BICUBIC))
    if badge:
        base = with_badge(base)
    return base.resize((size, size), Image.LANCZOS)


ts = ['// Gerado por scripts/make-icons.py: quadros da hélice na bandeja (64px). Não edite à mão.',
      "export type TrayTone = 'online' | 'away' | 'perto' | 'online-vigia' | 'away-vigia' | 'perto-vigia'",
      'export const TRAY_FRAMES: Record<TrayTone, string[]> = {']
for tone in TONES:
    for badge in (False, True):
        ts.append(f"  '{tone}{'-vigia' if badge else ''}': [")
        ts += [f"    '{data_url(tray_frame(tone, k * 30, badge=badge))}'," for k in range(12)]
        ts.append('  ],')
ts.append('}')
open(os.path.join(ROOT, 'src', 'main', 'trayFrames.ts'), 'w').write('\n'.join(ts) + '\n')

# ---- Logo do app (React): hélices de cada modo e o fundo, 144px (nítido em telas 2x)
lg = ['// Gerado por scripts/make-icons.py: camadas do logo da Hélice. Não edite à mão.',
      "export const LOGO_RINGS: Record<'online' | 'away' | 'perto', string> = {"]
for tone in TONES:
    lg.append(f"  {tone}: '{data_url(rings[tone].resize((144, 144), Image.LANCZOS))}',")
lg.append('}')
lg.append(f"export const LOGO_TILE = '{data_url(tile.resize((144, 144), Image.LANCZOS))}'")
open(os.path.join(ROOT, 'src', 'renderer', 'src', 'components', 'logoLayers.ts'), 'w').write('\n'.join(lg) + '\n')

# Prévia para conferir
os.makedirs('/tmp/ic', exist_ok=True)
prev = Image.new('RGBA', (900, 420), (240, 240, 240, 255))
prev.alpha_composite(app.resize((256, 256), Image.LANCZOS), (10, 10))
for i, t in enumerate(TONES):
    for j, (ang, bd) in enumerate([(0, False), (60, False), (0, True)]):
        prev.alpha_composite(tray_frame(t, ang, 128, bd), (290 + i * 200, 10 + j * 135))
for i, s in enumerate([16, 24, 32, 48]):
    prev.alpha_composite(app.resize((s, s), Image.LANCZOS), (10 + i * 60, 290))
    prev.alpha_composite(tray_frame('online', 0, s, True), (10 + i * 60, 350))
prev.save('/tmp/ic/preview-final.png')
