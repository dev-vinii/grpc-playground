import { Order } from "@/domain/entities/order.entity";
import { OrderRepository } from "@/domain/repositories/order.repository";

export class ListOrders {
  constructor(private readonly orderRepository: OrderRepository) {}

  async execute(limit: number, customer?: string): Promise<Order[]> {
    return this.orderRepository.findAll(limit, customer);
  }
}
