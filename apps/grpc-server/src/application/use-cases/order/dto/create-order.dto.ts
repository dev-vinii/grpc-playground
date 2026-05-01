import { z } from "zod";

export const CreateOrderDto = z
  .object({
    customer: z.string().min(1, "customer is required"),
    product: z.string().min(1, "product is required"),
    quantity: z.number().int().positive(),
    priceCents: z.number().int().nonnegative(),
  })
  .describe("Payload to create a new order");

export type CreateOrderDto = z.infer<typeof CreateOrderDto>;
