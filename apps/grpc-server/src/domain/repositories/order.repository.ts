import { Order } from "@/domain/entities/order.entity";
import { db } from "@/infrastructure/db";
import { ordersTable } from "@/infrastructure/db/schema";
import { and, asc, desc, eq, gt, SQL } from "drizzle-orm";

export type OrderFilter = {
  customer?: string;
  status?: string;
  sinceId?: number;
};

export class OrderRepository {
  async create(order: Omit<Order, "id">): Promise<Order> {
    const [created] = await db.insert(ordersTable).values(order).returning();
    return created;
  }

  async findById(id: number): Promise<Order | null> {
    const rows = await db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findAll(limit: number, customer?: string): Promise<Order[]> {
    const where = customer ? eq(ordersTable.customer, customer) : undefined;
    const query = db.select().from(ordersTable);
    return (where ? query.where(where) : query)
      .orderBy(desc(ordersTable.id))
      .limit(limit);
  }

  async findSince(filter: OrderFilter, limit = 100): Promise<Order[]> {
    const conds: SQL[] = [];
    if (filter.sinceId !== undefined) conds.push(gt(ordersTable.id, filter.sinceId));
    if (filter.customer) conds.push(eq(ordersTable.customer, filter.customer));
    if (filter.status) conds.push(eq(ordersTable.status, filter.status));
    const where = conds.length ? and(...conds) : undefined;
    const query = db.select().from(ordersTable);
    return (where ? query.where(where) : query)
      .orderBy(asc(ordersTable.id))
      .limit(limit);
  }

  async update(
    id: number,
    patch: Partial<Pick<Order, "status" | "quantity">>,
  ): Promise<Order | null> {
    const [updated] = await db
      .update(ordersTable)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(ordersTable.id, id))
      .returning();
    return updated ?? null;
  }

  async delete(id: number): Promise<boolean> {
    const deleted = await db
      .delete(ordersTable)
      .where(eq(ordersTable.id, id))
      .returning({ id: ordersTable.id });
    return deleted.length > 0;
  }
}
