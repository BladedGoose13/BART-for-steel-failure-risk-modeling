# Imagen del gateway de solo lectura. Contexto de build: la RAÍZ del repo (docker compose lo indica).
# Copia solo lo que el gateway importa de fuera de gateway/: el motor y el modelo (src/) y config/ (mapeo de tags).
FROM node:22-alpine

ENV NODE_ENV=production \
    GATEWAY_HOST=0.0.0.0 \
    GATEWAY_PORT=8787 \
    GATEWAY_INGESTA_PORT=8788

# Estructura dentro de la imagen: /app/gateway (este paquete), /app/src (motor simulado), /app/config (tags).
# Así los imports relativos ../../../src y ../../../config de gateway/src/conectores siguen siendo válidos.
WORKDIR /app/gateway
COPY gateway/package.json gateway/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

WORKDIR /app
COPY src/engine.js src/furnace.js src/model.js src/campovivo.js src/ventilador.js ./src/
COPY config ./config
COPY gateway/src ./gateway/src

WORKDIR /app/gateway
# Sin privilegios: el usuario "node" de la imagen oficial. El código queda de solo lectura para él.
USER node
EXPOSE 8787 8788
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD wget -qO- http://127.0.0.1:8787/salud || exit 1
CMD ["node", "src/index.js"]
