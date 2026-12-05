import type { Ticket } from "../domain/ticket.js";
import type { TicketRepository } from "../ports/ticket-repository.js";

export class InMemoryTicketRepository implements TicketRepository {
  readonly #tickets: Map<string, Ticket>;

  constructor(seed: readonly Ticket[]) {
    this.#tickets = new Map(seed.map((ticket) => [key(ticket.tenantId, ticket.id), ticket]));
  }

  async findById(tenantId: string, ticketId: string): Promise<Ticket | null> {
    return this.#tickets.get(key(tenantId, ticketId)) ?? null;
  }
}

function key(tenantId: string, ticketId: string): string {
  return JSON.stringify([tenantId, ticketId]);
}
