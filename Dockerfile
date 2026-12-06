FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/srv/app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    openssh-client \
    pulseaudio-utils \
    python3 \
    python3-aiohttp \
    python3-fastapi \
    python3-httpx \
    python3-pydantic \
    python3-uvicorn \
    python3-websockets \
    wlopm \
    wlr-randr \
    yt-dlp \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/app

COPY app ./app
COPY web ./web

EXPOSE 8099

CMD ["python3", "-m", "uvicorn", "app.server:app", "--host", "0.0.0.0", "--port", "8099", "--ws-ping-interval", "25", "--ws-ping-timeout", "20", "--ws-max-size", "16777216"]
