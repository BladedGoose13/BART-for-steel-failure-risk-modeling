#!/usr/bin/env python3
"""Quita el fondo blanco exterior de assets/ternium-logo.png (conectado al borde) y lo guarda como PNG RGBA.
No recolorea ni deforma: el blanco interior (texto y símbolo) se conserva; el borde se suaviza con alfa.
Uso: python3 tools/logo_transparente.py entrada.png salida.png"""
import sys
from collections import deque
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA'); w, h = im.size; px = im.load()
lum = lambda p: (p[0] + p[1] + p[2]) / 3
# El símbolo (montaña) es blanco y toca el borde de su caja: se protege el rectángulo de la caja izquierda para que no se vacíe.
CAJA = (13, 13, 190, 209)   # x0, y0, x1, y1 de la caja del símbolo en el PNG de 642×223
en_caja = lambda x, y: CAJA[0] <= x <= CAJA[2] and CAJA[1] <= y <= CAJA[3]
fondo = [[False] * w for _ in range(h)]; q = deque()
for x in range(w):
    for y in (0, h - 1): q.append((x, y))
for y in range(h):
    for x in (0, w - 1): q.append((x, y))
while q:
    x, y = q.popleft()
    if not (0 <= x < w and 0 <= y < h) or fondo[y][x] or lum(px[x, y]) < 200 or en_caja(x, y): continue
    fondo[y][x] = True
    q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
OSC = (35, 31, 32)
out = Image.new('RGBA', (w, h), (0, 0, 0, 0)); po = out.load()
for y in range(h):
    for x in range(w):
        if fondo[y][x]: continue
        vec = any(0 <= x + dx < w and 0 <= y + dy < h and fondo[y + dy][x + dx] for dx in (-2, -1, 0, 1, 2) for dy in (-2, -1, 0, 1, 2))
        l = lum(px[x, y])
        if vec and 40 < l < 245 and not (en_caja(x, y) and l >= 245):   # borde suavizado junto al fondo: era mezcla de oscuro y blanco
            po[x, y] = (*OSC, max(0, min(255, round((255 - l) / (255 - 33) * 255))))
        else:
            po[x, y] = px[x, y]
out.save(dst, optimize=True)
print(w, h, 'ok')

# Segunda pasada: quita también la caja oscura (el logo para fondos oscuros es solo blanco: símbolo y texto).
# Cada píxel pasa a blanco con alfa según su luminosidad (oscuro → transparente, blanco → opaco), lo que conserva el suavizado.
im = Image.open(dst).convert('RGBA'); px = im.load()
for y in range(h):
    for x in range(w):
        r, g, b, a = px[x, y]
        if a == 0: continue
        l = (r + g + b) / 3
        px[x, y] = (255, 255, 255, round(a * max(0, min(1, (l - 35) / (255 - 35)))))
im.save(dst, optimize=True)
print('caja oscura quitada')
