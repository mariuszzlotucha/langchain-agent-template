import { describe, expect, it } from "vitest";
import type { UsageLedger } from "../../../src/ports/usage-ledger.js";

const DAY = "2026-01-01";

/**
 * Cases every `UsageLedger` adapter must pass: `InMemoryUsageLedger` and `PgUsageLedger`. The
 * factory gives a ledger without entries.
 */
export function describeUsageLedgerContract(
  name: string,
  factory: () => Promise<UsageLedger>,
): void {
  describe(`UsageLedger contract: ${name}`, () => {
    it("gives 0 for a tenant and day without an entry", async () => {
      const ledger = await factory();

      expect(await ledger.get("t1", DAY)).toBe(0);
    });

    it("sums the adds of one tenant and day", async () => {
      const ledger = await factory();

      await ledger.add("t1", DAY, 120);
      await ledger.add("t1", DAY, 30);

      expect(await ledger.get("t1", DAY)).toBe(150);
    });

    it("counts each day and each tenant on its own", async () => {
      const ledger = await factory();

      await ledger.add("t1", DAY, 100);
      await ledger.add("t1", "2026-01-02", 20);
      await ledger.add("t2", DAY, 3);

      expect(await ledger.get("t1", DAY)).toBe(100);
      expect(await ledger.get("t1", "2026-01-02")).toBe(20);
      expect(await ledger.get("t2", DAY)).toBe(3);
      expect(await ledger.get("t2", "2026-01-02")).toBe(0);
    });

    it("sums 50 parallel adds of 10 tokens to 500", async () => {
      const ledger = await factory();

      await Promise.all(Array.from({ length: 50 }, () => ledger.add("t1", DAY, 10)));

      expect(await ledger.get("t1", DAY)).toBe(500);
    });

    it("returns a sum above the int32 range as the same number", async () => {
      const ledger = await factory();

      await ledger.add("t1", DAY, 2_000_000_000);
      await ledger.add("t1", DAY, 1_000_000_000);

      expect(await ledger.get("t1", DAY)).toBe(3_000_000_000);
    });
  });
}
