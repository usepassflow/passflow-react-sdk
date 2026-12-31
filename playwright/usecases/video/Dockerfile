# The digest is of the index, so the same line serves amd64 and arm64. The version is that of @playwright/test.
FROM mcr.microsoft.com/playwright:v1.64.1-noble@sha256:2f05f8a734509a7b3f26a912639488ee08f58a7b292d14d62271bcff9038768f
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg openssl xdotool xvfb \
  && rm -rf /var/lib/apt/lists/*
RUN npm install --global --silent pnpm@12.16.1
