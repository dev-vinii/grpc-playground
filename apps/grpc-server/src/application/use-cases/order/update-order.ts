import { Order } from "@/domain/entities/order.entity";
import { OrderRepository } from "@/domain/repositories/order.repository";

export class UpdateOrder {
  constructor(private readonly orderRepository: OrderRepository) {}

  async execute(
    id: number,
    patch: Partial<Pick<Order, "status" | "quantity">>,
  ): Promise<Order | null> {
    return this.orderRepository.update(id, patch);
  }
}
