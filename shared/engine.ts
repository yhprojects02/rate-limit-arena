export type AlgorithmId =
  | "fixed_window"
  | "sliding_log"
  | "sliding_counter"
  | "token_bucket";

export interface TrafficPattern {
  id: string;
  label: string;
  description: string;
  defaultLimit: number;
  defaultWindowSec: number;
  defaultBurst: number;
  defaultTotalRequests: number;
}

export interface SimulationInput {
  patternId: string;
  limitPerWindow: number;
  windowSec: number;
  burstCapacity: number;
  totalRequests: number;
  extraSpikeAtMs?: number | null;
}

export interface RequestEvent {
  seq: number;
  timestampMs: number;
  source: "baseline" | "boundary_burst" | "manual_spike";
}

export interface DecisionPoint {
  seq: number;
  timestampMs: number;
  allowed: boolean;
  isBoundaryLeak: boolean;
  remainingAfter: number;
}

export interface AlgorithmResult {
  id: AlgorithmId;
  name: string;
  shortName: string;
  memoryComplexity: string;
  allowedCount: number;
  rejectedCount: number;
  peakRollingWindow: number;
  leakRatio: number;
  boundaryLeakCount: number;
  decisions: DecisionPoint[];
  redisLua: string;
  verdictNote: string;
}

export interface SimulationResult {
  input: SimulationInput;
  patternLabel: string;
  durationMs: number;
  windowBoundariesMs: number[];
  events: RequestEvent[];
  algorithms: AlgorithmResult[];
  fixedWindowLeakRatio: number;
  winningAlgorithm: AlgorithmId;
  winningAlgorithmName: string;
}

