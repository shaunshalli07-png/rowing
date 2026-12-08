# Slide conversion worker (build plan section 12.2).
# Build from the repository root: docker build -f apps/worker/Dockerfile .
FROM node:22-slim

# LibreOffice converts presentations to PDF. Poppler reads and draws PDFs.
# Font coverage decides how faithful slides look: Carlito and Caladea have
# the same metrics as Calibri and Cambria, the PowerPoint defaults.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    libreoffice-impress \
    poppler-utils \
    fonts-liberation \
    fonts-noto-core \
    fonts-noto-cjk \
    fonts-crosextra-carlito \
    fonts-crosextra-caladea \
  && rm -rf /var/lib/apt/lists/*

RUN npm install --global pnpm@10.28.0

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/worker ./apps/worker
RUN pnpm install --frozen-lockfile --prod --filter @lectern/worker...

# Not root. HOME and the temp directory are the only writable places needed.
USER node
ENV NODE_ENV=production HOME=/tmp PORT=8080
WORKDIR /app/apps/worker

# The health check is the only inbound port.
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "--import", "tsx", "src/index.ts"]
