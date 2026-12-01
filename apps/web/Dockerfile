# Web de OmniDesk (Vue). Se construye desde la RAÍZ del monorepo:
#   docker build -f apps/web/Dockerfile --build-arg VITE_API_URL=http://localhost:3000/api/v1 .
# VITE_API_URL queda incrustada en los archivos al compilar: el NAVEGADOR la usa, así que es la URL pública de la API.
FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

# --ignore-scripts evita "cypress install" (no hace falta para compilar).
RUN npm ci --workspace apps/web --include-workspace-root --ignore-scripts --include=dev

COPY apps/web apps/web

ARG VITE_API_URL=http://localhost:3000/api/v1
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build-only -w apps/web

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
