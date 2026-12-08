import { InMemoryUsageLedger } from "../../../src/adapters/in-memory-usage-ledger.js";
import { describeUsageLedgerContract } from "../../support/contracts/usage-ledger.contract.js";

describeUsageLedgerContract("InMemoryUsageLedger", async () => new InMemoryUsageLedger());
