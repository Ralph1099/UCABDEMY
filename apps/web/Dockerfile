# Interfaz web. Se construye desde la raíz del proyecto (ver docker-compose.prod.yml).
FROM node:22-bookworm-slim AS construir
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/web --include-workspace-root
COPY apps/web apps/web
# Dirección de la API dentro de la red de contenedores. Queda fija al compilar.
ARG API_INTERNA=http://api:4000
RUN SALIDA_DOCKER=1 API_INTERNA=$API_INTERNA npm run compilar -w apps/web

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3100 HOSTNAME=0.0.0.0
COPY --from=construir --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=construir --chown=node:node /app/apps/web/.next/static apps/web/.next/static
COPY --from=construir --chown=node:node /app/apps/web/public apps/web/public
USER node
EXPOSE 3100
CMD ["node", "apps/web/server.js"]
