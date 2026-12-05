import type { Ticket } from "../domain/ticket.js";

export interface TicketRepository {
  /** The ticket of this tenant, or `null` when it does not exist or belongs to another tenant. */
  findById(tenantId: string, ticketId: string): Promise<Ticket | null>;
}
