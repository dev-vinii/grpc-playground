# grpc-playground

A learning project to apply gRPC end to end across all four call types:

```
grpc-client  --unary/server-streaming/client-streaming/bidi-->  grpc-server  --writes/reads-->  Postgres
```

## Stack

- **Postgres 16** via Docker Compose
- **Node 20 + TypeScript**, pnpm workspaces
- **@grpc/grpc-js + @grpc/proto-loader** (no codegen — `.proto` is loaded at runtime)
- **@grpc/reflection** so `grpcurl` works without a local proto file
- **Drizzle ORM + Zod** on the server
- **`grpcurl`** for manual testing, **`buf lint`** optional for proto checks

## Layout

`grpc-server` follows a layered architecture (domain / application / infrastructure / interfaces):

```
apps/
  grpc-server/
    src/
      server.ts                              # bootstrap (grpc.Server + reflection + interceptors)
      infrastructure/db/{index,schema}.ts    # drizzle client + schema
      domain/
        entities/order.entity.ts
        repositories/order.repository.ts
      application/use-cases/order/
        {create,list,update,delete,watch}-order.ts
        dto/{create,update}-order.dto.ts     # zod
      interfaces/grpc/
        handlers/order.handler.ts            # implements OrderService
        interceptors/{logging,auth}.ts
        errors.ts                            # domain-error -> grpc.status mapping
    drizzle.config.ts
  grpc-client/                               # CLI demo exercising all 4 RPC types
packages/
  proto/                                     # *.proto files + shared TS types
infra/
  docker-compose.yml                         # postgres only
  postgres/init.sql
start.sh                                     # one-shot bootstrap: infra + schema
```

## Prereqs

- Docker + Docker Compose
- Node 20+, pnpm 9+
- [`grpcurl`](https://github.com/fullstorydev/grpcurl) (for manual testing)

## Quickstart

```bash
pnpm install

# 1. One-shot bootstrap: brings up Postgres, runs init.sql, seeds .env files
pnpm start
# (equivalent to: pnpm infra:up && pnpm db:init)

# 2. In two separate terminals:
pnpm dev:server   # grpc-server on :50051 with reflection + interceptors
pnpm dev:client   # CLI demo: unary + server-stream + client-stream + bidi
```

## Try it

Reflection is enabled, so `grpcurl` works without `-proto`.

```bash
# Discover the API
grpcurl -plaintext localhost:50051 list
grpcurl -plaintext localhost:50051 describe orders.v1.OrderService

# unary — CreateOrder
grpcurl -plaintext \
  -H 'authorization: Bearer dev-token' \
  -d '{"customer":"alice","product":"book","quantity":2,"price_cents":1999}' \
  localhost:50051 orders.v1.OrderService/CreateOrder

# server-streaming — ListOrders (one Order per frame)
grpcurl -plaintext \
  -H 'authorization: Bearer dev-token' \
  -d '{"limit":10,"customer":""}' \
  localhost:50051 orders.v1.OrderService/ListOrders

# client-streaming — BulkCreateOrders (newline-delimited messages on stdin)
printf '%s\n' \
  '{"customer":"bob","product":"pen","quantity":1,"price_cents":250}' \
  '{"customer":"bob","product":"ink","quantity":3,"price_cents":800}' \
  | grpcurl -plaintext \
      -H 'authorization: Bearer dev-token' \
      -d @ \
      localhost:50051 orders.v1.OrderService/BulkCreateOrders

# bidirectional — WatchOrders (send a filter, receive new orders as they arrive)
echo '{"customer":"","status":"","since_id":"0"}' \
  | grpcurl -plaintext \
      -H 'authorization: Bearer dev-token' \
      -d @ \
      localhost:50051 orders.v1.OrderService/WatchOrders

# Force an UNAUTHENTICATED — drop the auth header
grpcurl -plaintext -d '{}' localhost:50051 orders.v1.OrderService/ListOrders
```

## Useful commands

```bash
pnpm infra:logs                            # tail postgres logs
pnpm infra:down                            # stop and wipe volumes

pnpm --filter grpc-server db:push          # push drizzle schema to db
pnpm --filter grpc-server db:generate      # generate migration from schema

pnpm proto:lint                            # buf lint (optional, requires `buf`)
```

## Concepts to play with

- **Deadlines.** `grpc-client` sets `deadline = Date.now() + 5s` on every call. Lower it (`GRPC_DEADLINE_MS=10`) and watch the server return `DEADLINE_EXCEEDED`.
- **Cancellation.** Bidi `WatchOrders` cancels after 3s — confirm the server's poll loop stops in the logs.
- **Backpressure on streams.** `call.write()` returns `false` when the send buffer is full; subscribe to `'drain'` before continuing the producer loop in `bulkCreateOrders` clients.
- **Retry policy via service config.** The client passes a `grpc.service_config` that retries `UNAVAILABLE` up to 3 times with exponential backoff. Stop the server mid-call to observe.
- **TLS.** Swap `grpc.ServerCredentials.createInsecure()` / `grpc.credentials.createInsecure()` for `createSsl(...)`/`createFromSecureContext(...)` to terminate TLS in-process.
- **Reflection.** With `@grpc/reflection`, `grpcurl` discovers methods without a local `.proto`. Disable the registration in `server.ts` and `grpcurl list` will fail.
- **Auth interceptor.** Server-side interceptor short-circuits unauthenticated calls before the handler runs. Client-side interceptor stamps every outbound call with `authorization`.
