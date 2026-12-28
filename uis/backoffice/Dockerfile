FROM node:20-alpine AS dependencies

WORKDIR /app

COPY uis/backoffice/package*.json ./
RUN npm ci

FROM dependencies AS development

COPY uis/backoffice/ ./
COPY docs/telemetry/event-schemas.json /docs/telemetry/event-schemas.json

EXPOSE 3001

CMD ["npm", "run", "dev", "--", "-p", "3001", "-H", "0.0.0.0"]

FROM dependencies AS builder

ARG INVENTORY_API_URL=http://services:8000/api/v1/inventory
ENV INVENTORY_API_URL=${INVENTORY_API_URL}
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
ENV NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}

COPY uis/backoffice/ ./
COPY docs/telemetry/event-schemas.json /docs/telemetry/event-schemas.json
RUN node -e "for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY']) if (!process.env[key]) { console.error('Falta la configuración pública de Supabase para el build.'); process.exit(1); }"
RUN mkdir -p public && npm run build

FROM node:20-alpine AS production

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV HOSTNAME=0.0.0.0

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

USER node
EXPOSE 3001
CMD ["node", "server.js"]
