import { OrderRepository } from "@/domain/repositories/order.repository";

export class DeleteOrder {
  constructor(private readonly orderRepository: OrderRepository) {}

  async execute(id: number): Promise<boolean> {
    return this.orderRepository.delete(id);
  }
}
