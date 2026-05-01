import { z } from "zod";

export const UpdateOrderDto = z
  .object({
    status: z.string().min(1).optional(),
    quantity: z.number().int().positive().optional(),
  })
  .refine((v) => v.status !== undefined || v.quantity !== undefined, {
    message: "at least one of status or quantity must be provided",
  })
  .describe("Patch payload — at least one field must be provided");

export type UpdateOrderDto = z.infer<typeof UpdateOrderDto>;
