import "dotenv/config";
import { OrderRepository } from "@/domain/repositories/order.repository";
import { buildOrderHandler } from "@/interfaces/grpc/handlers/order.handler";
import { authInterceptor } from "@/interfaces/grpc/interceptors/auth";
import { loggingInterceptor } from "@/interfaces/grpc/interceptors/logging";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import { ReflectionService } from "@grpc/reflection";
import { ORDERS_PROTO_PATH } from "@grpc-playground/proto";

const packageDefinition = protoLoader.loadSync(ORDERS_PROTO_PATH, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
});

const proto = grpc.loadPackageDefinition(packageDefinition) as any;

const interceptors: grpc.ServerInterceptor[] = [loggingInterceptor];
if (process.env.GRPC_AUTH_TOKEN) {
  interceptors.push(authInterceptor);
}

const server = new grpc.Server({ interceptors });

const repo = new OrderRepository();
server.addService(proto.orders.v1.OrderService.service, buildOrderHandler(repo));

new ReflectionService(packageDefinition).addToServer(server);

const host = process.env.GRPC_HOST ?? "0.0.0.0";
const port = Number(process.env.GRPC_PORT ?? 50051);

server.bindAsync(
  `${host}:${port}`,
  grpc.ServerCredentials.createInsecure(),
  (err, boundPort) => {
    if (err) {
      console.error(err);
      process.exit(1);
    }
    console.log(`grpc-server listening on ${host}:${boundPort}`);
  },
);

const shutdown = () => {
  server.tryShutdown(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
