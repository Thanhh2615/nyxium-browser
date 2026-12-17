import { describe, expect, test } from "bun:test";
import path from "node:path";

import { runAllParityGates } from "../../control_plane/src/verification/parity_gates";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..");

describe("Nyxium Task 8: Parity Gates P, A, B, C", () => {
  test("passes Gate P, Gate A, Gate B, and Gate C across C++ core and TypeScript control plane", async () => {
    const report = await runAllParityGates(REPO_ROOT);
    expect(report.gates.length).toBe(4);
    for (const g of report.gates) {
      expect(g.passed).toBe(true);
    }
    expect(report.passed).toBe(true);
  });
});
