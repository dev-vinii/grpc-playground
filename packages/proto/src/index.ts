import path from "node:path";

export const ORDERS_PROTO_PATH = path.join(__dirname, "orders.v1.proto");

export type ProtoTimestamp = { seconds: string | number; nanos: number };

export type ProtoOrder = {
  id: string;
  customer: string;
  product: string;
  quantity: number;
  price_cents: number;
  status: string;
  created_at: ProtoTimestamp;
  updated_at: ProtoTimestamp;
};

export type ProtoCreateOrderRequest = {
  customer: string;
  product: string;
  quantity: number;
  price_cents: number;
};

export type ProtoListOrdersRequest = {
  limit: number;
  customer: string;
};

export type ProtoBulkSummary = {
  created: number;
  failed: number;
  errors: string[];
};

export type ProtoOrderFilter = {
  customer: string;
  status: string;
  since_id: string;
};

export function dateToTimestamp(d: Date): ProtoTimestamp {
  const ms = d.getTime();
  return { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1_000_000 };
}

export function timestampToDate(t: ProtoTimestamp): Date {
  return new Date(Number(t.seconds) * 1000 + Math.floor(t.nanos / 1_000_000));
}
