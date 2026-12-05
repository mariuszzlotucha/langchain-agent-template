import type { Ticket } from "../domain/ticket.js";

/** Demo tickets for one tenant. Subjects carry no personal data. */
export function seedTickets(tenantId: string): Ticket[] {
  const createdAt = new Date("2026-11-01T09:00:00.000Z");
  return [
    {
      id: "T-1001",
      tenantId,
      subject: "Uszkodzona paczka przy dostawie",
      status: "open",
      orderTotalMinor: 25000,
      refunds: [],
      createdAt,
    },
    {
      id: "T-1002",
      tenantId,
      subject: "Pytanie o termin dostawy",
      status: "closed",
      orderTotalMinor: 9900,
      refunds: [],
      createdAt,
    },
    {
      id: "T-1003",
      tenantId,
      subject: "Brak części zamówienia",
      status: "pending",
      orderTotalMinor: 50000,
      refunds: [
        {
          id: "R-1",
          amountMinor: 10000,
          reason: "Brakujący produkt w paczce",
          approvedBy: "auto",
          createdAt: new Date("2026-11-02T10:00:00.000Z"),
        },
      ],
      createdAt,
    },
  ];
}
