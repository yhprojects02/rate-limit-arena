import { describe, expect, it } from "vitest";
import { runArenaSimulation } from "../shared/engine";

describe("rate-limit-arena deterministic engine", () => {
  it("exposes the classic 2x boundary-edge leak in Fixed Window while Sliding Log stays at <= 1.0x", () => {
    const res = runArenaSimulation({
      patternId: "boundary_double_spike",
      limitPerWindow: 20,
      windowSec: 10,
      burstCapacity: 12,
      totalRequests: 48,
    });

    const fixed = res.algorithms.find((a) => a.id === "fixed_window")!;
    const slidingLog = res.algorithms.find((a) => a.id === "sliding_log")!;
    const slidingCounter = res.algorithms.find((a) => a.id === "sliding_counter")!;

    expect(fixed.peakRollingWindow).toBeGreaterThan(20);
    expect(fixed.leakRatio).toBeGreaterThan(1.4);
    expect(fixed.boundaryLeakCount).toBeGreaterThan(0);

    expect(slidingLog.peakRollingWindow).toBeLessThanOrEqual(20);
    expect(slidingLog.boundaryLeakCount).toBe(0);

    expect(slidingCounter.peakRollingWindow).toBeLessThanOrEqual(21);
  });

  it("caps sudden DDoS micro-bursts using Token Bucket burst capacity", () => {
    const res = runArenaSimulation({
      patternId: "ddos_micro_burst",
      limitPerWindow: 20,
      windowSec: 10,
      burstCapacity: 8,
      totalRequests: 56,
    });

    const tokenBucket = res.algorithms.find((a) => a.id === "token_bucket")!;
    expect(tokenBucket.rejectedCount).toBeGreaterThan(10);
    expect(tokenBucket.redisLua).toContain("HMSET");
  });

  it("produces atomic Redis Lua scripts for all four algorithms", () => {
    const res = runArenaSimulation({ patternId: "retry_storm" });
    expect(res.algorithms).toHaveLength(4);
    for (const algo of res.algorithms) {
      expect(algo.redisLua.length).toBeGreaterThan(40);
      expect(algo.allowedCount + algo.rejectedCount).toBe(res.events.length);
    }
  });
});
