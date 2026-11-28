#!/usr/bin/env sh
# Usage (from repo root): sh deploy/hetzner/deploy.sh
# Uploads the backend + compose file to /opt/nash and (re)starts the container.
set -e
HOST=root@91.99.167.4
tar czf - nash-digitech-backend/package.json nash-digitech-backend/package-lock.json \
  nash-digitech-backend/server.js nash-digitech-backend/Dockerfile nash-digitech-backend/.dockerignore \
  deploy/hetzner/docker-compose.yml \
  | ssh "$HOST" 'mkdir -p /opt/nash && tar xzf - -C /opt/nash'
ssh "$HOST" 'cd /opt/nash/deploy/hetzner && test -f .env || { echo "Missing /opt/nash/deploy/hetzner/.env"; exit 1; } && docker compose up -d --build && docker compose ps'
