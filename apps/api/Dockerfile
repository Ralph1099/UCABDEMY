# API y trabajador de segundo plano: la misma imagen con distinto comando.
# Se construye desde la raíz del proyecto (ver docker-compose.prod.yml).
FROM node:22-bookworm-slim
WORKDIR /app
# Sin esto se descargan las bibliotecas para GPU, que no se usan.
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev -w apps/api \
  && rm -rf node_modules/onnxruntime-node/bin/*/win32 node_modules/onnxruntime-node/bin/*/darwin \
  && npm cache clean --force
COPY apps/api apps/api

WORKDIR /app/apps/api
RUN mkdir -p modelos temporal && chown node:node modelos temporal
ENV NODE_ENV=production
USER node
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/servidor.ts"]
