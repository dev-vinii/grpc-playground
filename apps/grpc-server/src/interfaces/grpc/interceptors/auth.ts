import {
  ResponderBuilder,
  ServerInterceptingCall,
  ServerInterceptor,
  ServerListenerBuilder,
  status,
} from "@grpc/grpc-js";

export const authInterceptor: ServerInterceptor = (_methodDescriptor, call) => {
  const expected = process.env.GRPC_AUTH_TOKEN;
  const responder = new ResponderBuilder()
    .withStart((next) => {
      const listener = new ServerListenerBuilder()
        .withOnReceiveMetadata((metadata, mdNext) => {
          const auth = metadata.get("authorization")[0];
          if (typeof auth === "string" && auth === `Bearer ${expected}`) {
            mdNext(metadata);
            return;
          }
          call.sendStatus({
            code: status.UNAUTHENTICATED,
            details: "missing or invalid authorization metadata",
          });
        })
        .build();
      next(listener);
    })
    .build();
  return new ServerInterceptingCall(call, responder);
};