export const TRAFFIC_PATTERNS: TrafficPattern[] = [
  {
    id: "boundary_double_spike",
    label: "Boundary-edge double spike (2x loophole)",
    description:
      "Packs a full quota in the last 12% of Window 1 and immediately fires another full quota in the first 12% of Window 2.",
    defaultLimit: 20,
    defaultWindowSec: 10,
    defaultBurst: 12,
    defaultTotalRequests: 48,
  },
  {
    id: "ddos_micro_burst",
    label: "DDoS micro-burst flood",
    description:
      "Steady organic traffic interrupted by a dense 1.5-second automated burst attempting to exhaust backend workers.",
    defaultLimit: 20,
    defaultWindowSec: 10,
    defaultBurst: 10,
    defaultTotalRequests: 56,
  },
  {
    id: "retry_storm",
    label: "Client retry storm after outage",
    description:
      "Synchronized SDK retries arriving in sharp periodic waves every 3 seconds without jitter.",
    defaultLimit: 18,
    defaultWindowSec: 10,
    defaultBurst: 14,
    defaultTotalRequests: 52,
  },
  {
    id: "flash_sale_ramp",
    label: "Flash-sale checkout ramp",
    description:
      "Gradual traffic acceleration peaking across the midpoint boundary before tapering off.",
    defaultLimit: 22,
    defaultWindowSec: 10,
    defaultBurst: 18,
    defaultTotalRequests: 54,
  },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateTrafficEvents(input: SimulationInput): {
  events: RequestEvent[];
  durationMs: number;
  windowBoundariesMs: number[];
} {
  const windowMs = input.windowSec * 1000;
  const durationMs = windowMs * 2;
  const rng = mulberry32(
    input.limitPerWindow * 131 + input.windowSec * 37 + input.totalRequests * 17
  );
  const events: RequestEvent[] = [];

  if (input.patternId === "boundary_double_spike") {
    const spikeEachSide = Math.max(4, Math.floor(input.totalRequests * 0.42));
    const ambientCount = Math.max(2, input.totalRequests - spikeEachSide * 2);

    for (let i = 0; i < ambientCount; i++) {
      const ts = Math.round(
        (i / Math.max(1, ambientCount)) * (windowMs * 0.72) + rng() * 180
      );
      events.push({ seq: 0, timestampMs: Math.min(durationMs - 10, ts), source: "baseline" });
    }
    // Just before window boundary (88% to 99% of window 1)
    for (let i = 0; i < spikeEachSide; i++) {
      const frac = 0.88 + (i / Math.max(1, spikeEachSide)) * 0.11;
      events.push({
        seq: 0,
        timestampMs: Math.round(windowMs * frac),
        source: "boundary_burst",
      });
    }
    // Immediately after window boundary (101% to 112% of window 1)
    for (let i = 0; i < spikeEachSide; i++) {
      const frac = 1.01 + (i / Math.max(1, spikeEachSide)) * 0.11;
      events.push({
        seq: 0,
        timestampMs: Math.round(windowMs * frac),
        source: "boundary_burst",
      });
    }
  } else if (input.patternId === "ddos_micro_burst") {
    const burstCount = Math.max(8, Math.floor(input.totalRequests * 0.65));
    const ambientCount = Math.max(4, input.totalRequests - burstCount);
    for (let i = 0; i < ambientCount; i++) {
      events.push({
        seq: 0,
        timestampMs: Math.round((i / Math.max(1, ambientCount)) * (durationMs - 200) + 80),
        source: "baseline",
      });
    }
    const burstStart = Math.round(windowMs * 0.45);
    const burstSpan = Math.min(1500, Math.round(windowMs * 0.18));
    for (let i = 0; i < burstCount; i++) {
      events.push({
        seq: 0,
        timestampMs: Math.round(burstStart + (i / Math.max(1, burstCount)) * burstSpan),
        source: "boundary_burst",
      });
    }
  } else if (input.patternId === "retry_storm") {
    const waves = 4;
    const perWave = Math.max(3, Math.floor(input.totalRequests / waves));
    for (let w = 0; w < waves; w++) {
      const waveCenter = Math.round(((w + 0.5) / waves) * durationMs);
      for (let i = 0; i < perWave; i++) {
        const offset = Math.round((rng() - 0.5) * 480);
        const ts = Math.max(20, Math.min(durationMs - 20, waveCenter + offset));
        events.push({
          seq: 0,
          timestampMs: ts,
          source: w === 1 || w === 2 ? "boundary_burst" : "baseline",
        });
      }
    }
  } else {
    // flash_sale_ramp
    for (let i = 0; i < input.totalRequests; i++) {
      const u = (i + 0.5) / input.totalRequests;
      // Bell-like concentration around the window boundary
      const skewed = 0.5 + Math.sin((u - 0.5) * Math.PI) * 0.46;
      const ts = Math.max(
        20,
        Math.min(durationMs - 20, Math.round(skewed * durationMs + (rng() - 0.5) * 160))
      );
      events.push({
        seq: 0,
        timestampMs: ts,
        source: Math.abs(ts - windowMs) < windowMs * 0.18 ? "boundary_burst" : "baseline",
      });
    }
  }

  if (typeof input.extraSpikeAtMs === "number" && Number.isFinite(input.extraSpikeAtMs)) {
    const center = Math.max(100, Math.min(durationMs - 100, input.extraSpikeAtMs));
    const spikeSize = Math.max(6, Math.round(input.limitPerWindow * 0.5));
    for (let i = 0; i < spikeSize; i++) {
      events.push({
        seq: 0,
        timestampMs: Math.min(durationMs - 10, center + i * 28),
        source: "manual_spike",
      });
    }
  }

  events.sort((a, b) => a.timestampMs - b.timestampMs);
  events.forEach((ev, idx) => {
    ev.seq = idx + 1;
  });

  return {
    events,
    durationMs,
    windowBoundariesMs: [0, windowMs, durationMs],
  };
}

function computeRollingPeak(
  decisions: DecisionPoint[],
  windowMs: number,
  limit: number
): { peak: number; leakIndices: Set<number> } {
  const allowedPoints = decisions.filter((d) => d.allowed);
  let peak = 0;
  const leakIndices = new Set<number>();
  let left = 0;

  for (let right = 0; right < allowedPoints.length; right++) {
    while (allowedPoints[right].timestampMs - allowedPoints[left].timestampMs >= windowMs) {
      left++;
    }
    const countInWindow = right - left + 1;
    if (countInWindow > peak) {
      peak = countInWindow;
    }
    if (countInWindow > limit) {
      leakIndices.add(allowedPoints[right].seq);
    }
  }
  return { peak, leakIndices };
}

function getRedisLua(id: AlgorithmId, limit: number, windowSec: number, burst: number): string {
  if (id === "fixed_window") {
    return [
      "-- Fixed Window Counter (O(1) memory, vulnerable to 2x boundary bursts)",
      "local key = KEYS[1] .. ':' .. math.floor(tonumber(ARGV[1]) / tonumber(ARGV[2]))",
      "local current = redis.call('INCR', key)",
      "if current == 1 then redis.call('EXPIRE', key, tonumber(ARGV[2])) end",
      `if current > ${limit} then return {0, 0} end`,
      `return {1, ${limit} - current}`,
    ].join("\n");
  }
  if (id === "sliding_log") {
    return [
      "-- Sliding Window Log (Exact zero-leak precision, O(N) sorted-set memory)",
      "local key = KEYS[1]",
      `local now = tonumber(ARGV[1]); local window = ${windowSec * 1000}`,
      "redis.call('ZREMRANGEBYSCORE', key, 0, now - window)",
      "local count = redis.call('ZCARD', key)",
      `if count >= ${limit} then return {0, 0} end`,
      "redis.call('ZADD', key, now, now .. '-' .. ARGV[2])",
      `redis.call('PEXPIRE', key, window)`,
      `return {1, ${limit} - count - 1}`,
    ].join("\n");
  }
  if (id === "sliding_counter") {
    return [
      "-- Sliding Window Counter (O(1) memory, weighted boundary protection)",
      "local cur_key, prev_key = KEYS[1], KEYS[2]",
      "local weight = tonumber(ARGV[1]) -- fraction of previous window overlapping now",
      "local prev = tonumber(redis.call('GET', prev_key) or '0')",
      "local curr = tonumber(redis.call('GET', cur_key) or '0')",
      "local est = math.floor(prev * weight) + curr",
      `if est >= ${limit} then return {0, 0} end`,
      "redis.call('INCR', cur_key)",
      `redis.call('EXPIRE', cur_key, ${windowSec * 2})`,
      `return {1, ${limit} - est - 1}`,
    ].join("\n");
  }
  const refillPerSec = Number((limit / windowSec).toFixed(2));
  return [
    `-- Token Bucket (Burst=${burst}, Refill=${refillPerSec} tok/s, O(1) hash memory)`,
    "local key = KEYS[1]",
    `local capacity, rate, now = ${burst}, ${refillPerSec}, tonumber(ARGV[1])`,
    "local data = redis.call('HMGET', key, 'tokens', 'ts')",
    "local tokens = tonumber(data[1]) or capacity",
    "local last_ts = tonumber(data[2]) or now",
    "tokens = math.min(capacity, tokens + ((now - last_ts) / 1000.0) * rate)",
    "if tokens < 1 then return {0, 0} end",
    "tokens = tokens - 1",
    "redis.call('HMSET', key, 'tokens', tokens, 'ts', now)",
    `redis.call('EXPIRE', key, ${windowSec * 2})`,
    "return {1, math.floor(tokens)}",
  ].join("\n");
}

function runFixedWindow(
  events: RequestEvent[],
  limit: number,
  windowSec: number,
  burst: number
): AlgorithmResult {
  const windowMs = windowSec * 1000;
  const counts = new Map<number, number>();
  const decisions: DecisionPoint[] = [];

  for (const ev of events) {
    const bucket = Math.floor(ev.timestampMs / windowMs);
    const current = counts.get(bucket) ?? 0;
    const allowed = current < limit;
    if (allowed) {
      counts.set(bucket, current + 1);
    }
    decisions.push({
      seq: ev.seq,
      timestampMs: ev.timestampMs,
      allowed,
      isBoundaryLeak: false,
      remainingAfter: Math.max(0, limit - (counts.get(bucket) ?? 0)),
    });
  }

  const { peak, leakIndices } = computeRollingPeak(decisions, windowMs, limit);
  decisions.forEach((d) => {
    if (leakIndices.has(d.seq)) d.isBoundaryLeak = true;
  });

  const allowedCount = decisions.filter((d) => d.allowed).length;
  const leakRatio = Number((peak / limit).toFixed(2));

  return {
    id: "fixed_window",
    name: "Fixed Window Counter",
    shortName: "Fixed Window",
    memoryComplexity: "O(1) per key",
    allowedCount,
    rejectedCount: decisions.length - allowedCount,
    peakRollingWindow: peak,
    leakRatio,
    boundaryLeakCount: leakIndices.size,
    decisions,
    redisLua: getRedisLua("fixed_window", limit, windowSec, burst),
    verdictNote:
      leakIndices.size > 0
        ? `Allowed ${peak} requests inside a single rolling ${windowSec}s span (${leakRatio}x limit) across the window edge.`
        : `Kept rolling throughput within ${limit} req/${windowSec}s under this traffic shape.`,
  };
}

function runSlidingLog(
  events: RequestEvent[],
  limit: number,
  windowSec: number,
  burst: number
): AlgorithmResult {
  const windowMs = windowSec * 1000;
  const log: number[] = [];
  const decisions: DecisionPoint[] = [];

  for (const ev of events) {
    const cutoff = ev.timestampMs - windowMs;
    while (log.length > 0 && log[0] <= cutoff) {
      log.shift();
    }
    const allowed = log.length < limit;
    if (allowed) {
      log.push(ev.timestampMs);
    }
    decisions.push({
      seq: ev.seq,
      timestampMs: ev.timestampMs,
      allowed,
      isBoundaryLeak: false,
      remainingAfter: Math.max(0, limit - log.length),
    });
  }

  const { peak, leakIndices } = computeRollingPeak(decisions, windowMs, limit);
  const allowedCount = decisions.filter((d) => d.allowed).length;
  const leakRatio = Number((peak / limit).toFixed(2));

  return {
    id: "sliding_log",
    name: "Sliding Window Log",
    shortName: "Sliding Log",
    memoryComplexity: "O(N) timestamps",
    allowedCount,
    rejectedCount: decisions.length - allowedCount,
    peakRollingWindow: peak,
    leakRatio,
    boundaryLeakCount: leakIndices.size,
    decisions,
    redisLua: getRedisLua("sliding_log", limit, windowSec, burst),
    verdictNote: `Zero boundary leakage (exact peak ${peak}/${limit}), trading extra Redis Sorted Set memory per allowed request.`,
  };
}

function runSlidingCounter(
  events: RequestEvent[],
  limit: number,
  windowSec: number,
  burst: number
): AlgorithmResult {
  const windowMs = windowSec * 1000;
  const counts = new Map<number, number>();
  const decisions: DecisionPoint[] = [];

  for (const ev of events) {
    const bucket = Math.floor(ev.timestampMs / windowMs);
    const elapsedInBucket = ev.timestampMs - bucket * windowMs;
    const prevWeight = Math.max(0, 1 - elapsedInBucket / windowMs);
    const prevCount = counts.get(bucket - 1) ?? 0;
    const currCount = counts.get(bucket) ?? 0;
    const estimated = Math.floor(prevCount * prevWeight) + currCount;

    const allowed = estimated < limit;
    if (allowed) {
      counts.set(bucket, currCount + 1);
    }
    decisions.push({
      seq: ev.seq,
      timestampMs: ev.timestampMs,
      allowed,
      isBoundaryLeak: false,
      remainingAfter: Math.max(0, limit - (estimated + (allowed ? 1 : 0))),
    });
  }

  const { peak, leakIndices } = computeRollingPeak(decisions, windowMs, limit);
  decisions.forEach((d) => {
    if (leakIndices.has(d.seq)) d.isBoundaryLeak = true;
  });

  const allowedCount = decisions.filter((d) => d.allowed).length;
  const leakRatio = Number((peak / limit).toFixed(2));

  return {
    id: "sliding_counter",
    name: "Sliding Window Counter",
    shortName: "Sliding Counter",
    memoryComplexity: "O(1) (2 counters)",
    allowedCount,
    rejectedCount: decisions.length - allowedCount,
    peakRollingWindow: peak,
    leakRatio,
    boundaryLeakCount: leakIndices.size,
    decisions,
    redisLua: getRedisLua("sliding_counter", limit, windowSec, burst),
    verdictNote:
      leakIndices.size === 0
        ? `Neutralized boundary burst in O(1) memory (peak ${peak}/${limit}) using weighted overlap.`
        : `Kept O(1) memory with minor ${leakIndices.size}-req weighted estimation variance (peak ${peak}/${limit}).`,
  };
}

function runTokenBucket(
  events: RequestEvent[],
  limit: number,
  windowSec: number,
  burst: number
): AlgorithmResult {
  const windowMs = windowSec * 1000;
  const capacity = Math.max(1, burst);
  const refillPerMs = limit / windowMs;
  let tokens = capacity;
  let lastTs = 0;
  const decisions: DecisionPoint[] = [];

  for (const ev of events) {
    const dt = Math.max(0, ev.timestampMs - lastTs);
    tokens = Math.min(capacity, tokens + dt * refillPerMs);
    lastTs = ev.timestampMs;

    const allowed = tokens >= 1;
    if (allowed) {
      tokens -= 1;
    }
    decisions.push({
      seq: ev.seq,
      timestampMs: ev.timestampMs,
      allowed,
      isBoundaryLeak: false,
      remainingAfter: Math.floor(tokens),
    });
  }

  const { peak, leakIndices } = computeRollingPeak(decisions, windowMs, limit);
  decisions.forEach((d) => {
    if (leakIndices.has(d.seq)) d.isBoundaryLeak = true;
  });

  const allowedCount = decisions.filter((d) => d.allowed).length;
  const leakRatio = Number((peak / limit).toFixed(2));

  return {
    id: "token_bucket",
    name: "Token Bucket",
    shortName: "Token Bucket",
    memoryComplexity: "O(1) (2 fields)",
    allowedCount,
    rejectedCount: decisions.length - allowedCount,
    peakRollingWindow: peak,
    leakRatio,
    boundaryLeakCount: leakIndices.size,
    decisions,
    redisLua: getRedisLua("token_bucket", limit, windowSec, burst),
    verdictNote: `Absorbs controlled bursts up to ${capacity} tokens, then paces traffic at ${(limit / windowSec).toFixed(1)} req/s.`,
  };
}

export function runArenaSimulation(rawInput: Partial<SimulationInput>): SimulationResult {
  const pattern =
    TRAFFIC_PATTERNS.find((p) => p.id === rawInput.patternId) ?? TRAFFIC_PATTERNS[0];

  const input: SimulationInput = {
    patternId: pattern.id,
    limitPerWindow: Math.max(
      4,
      Math.min(100, Math.round(Number(rawInput.limitPerWindow ?? pattern.defaultLimit)))
    ),
    windowSec: Math.max(
      4,
      Math.min(30, Math.round(Number(rawInput.windowSec ?? pattern.defaultWindowSec)))
    ),
    burstCapacity: Math.max(
      2,
      Math.min(80, Math.round(Number(rawInput.burstCapacity ?? pattern.defaultBurst)))
    ),
    totalRequests: Math.max(
      12,
      Math.min(120, Math.round(Number(rawInput.totalRequests ?? pattern.defaultTotalRequests)))
    ),
    extraSpikeAtMs:
      typeof rawInput.extraSpikeAtMs === "number" ? rawInput.extraSpikeAtMs : null,
  };

  const { events, durationMs, windowBoundariesMs } = generateTrafficEvents(input);
  const algorithms: AlgorithmResult[] = [
    runFixedWindow(events, input.limitPerWindow, input.windowSec, input.burstCapacity),
    runSlidingLog(events, input.limitPerWindow, input.windowSec, input.burstCapacity),
    runSlidingCounter(events, input.limitPerWindow, input.windowSec, input.burstCapacity),
    runTokenBucket(events, input.limitPerWindow, input.windowSec, input.burstCapacity),
  ];

  // Pick winning algorithm: prefer O(1) zero-leak (Sliding Counter), else Token Bucket if zero leak, else Sliding Log
  const slidingCounter = algorithms[2];
  const tokenBucket = algorithms[3];
  const slidingLog = algorithms[1];
  const fixedWindow = algorithms[0];

  let winner = slidingLog;
  if (slidingCounter.boundaryLeakCount === 0) {
    winner = slidingCounter;
  } else if (tokenBucket.boundaryLeakCount === 0 && input.patternId === "ddos_micro_burst") {
    winner = tokenBucket;
  }

  return {
    input,
    patternLabel: pattern.label,
    durationMs,
    windowBoundariesMs,
    events,
    algorithms,
    fixedWindowLeakRatio: fixedWindow.leakRatio,
    winningAlgorithm: winner.id,
    winningAlgorithmName: winner.name,
  };
}
