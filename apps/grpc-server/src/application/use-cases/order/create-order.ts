import { Order } from "@/domain/entities/order.entity";
import { OrderRepository } from "@/domain/repositories/order.repository";

export class CreateOrder {
  constructor(private readonly orderRepository: OrderRepository) {}

  async execute(order: Omit<Order, "id">): Promise<Order> {
    return this.orderRepository.create(order);
  }
}
