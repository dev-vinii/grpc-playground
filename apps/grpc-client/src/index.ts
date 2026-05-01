import {
  ORDERS_PROTO_PATH,
  ProtoBulkSummary,
  ProtoCreateOrderRequest,
  ProtoListOrdersRequest,
  ProtoOrder,
  ProtoOrderFilter,
  ProtoTimestamp,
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

const useColor = process.stdout.isTTY;
const ansi =
  (code: string) =>
  (s: string): string =>
    useColor ? `\x1b[${code}m${s}\x1b[0m` : s;
const c = {
  bold: ansi("1"),
  dim: ansi("2"),
  red: ansi("31"),
  green: ansi("32"),
  yellow: ansi("33"),
  cyan: ansi("36"),
  magenta: ansi("35"),
};

const RULE = "─".repeat(72);

function statusName(code: number): string {
  return (grpc.status as unknown as Record<number, string>)[code] ?? `UNKNOWN(${code})`;
}

function statusColored(code: number, width = 0): string {
  const name = statusName(code).padStart(width);
  if (code === grpc.status.OK) return c.green(name);
  if (code === grpc.status.CANCELLED || code === grpc.status.DEADLINE_EXCEEDED)
    return c.yellow(name);
  return c.red(name);
}

function section(kind: string, label: string) {
  console.log();
  console.log(c.dim(RULE));
  console.log(`${c.dim(kind.padEnd(15))} ${c.bold(label)}`);
  console.log(c.dim(RULE));
}

function fmtPrice(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`.padStart(8);
}

function fmtTime(ts: ProtoTimestamp): string {
  const d = timestampToDate(ts);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function fmtOrder(o: ProtoOrder): string {
  const id = c.magenta(`#${o.id}`.padEnd(5));
  const customer = o.customer.padEnd(8);
  const product = o.product.padEnd(8);
  const qty = `qty=${o.quantity}`.padEnd(7);
  const price = fmtPrice(o.price_cents);
  const status = c.cyan(o.status.padEnd(8));
  const time = c.dim(fmtTime(o.created_at));
  return `  ${id}  ${customer}  ${product}  ${qty}  ${price}  ${status}  ${time}`;
}

function fmtCallEnd(path: string, code: number, ms: number): string {
  const head = c.dim(path.padEnd(50));
  const tail = `${statusColored(code, 9)}  ${c.dim(`${ms}ms`.padStart(6))}`;
  return `  ${head}  ${tail}`;
}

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
    start: (metadata, _listener, next) => {
      next(metadata, {
        onReceiveStatus: (status, listenerNext) => {
          const ms = Date.now() - start;
          console.log(fmtCallEnd(options.method_definition.path, status.code, ms));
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
    stream.on("data", (o: ProtoOrder) => {
      out.push(o);
      console.log(fmtOrder(o));
    });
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
      console.log(fmtOrder(o));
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
  console.log(`${c.bold("grpc-client")} ${c.dim("→")} ${c.cyan(target)}`);

  section("unary", "CreateOrder");
  const created = await unaryCreate({
    customer: "alice",
    product: "book",
    quantity: 2,
    price_cents: 1999,
  });
  console.log(fmtOrder(created));

  section("server-stream", "ListOrders");
  const listed = await serverStreamList({ limit: 10, customer: "" });
  console.log(c.dim(`  ${listed.length} orders streamed`));

  section("client-stream", "BulkCreateOrders");
  const summary = await clientStreamBulk([
    { customer: "bob", product: "pen", quantity: 1, price_cents: 250 },
    { customer: "bob", product: "ink", quantity: 3, price_cents: 800 },
    { customer: "carol", product: "lamp", quantity: 1, price_cents: 4999 },
  ]);
  const errsLine = summary.errors.length
    ? `  ${c.red("errors")}: ${summary.errors.join(", ")}`
    : "";
  console.log(
    `  ${c.green(`${summary.created} created`)}  ${c.dim("·")}  ${
      summary.failed
        ? c.red(`${summary.failed} failed`)
        : c.dim(`${summary.failed} failed`)
    }${errsLine}`,
  );

  section("bidi", `WatchOrders (${(3000 / 1000).toFixed(0)}s window)`);
  const watched = await bidiWatch(
    { customer: "", status: "", since_id: "0" },
    3000,
  );
  console.log(c.dim(`  ${watched.length} orders observed in 3s`));

  console.log();
  client.close();
}

main().catch((err) => {
  console.error(c.red("fatal:"), err);
  process.exit(1);
});
