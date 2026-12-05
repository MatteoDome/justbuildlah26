FROM node:22-bookworm

ENV PORT=8080
ENV NEXT_TELEMETRY_DISABLED=1
ENV PERSONAPULSE_DATA_DIR=/tmp/personapulse-data

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

RUN npx playwright install --with-deps chromium

COPY . .

RUN npm run build

ENV NODE_ENV=production

EXPOSE 8080

CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "8080"]
