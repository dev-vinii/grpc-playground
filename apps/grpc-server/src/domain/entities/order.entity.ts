export class Order {
  constructor(
    public id: number,
    public customer: string,
    public product: string,
    public quantity: number,
    public priceCents: number,
    public status: string,
    public createdAt: Date,
    public updatedAt: Date,
  ) {}
}
