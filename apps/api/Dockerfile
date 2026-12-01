# API de OmniDesk. Se construye desde la RAÍZ del monorepo:
#   docker build -f apps/api/Dockerfile .
# La misma imagen sirve para la API y para el job de migraciones (docker-compose.yml).
FROM node:22-slim

WORKDIR /app

# Solo los manifiestos primero, para aprovechar la caché de capas.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

# Solo el workspace de la API. --include=dev: tsc para compilar y tsx para los scripts de migración.
RUN npm ci --workspace apps/api --include-workspace-root --ignore-scripts --include=dev

COPY apps/api apps/api
RUN npm run build:api

ENV PORT=3000
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/api/dist/server.js"]
