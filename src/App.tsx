import React, { useEffect, useMemo, useState } from "react";
import {
  TRAFFIC_PATTERNS,
  runArenaSimulation,
  type AlgorithmId,
  type SimulationResult,
} from "../shared/engine";

interface SavedRun {
  id: number;
  patternId: string;
  patternLabel: string;
  limitPerWindow: number;
  windowSec: number;
  burstCapacity: number;
  totalRequests: number;
  fixedWindowLeakRatio: number;
  winningAlgorithm: string;
  createdAt: string;
}

export default function App() {
  const defaultPattern = TRAFFIC_PATTERNS[0];
  const [patternId, setPatternId] = useState(defaultPattern.id);
  const [limitPerWindow, setLimitPerWindow] = useState(defaultPattern.defaultLimit);
  const [windowSec, setWindowSec] = useState(defaultPattern.defaultWindowSec);
  const [burstCapacity, setBurstCapacity] = useState(defaultPattern.defaultBurst);
  const [totalRequests, setTotalRequests] = useState(defaultPattern.defaultTotalRequests);
  const [extraSpikeAtMs, setExtraSpikeAtMs] = useState<number | null>(null);
  const [persist, setPersist] = useState(true);

  const [storageMode, setStorageMode] = useState<"postgres" | "memory" | "checking">("checking");
  const [result, setResult] = useState<SimulationResult>(() =>
    runArenaSimulation({
      patternId: defaultPattern.id,
      limitPerWindow: defaultPattern.defaultLimit,
      windowSec: defaultPattern.defaultWindowSec,
      burstCapacity: defaultPattern.defaultBurst,
      totalRequests: defaultPattern.defaultTotalRequests,
    })
  );
  const [selectedLuaAlgo, setSelectedLuaAlgo] = useState<AlgorithmId>("sliding_counter");
  const [runs, setRuns] = useState<SavedRun[]>([]);
  const [running, setRunning] = useState(false);
  const [copiedLua, setCopiedLua] = useState(false);

  const currentPattern = useMemo(
    () => TRAFFIC_PATTERNS.find((p) => p.id === patternId) ?? TRAFFIC_PATTERNS[0],
    [patternId]
  );

  const selectedAlgoResult = useMemo(
    () => result.algorithms.find((a) => a.id === selectedLuaAlgo) ?? result.algorithms[2],
    [result, selectedLuaAlgo]
  );

  async function refreshRuns() {
    try {
      const res = await fetch("/api/runs?limit=8");
      if (!res.ok) return;
      const data = await res.json();
      setStorageMode(data.storageMode === "postgres" ? "postgres" : "memory");
      setRuns(Array.isArray(data.runs) ? data.runs : []);
    } catch {
      setStorageMode("memory");
    }
  }

  async function executeSimulation(overrides?: {
    patternId?: string;
    limitPerWindow?: number;
    windowSec?: number;
    burstCapacity?: number;
    totalRequests?: number;
    extraSpikeAtMs?: number | null;
    persist?: boolean;
  }) {
    const payload = {
      patternId: overrides?.patternId ?? patternId,
      limitPerWindow: overrides?.limitPerWindow ?? limitPerWindow,
      windowSec: overrides?.windowSec ?? windowSec,
      burstCapacity: overrides?.burstCapacity ?? burstCapacity,
      totalRequests: overrides?.totalRequests ?? totalRequests,
      extraSpikeAtMs:
        overrides && "extraSpikeAtMs" in overrides ? overrides.extraSpikeAtMs : extraSpikeAtMs,
      persist: overrides?.persist ?? persist,
    };

    setRunning(true);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        setStorageMode(data.storageMode === "postgres" ? "postgres" : "memory");
        setResult(data.result);
        setSelectedLuaAlgo(data.result.winningAlgorithm);
        await refreshRuns();
      } else {
        setResult(runArenaSimulation(payload));
      }
    } catch {
      setResult(runArenaSimulation(payload));
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setStorageMode(d.storageMode === "postgres" ? "postgres" : "memory"))
      .catch(() => setStorageMode("memory"));
    refreshRuns();
  }, []);

  function handlePatternChange(nextId: string) {
    const next = TRAFFIC_PATTERNS.find((p) => p.id === nextId) ?? TRAFFIC_PATTERNS[0];
    setPatternId(next.id);
    setLimitPerWindow(next.defaultLimit);
    setWindowSec(next.defaultWindowSec);
    setBurstCapacity(next.defaultBurst);
    setTotalRequests(next.defaultTotalRequests);
    setExtraSpikeAtMs(null);
    setResult(
      runArenaSimulation({
        patternId: next.id,
        limitPerWindow: next.defaultLimit,
        windowSec: next.defaultWindowSec,
        burstCapacity: next.defaultBurst,
        totalRequests: next.defaultTotalRequests,
      })
    );
  }

  function handleInjectManualSpike() {
    const boundaryMs = windowSec * 1000;
    const nextSpike = extraSpikeAtMs === null ? boundaryMs - 250 : null;
    setExtraSpikeAtMs(nextSpike);
    executeSimulation({ extraSpikeAtMs: nextSpike, persist: false });
  }

  function handleCopyLua() {
    navigator.clipboard?.writeText(selectedAlgoResult.redisLua);
    setCopiedLua(true);
    setTimeout(() => setCopiedLua(false), 1800);
  }

  const fixedAlgo = result.algorithms[0];
  const winnerAlgo =
    result.algorithms.find((a) => a.id === result.winningAlgorithm) ?? result.algorithms[2];

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#101828]">
      <header className="sticky top-0 z-20 border-b border-[#E4E7EC] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <a href="#arena" className="text-lg font-bold tracking-tight text-[#101828]">
            Rate Limit Arena
          </a>
          <nav aria-label="Workspace navigation" className="hidden items-center gap-6 text-[15px] text-[#475467] sm:flex">
            <a href="#arena" className="transition-colors duration-150 hover:text-[#101828]">
              Arena
            </a>
            <a href="#matrix" className="transition-colors duration-150 hover:text-[#101828]">
              Comparison
            </a>
            <a href="#lua" className="transition-colors duration-150 hover:text-[#101828]">
              Redis Lua
            </a>
            <a href="#history" className="transition-colors duration-150 hover:text-[#101828]">
              Run log
            </a>
          </nav>
          <div className="text-[13px] font-medium text-[#475467]">
            {storageMode === "postgres"
              ? "PostgreSQL (all_projects / rate_limit_arena)"
              : storageMode === "memory"
              ? "In-memory mode (offline fallback)"
              : "Checking database..."}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-5 py-7">
        <section
          id="arena"
          aria-label="Rate limiter configuration and synchronized 4-algorithm timeline"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 lg:col-span-5">
            <h1 className="text-[28px] font-bold leading-tight tracking-tight text-[#101828]">
              Expose rate-limiter boundary leaks before production
            </h1>
            <p className="mt-2.5 text-[15px] leading-relaxed text-[#475467]">
              Fire identical traffic bursts across four rate-limiting algorithms side by side to measure 2x window-edge spikes, 429 throttle accuracy, and memory cost.
            </p>

            <div className="mt-5 space-y-4">
              <label className="block">
                <span className="block text-[13px] font-medium text-[#475467]">
                  Traffic attack pattern
                </span>
                <select
                  value={patternId}
                  onChange={(e) => handlePatternChange(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[15px] text-[#101828] focus:border-[#1D4ED8] focus:outline-none"
                >
                  {TRAFFIC_PATTERNS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <span className="mt-1.5 block text-[13px] text-[#475467]">
                  {currentPattern.description}
                </span>
              </label>

              <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                <label className="block">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-[#475467]">Quota limit</span>
                    <span className="font-mono font-medium tabular-nums text-[#101828]">
                      {limitPerWindow} req
                    </span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={45}
                    step={2}
                    value={limitPerWindow}
                    onChange={(e) => setLimitPerWindow(Number(e.target.value))}
                    className="mt-2 w-full accent-[#1D4ED8]"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-[#475467]">Window duration</span>
                    <span className="font-mono font-medium tabular-nums text-[#101828]">
                      {windowSec}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={20}
                    step={1}
                    value={windowSec}
                    onChange={(e) => setWindowSec(Number(e.target.value))}
                    className="mt-2 w-full accent-[#1D4ED8]"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-[#475467]">Token bucket burst</span>
                    <span className="font-mono font-medium tabular-nums text-[#101828]">
                      {burstCapacity} tokens
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={36}
                    step={2}
                    value={burstCapacity}
                    onChange={(e) => setBurstCapacity(Number(e.target.value))}
                    className="mt-2 w-full accent-[#1D4ED8]"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-[#475467]">Total requests</span>
                    <span className="font-mono font-medium tabular-nums text-[#101828]">
                      {totalRequests} req
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={90}
                    step={2}
                    value={totalRequests}
                    onChange={(e) => setTotalRequests(Number(e.target.value))}
                    className="mt-2 w-full accent-[#1D4ED8]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E7EC] pt-4">
                <div className="space-y-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[#475467]">
                    <input
                      type="checkbox"
                      checked={extraSpikeAtMs !== null}
                      onChange={handleInjectManualSpike}
                      className="h-4 w-4 rounded border-[#D0D5DD] accent-[#D97706]"
                    />
                    <span>Inject extra boundary spike at T={windowSec}s</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[#475467]">
                    <input
                      type="checkbox"
                      checked={persist}
                      onChange={(e) => setPersist(e.target.checked)}
                      className="h-4 w-4 rounded border-[#D0D5DD] accent-[#1D4ED8]"
                    />
                    <span>Save benchmark to PostgreSQL</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={running}
                  onClick={() => executeSimulation()}
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-[15px] font-semibold text-white transition-colors duration-150 hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  {running ? "Running..." : "Run benchmark"}
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 lg:col-span-7">
            <div className="grid grid-cols-2 gap-4 border-b border-[#E4E7EC] pb-5 sm:grid-cols-4">
              <div>
                <div className="text-[13px] text-[#475467]">Fixed-window peak</div>
                <div
                  className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                    fixedAlgo.leakRatio > 1 ? "text-[#D97706]" : "text-[#0F766E]"
                  }`}
                >
                  {fixedAlgo.leakRatio.toFixed(2)}x
                </div>
              </div>
              <div>
                <div className="text-[13px] text-[#475467]">Boundary leaked</div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#101828]">
                  {fixedAlgo.boundaryLeakCount} req
                </div>
              </div>
              <div>
                <div className="text-[13px] text-[#475467]">Recommended</div>
                <div className="mt-1 text-lg font-bold leading-snug text-[#1D4ED8]">
                  {winnerAlgo.shortName}
                </div>
              </div>
              <div>
                <div className="text-[13px] text-[#475467]">Stream size</div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#101828]">
                  {result.events.length} req
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-[#101828]">
                Synchronized 4-algorithm timeline (2 windows)
              </h2>
              <div className="flex flex-wrap items-center gap-4 text-[13px] text-[#475467]">
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#0F766E]" />
                  Allowed (200)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#D97706]" />
                  Boundary leak
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#DC2626]" />
                  Throttled (429)
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {result.algorithms.map((algo) => (
                <div key={algo.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-semibold text-[#101828]">{algo.name}</span>
                    <span className="font-mono tabular-nums text-[#475467]">
                      Peak {algo.peakRollingWindow}/{result.input.limitPerWindow} ({algo.leakRatio.toFixed(2)}x) · {algo.allowedCount} ok / {algo.rejectedCount} 429
                    </span>
                  </div>
                  <div className="relative h-9 w-full overflow-hidden rounded-lg border border-[#E4E7EC] bg-[#F8FAFC]">
                    <div
                      className="pointer-events-none absolute inset-y-0 left-1/2 w-px border-l border-dashed border-[#64748B]"
                      title={`Window boundary at ${result.input.windowSec}s`}
                    />
                    {algo.decisions.map((d) => {
                      const leftPct = (d.timestampMs / result.durationMs) * 100;
                      const barColor = !d.allowed
                        ? "bg-[#DC2626]"
                        : d.isBoundaryLeak
                        ? "bg-[#D97706]"
                        : "bg-[#0F766E]";
                      const barHeight = !d.allowed ? "h-4 bottom-0" : "h-7 bottom-0";
                      return (
                        <div
                          key={d.seq}
                          style={{ left: `${Math.min(99, leftPct)}%` }}
                          className={`absolute w-[4px] rounded-t-sm ${barColor} ${barHeight}`}
                          title={`#${d.seq} at ${(d.timestampMs / 1000).toFixed(2)}s: ${
                            !d.allowed
                              ? "429 Throttled"
                              : d.isBoundaryLeak
                              ? "Allowed (Boundary Leak > limit)"
                              : "200 Allowed"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="flex justify-between font-mono text-[13px] text-[#475467]">
                <span>0s (Window 1)</span>
                <span>{result.input.windowSec}s boundary</span>
                <span>{result.input.windowSec * 2}s (Window 2)</span>
              </div>
            </div>

            <p className="mt-4 rounded-lg bg-[#F8FAFC] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#475467]">
              {fixedAlgo.verdictNote} {winnerAlgo.name}: {winnerAlgo.verdictNote}
            </p>
          </div>
        </section>

        <section
          id="matrix"
          className="rounded-xl border border-[#E4E7EC] bg-white p-6"
        >
          <h2 className="text-lg font-semibold text-[#101828]">
            Algorithm comparison matrix
          </h2>
          <p className="mt-1 text-[15px] text-[#475467]">
            Side-by-side accuracy, rolling-window peak throughput, and Redis memory footprint under the exact same request trace.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
              <thead>
                <tr className="border-b border-[#E4E7EC] text-[13px] font-medium text-[#475467]">
                  <th className="py-2.5 pr-4">Algorithm</th>
                  <th className="py-2.5 pr-4">Allowed / 429</th>
                  <th className="py-2.5 pr-4">Rolling peak</th>
                  <th className="py-2.5 pr-4">Leak ratio</th>
                  <th className="py-2.5 pr-4">Memory</th>
                  <th className="py-2.5">Engineering trade-off</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {result.algorithms.map((algo) => (
                  <tr key={algo.id}>
                    <td className="py-3 pr-4 font-semibold text-[#101828]">{algo.name}</td>
                    <td className="py-3 pr-4 font-mono text-[13px] tabular-nums text-[#101828]">
                      {algo.allowedCount} / {algo.rejectedCount}
                    </td>
                    <td className="py-3 pr-4 font-mono text-[13px] tabular-nums text-[#101828]">
                      {algo.peakRollingWindow} req
                    </td>
                    <td
                      className={`py-3 pr-4 font-mono text-[13px] font-semibold tabular-nums ${
                        algo.leakRatio > 1 ? "text-[#D97706]" : "text-[#0F766E]"
                      }`}
                    >
                      {algo.leakRatio.toFixed(2)}x
                    </td>
                    <td className="py-3 pr-4 font-mono text-[13px] text-[#475467]">
                      {algo.memoryComplexity}
                    </td>
                    <td className="py-3 text-[13px] text-[#475467]">{algo.verdictNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          id="lua"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-[#101828]">
                Atomic Redis Lua implementation
              </h2>
              <button
                type="button"
                onClick={handleCopyLua}
                className="text-[13px] font-semibold text-[#1D4ED8] transition-colors duration-150 hover:text-[#1E40AF]"
              >
                {copiedLua ? "Copied" : "Copy Lua"}
              </button>
            </div>
            <div
              role="tablist"
              aria-label="Select Redis Lua algorithm"
              className="mt-3 inline-flex flex-wrap rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-1"
            >
              {result.algorithms.map((algo) => {
                const active = algo.id === selectedLuaAlgo;
                return (
                  <button
                    key={algo.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedLuaAlgo(algo.id)}
                    className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors duration-150 ${
                      active
                        ? "bg-white text-[#101828] shadow-sm"
                        : "text-[#475467] hover:text-[#101828]"
                    }`}
                  >
                    {algo.shortName}
                  </button>
                );
              })}
            </div>
            <pre className="mt-4 overflow-x-auto rounded-lg bg-[#0F172A] p-4 font-mono text-[13px] leading-relaxed text-[#E2E8F0]">
              {selectedAlgoResult.redisLua}
            </pre>
          </div>

          <div
            id="history"
            className="rounded-xl border border-[#E4E7EC] bg-white p-6 lg:col-span-5"
          >
            <h2 className="text-lg font-semibold text-[#101828]">
              Recent benchmark runs
            </h2>
            <p className="mt-1 text-[13px] text-[#475467]">
              Stored in BranchLah PostgreSQL (all_projects / rate_limit_arena). Click any row to replay its parameters.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#E4E7EC] font-medium text-[#475467]">
                    <th className="py-2 pr-2">Pattern</th>
                    <th className="py-2 pr-2">Fixed leak</th>
                    <th className="py-2">Winner</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7]">
                  {runs.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-4 text-[#475467]">
                        No runs saved yet. Click Run benchmark to persist your first run.
                      </td>
                    </tr>
                  ) : (
                    runs.map((run) => (
                      <tr
                        key={run.id}
                        onClick={() => {
                          setPatternId(run.patternId);
                          setLimitPerWindow(run.limitPerWindow);
                          setWindowSec(run.windowSec);
                          setBurstCapacity(run.burstCapacity);
                          setTotalRequests(run.totalRequests);
                          setExtraSpikeAtMs(null);
                          executeSimulation({
                            patternId: run.patternId,
                            limitPerWindow: run.limitPerWindow,
                            windowSec: run.windowSec,
                            burstCapacity: run.burstCapacity,
                            totalRequests: run.totalRequests,
                            extraSpikeAtMs: null,
                            persist: false,
                          });
                        }}
                        className="cursor-pointer transition-colors duration-150 hover:bg-[#F8FAFC]"
                      >
                        <td className="py-2.5 pr-2 font-medium text-[#101828]">
                          {run.patternLabel.split(" (")[0]}
                        </td>
                        <td
                          className={`py-2.5 pr-2 font-mono font-semibold tabular-nums ${
                            run.fixedWindowLeakRatio > 1 ? "text-[#D97706]" : "text-[#0F766E]"
                          }`}
                        >
                          {run.fixedWindowLeakRatio.toFixed(2)}x
                        </td>
                        <td className="py-2.5 text-[#475467]">{run.winningAlgorithm}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
