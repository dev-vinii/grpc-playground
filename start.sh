#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

COMPOSE_FILE="infra/docker-compose.yml"

echo "==> Bringing up containers..."
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans

echo "==> Waiting for Postgres to be healthy..."
for i in $(seq 1 60); do
  status=$(docker inspect -f '{{.State.Health.Status}}' grpc-postgres 2>/dev/null || echo "missing")
  if [ "$status" = "healthy" ]; then break; fi
  if [ "$status" = "missing" ]; then
    echo "    grpc-postgres container not found — did compose fail?"
    exit 1
  fi
  printf "    [%02d/60] %s\n" "$i" "$status"
  sleep 2
done

if [ "$(docker inspect -f '{{.State.Health.Status}}' grpc-postgres)" != "healthy" ]; then
  echo "    Postgres did not become healthy in time. Check: docker logs grpc-postgres"
  exit 1
fi

echo "==> Initializing database schema..."
docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U postgres -d grpc < infra/postgres/init.sql

echo "==> Seeding .env files..."
for app in grpc-server grpc-client; do
  if [ ! -f "apps/$app/.env" ]; then
    cp "apps/$app/.env.example" "apps/$app/.env"
    echo "    wrote apps/$app/.env"
  fi
done

echo
echo "==> Stack is up."
echo "    Postgres:     localhost:5432  (user=postgres pass=postgres db=grpc)"
echo "    gRPC server:  localhost:50051 (run \`pnpm dev:server\`)"
echo "    Reflection:   grpcurl -plaintext localhost:50051 list"
