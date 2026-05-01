import {
  ResponderBuilder,
  ServerInterceptingCall,
  ServerInterceptor,
} from "@grpc/grpc-js";

export const loggingInterceptor: ServerInterceptor = (methodDescriptor, call) => {
  const startedAt = Date.now();
  const responder = new ResponderBuilder()
    .withStart((next) => {
      console.log(`[grpc] -> ${methodDescriptor.path}`);
      next();
    })
    .withSendStatus((status, next) => {
      const ms = Date.now() - startedAt;
      console.log(
        `[grpc] <- ${methodDescriptor.path} code=${status.code} ${ms}ms`,
      );
      next(status);
    })
    .build();
  return new ServerInterceptingCall(call, responder);
};
