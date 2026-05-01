import {
  ORDERS_PROTO_PATH,
  ProtoBulkSummary,
  ProtoCreateOrderRequest,
  ProtoListOrdersRequest,
  ProtoOrder,
  ProtoOrderFilter,
  timestampToDate,
} from "@grpc-playground/proto";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import "dotenv/config";

type OrderServiceClient = grpc.Client & {
  CreateOrder(
    req: ProtoCreateOrderRequest,
    metadata: grpc.Metadata,
    options: grpc.CallOptions,
    cb: (err: grpc.ServiceError | null, res?: ProtoOrder) => void,
  ): grpc.ClientUnaryCall;
  ListOrders(
    req: ProtoListOrdersRequest,
    metadata: grpc.Metadata,
    options?: grpc.CallOptions,
  ): grpc.ClientReadableStream<ProtoOrder>;
  BulkCreateOrders(
    metadata: grpc.Metadata,
    options: grpc.CallOptions,
    cb: (err: grpc.ServiceError | null, res?: ProtoBulkSummary) => void,
  ): grpc.ClientWritableStream<ProtoCreateOrderRequest>;
  WatchOrders(
    metadata: grpc.Metadata,
    options?: grpc.CallOptions,
  ): grpc.ClientDuplexStream<ProtoOrderFilter, ProtoOrder>;
};

const target = process.env.GRPC_TARGET ?? "localhost:50051";
const token = process.env.GRPC_AUTH_TOKEN;
const deadlineMs = Number(process.env.GRPC_DEADLINE_MS ?? 5000);

const packageDefinition = protoLoader.loadSync(ORDERS_PROTO_PATH, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
});

const proto = grpc.loadPackageDefinition(packageDefinition) as any;
const ServiceCtor = proto.orders.v1.OrderService as new (
  address: string,
  creds: grpc.ChannelCredentials,
  options?: object,
) => OrderServiceClient;

const loggingClientInterceptor: grpc.Interceptor = (options, nextCall) => {
  const start = Date.now();
  return new grpc.InterceptingCall(nextCall(options), {
    start: (metadata, listener, next) => {
      console.log(`[client] -> ${options.method_definition.path}`);
      next(metadata, {
        onReceiveStatus: (status, listenerNext) => {
          const ms = Date.now() - start;
          console.log(
            `[client] <- ${options.method_definition.path} code=${status.code} ${ms}ms`,
          );
          listenerNext(status);
        },
      });
    },
  });
};

const client = new ServiceCtor(target, grpc.credentials.createInsecure(), {
  interceptors: [loggingClientInterceptor],
  "grpc.service_config": JSON.stringify({
    methodConfig: [
      {
        name: [{ service: "orders.v1.OrderService" }],
        retryPolicy: {
          maxAttempts: 3,
          initialBackoff: "0.1s",
          maxBackoff: "1s",
          backoffMultiplier: 2,
          retryableStatusCodes: ["UNAVAILABLE"],
        },
      },
    ],
  }),
});

function metadata(): grpc.Metadata {
  const md = new grpc.Metadata();
  if (token) md.set("authorization", `Bearer ${token}`);
  return md;
}

function deadline(): grpc.CallOptions {
  return { deadline: Date.now() + deadlineMs };
}

function fmtOrder(o: ProtoOrder): string {
  return `#${o.id} ${o.customer}/${o.product} qty=${o.quantity} price=${o.price_cents} status=${o.status} createdAt=${timestampToDate(
    o.created_at,
  ).toISOString()}`;
}

function unaryCreate(req: ProtoCreateOrderRequest): Promise<ProtoOrder> {
  return new Promise((resolve, reject) => {
    client.CreateOrder(req, metadata(), deadline(), (err, res) => {
      if (err || !res) return reject(err);
      resolve(res);
    });
  });
}

function serverStreamList(req: ProtoListOrdersRequest): Promise<ProtoOrder[]> {
  return new Promise((resolve, reject) => {
    const stream = client.ListOrders(req, metadata(), deadline());
    const out: ProtoOrder[] = [];
    stream.on("data", (o: ProtoOrder) => out.push(o));
    stream.on("end", () => resolve(out));
    stream.on("error", reject);
  });
}

function clientStreamBulk(
  reqs: ProtoCreateOrderRequest[],
): Promise<ProtoBulkSummary> {
  return new Promise((resolve, reject) => {
    const stream = client.BulkCreateOrders(
      metadata(),
      deadline(),
      (err, res) => {
        if (err || !res) return reject(err);
        resolve(res);
      },
    );
    for (const r of reqs) stream.write(r);
    stream.end();
  });
}

function bidiWatch(
  filter: ProtoOrderFilter,
  durationMs: number,
): Promise<ProtoOrder[]> {
  return new Promise((resolve, reject) => {
    const stream = client.WatchOrders(metadata());
    const seen: ProtoOrder[] = [];
    stream.on("data", (o: ProtoOrder) => {
      seen.push(o);
      console.log(`  [watch] ${fmtOrder(o)}`);
    });
    stream.on("error", (err) => {
      if ((err as grpc.ServiceError).code === grpc.status.CANCELLED) {
        return resolve(seen);
      }
      reject(err);
    });
    stream.on("end", () => resolve(seen));

    stream.write(filter);
    setTimeout(() => stream.cancel(), durationMs);
  });
}

async function main() {
  console.log(`grpc-client connecting to ${target}`);

  console.log("\n== unary CreateOrder ==");
  const created = await unaryCreate({
    customer: "alice",
    product: "book",
    quantity: 2,
    price_cents: 1999,
  });
  console.log(`  created ${fmtOrder(created)}`);

  console.log("\n== server-streaming ListOrders ==");
  const listed = await serverStreamList({ limit: 10, customer: "" });
  for (const o of listed) console.log(`  ${fmtOrder(o)}`);
  console.log(`  total streamed: ${listed.length}`);

  console.log("\n== client-streaming BulkCreateOrders ==");
  const summary = await clientStreamBulk([
    { customer: "bob", product: "pen", quantity: 1, price_cents: 250 },
    { customer: "bob", product: "ink", quantity: 3, price_cents: 800 },
    { customer: "carol", product: "lamp", quantity: 1, price_cents: 4999 },
  ]);
  console.log(
    `  created=${summary.created} failed=${summary.failed} errors=${JSON.stringify(summary.errors)}`,
  );

  console.log("\n== bidi WatchOrders (3s) ==");
  const watched = await bidiWatch(
    { customer: "", status: "", since_id: "0" },
    3000,
  );
  console.log(`  observed ${watched.length} orders during watch window`);

  client.close();
}

main().catch((err) => {
  console.error("fatal:", err);
  process.exit(1);
});
