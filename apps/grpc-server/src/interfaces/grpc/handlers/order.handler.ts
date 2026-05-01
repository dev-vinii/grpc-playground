import { CreateOrder } from "@/application/use-cases/order/create-order";
import { CreateOrderDto } from "@/application/use-cases/order/dto/create-order.dto";
import { ListOrders } from "@/application/use-cases/order/list-orders";
import { WatchOrder } from "@/application/use-cases/order/watch-order";
import { Order } from "@/domain/entities/order.entity";
import { OrderRepository } from "@/domain/repositories/order.repository";
import { toServiceError } from "@/interfaces/grpc/errors";
import {
  dateToTimestamp,
  ProtoBulkSummary,
  ProtoCreateOrderRequest,
  ProtoListOrdersRequest,
  ProtoOrder,
  ProtoOrderFilter,
} from "@grpc-playground/proto";
import * as grpc from "@grpc/grpc-js";

const POLL_INTERVAL_MS = 1000;

function toProtoOrder(o: Order): ProtoOrder {
  return {
    id: String(o.id),
    customer: o.customer,
    product: o.product,
    quantity: o.quantity,
    price_cents: o.priceCents,
    status: o.status,
    created_at: dateToTimestamp(o.createdAt),
    updated_at: dateToTimestamp(o.updatedAt),
  };
}

function parseCreate(req: ProtoCreateOrderRequest) {
  return CreateOrderDto.parse({
    customer: req.customer,
    product: req.product,
    quantity: req.quantity,
    priceCents: req.price_cents,
  });
}

export function buildOrderHandler(repo: OrderRepository) {
  const createOrder: grpc.handleUnaryCall<
    ProtoCreateOrderRequest,
    ProtoOrder
  > = async (call, callback) => {
    try {
      const dto = parseCreate(call.request);
      const now = new Date();
      const order = await new CreateOrder(repo).execute({
        ...dto,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });
      callback(null, toProtoOrder(order));
    } catch (err) {
      callback(toServiceError(err));
    }
  };

  const listOrders: grpc.handleServerStreamingCall<
    ProtoListOrdersRequest,
    ProtoOrder
  > = async (call) => {
    try {
      const limit = call.request.limit > 0 ? call.request.limit : 100;
      const customer = call.request.customer || undefined;
      const orders = await new ListOrders(repo).execute(limit, customer);
      for (const o of orders) {
        if (call.cancelled) return;
        call.write(toProtoOrder(o));
      }
      call.end();
    } catch (err) {
      call.destroy(toServiceError(err) as Error);
    }
  };

  const bulkCreateOrders: grpc.handleClientStreamingCall<
    ProtoCreateOrderRequest,
    ProtoBulkSummary
  > = (call, callback) => {
    const useCase = new CreateOrder(repo);
    const inflight: Promise<void>[] = [];
    let created = 0;
    let failed = 0;
    const errors: string[] = [];

    call.on("data", (req: ProtoCreateOrderRequest) => {
      inflight.push(
        (async () => {
          try {
            const dto = parseCreate(req);
            const now = new Date();
            await useCase.execute({
              ...dto,
              status: "pending",
              createdAt: now,
              updatedAt: now,
            });
            created++;
          } catch (err) {
            failed++;
            errors.push(err instanceof Error ? err.message : String(err));
          }
        })(),
      );
    });

    call.on("end", async () => {
      await Promise.all(inflight);
      callback(null, { created, failed, errors });
    });
  };

  const watchOrders: grpc.handleBidiStreamingCall<
    ProtoOrderFilter,
    ProtoOrder
  > = (call) => {
    const useCase = new WatchOrder(repo);
    let filter = {
      customer: undefined as string | undefined,
      status: undefined as string | undefined,
      sinceId: 0,
    };
    let stopped = false;

    const stop = () => {
      stopped = true;
    };

    const loop = async () => {
      while (!stopped) {
        try {
          const orders = await useCase.tick(filter);
          for (const o of orders) {
            if (stopped) return;
            call.write(toProtoOrder(o));
            if (o.id > filter.sinceId) filter = { ...filter, sinceId: o.id };
          }
        } catch (err) {
          call.destroy(toServiceError(err) as Error);
          return;
        }
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    };

    call.on("data", (f: ProtoOrderFilter) => {
      const incomingSince = Number(f.since_id ?? 0);
      filter = {
        customer: f.customer || undefined,
        status: f.status || undefined,
        sinceId: Math.max(filter.sinceId, incomingSince),
      };
    });
    call.on("end", () => {
      stop();
      call.end();
    });
    call.on("cancelled", stop);
    call.on("error", stop);
    call.on("close", stop);

    void loop();
  };

  return { createOrder, listOrders, bulkCreateOrders, watchOrders };
}
