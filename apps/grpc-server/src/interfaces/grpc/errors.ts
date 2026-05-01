import * as grpc from "@grpc/grpc-js";
import { ZodError } from "zod";

export class NotFoundError extends Error {}
export class ConflictError extends Error {}

export function toServiceError(err: unknown): grpc.ServiceError {
  const base = err instanceof Error ? err : new Error(String(err));

  if (err instanceof ZodError) {
    const details = err.issues
      .map((i) => `${i.path.join(".") || "<root>"}: ${i.message}`)
      .join("; ");
    return Object.assign(base, {
      code: grpc.status.INVALID_ARGUMENT,
      details,
      metadata: new grpc.Metadata(),
      name: "ServiceError",
    }) as grpc.ServiceError;
  }

  if (err instanceof NotFoundError) {
    return Object.assign(base, {
      code: grpc.status.NOT_FOUND,
      details: base.message,
      metadata: new grpc.Metadata(),
      name: "ServiceError",
    }) as grpc.ServiceError;
  }

  if (err instanceof ConflictError) {
    return Object.assign(base, {
      code: grpc.status.ALREADY_EXISTS,
      details: base.message,
      metadata: new grpc.Metadata(),
      name: "ServiceError",
    }) as grpc.ServiceError;
  }

  return Object.assign(base, {
    code: grpc.status.INTERNAL,
    details: base.message,
    metadata: new grpc.Metadata(),
    name: "ServiceError",
  }) as grpc.ServiceError;
}
