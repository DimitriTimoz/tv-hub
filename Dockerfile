FROM node:22-trixie-slim AS node_runtime
FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/srv/app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    libnss-wrapper \
    nodejs \
    openssh-client \
    pulseaudio-utils \
    python3 \
    python3-aiohttp \
    python3-fastapi \
    python3-httpx \
    python3-pydantic \
    python3-uvicorn \
    python3-websockets \
    python3-yaml \
    wlopm \
    wlr-randr \
    && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
    && chmod +x /usr/local/bin/yt-dlp

# Trixie ships Node 20; current yt-dlp challenge solvers require Node 22+.
COPY --from=node_runtime /usr/local/bin/node /usr/local/bin/node

WORKDIR /srv/app

COPY app ./app
COPY web ./web
COPY config.schema.json ./config.schema.json

EXPOSE 8099

CMD ["python3", "-m", "uvicorn", "app.server:app", "--host", "0.0.0.0", "--port", "8099", "--ws-ping-interval", "25", "--ws-ping-timeout", "20", "--ws-max-size", "16777216"]
