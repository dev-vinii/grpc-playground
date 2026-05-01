import { Order } from "@/domain/entities/order.entity";
import { OrderFilter, OrderRepository } from "@/domain/repositories/order.repository";

export class WatchOrder {
  constructor(private readonly orderRepository: OrderRepository) {}

  async tick(filter: OrderFilter): Promise<Order[]> {
    return this.orderRepository.findSince(filter);
  }
}
