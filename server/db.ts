import fs from "fs";
import path from "path";
import { Pool } from "pg";
import type { SimulationResult } from "../shared/engine";

export interface SavedRunRecord {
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

export class ArenaRepository {
  private pool: Pool | null = null;
  private memoryRuns: SavedRunRecord[] = [];
  private nextId = 1;
  public mode: "postgres" | "memory" = "memory";

  constructor(private readonly databaseUrl: string, private readonly poolMax: number) {
    if (databaseUrl) {
      this.pool = new Pool({
        connectionString: databaseUrl,
        max: Math.max(1, Math.min(4, poolMax)),
        connectionTimeoutMillis: 6000,
        idleTimeoutMillis: 15000,
      });
    }
  }

  async initSchema(): Promise<{ mode: "postgres" | "memory"; error?: string }> {
    if (!this.pool) {
      this.mode = "memory";
      return { mode: "memory" };
    }
    try {
      const migrationPath = path.resolve(process.cwd(), "migrations", "001_init.sql");
      const sql = fs.readFileSync(migrationPath, "utf-8");
      await this.pool.query(sql);
      this.mode = "postgres";
      return { mode: "postgres" };
    } catch (err) {
      this.mode = "memory";
      return {
        mode: "memory",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async saveRun(result: SimulationResult): Promise<SavedRunRecord> {
    if (this.mode === "postgres" && this.pool) {
      try {
        const res = await this.pool.query(
          `INSERT INTO rate_limit_arena.simulation_runs (
             pattern_id, pattern_label, limit_per_window, window_sec,
             burst_capacity, total_requests, fixed_window_leak_ratio,
             winning_algorithm, summary_json
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
           RETURNING id, pattern_id, pattern_label, limit_per_window, window_sec,
                     burst_capacity, total_requests, fixed_window_leak_ratio,
                     winning_algorithm, created_at`,
          [
            result.input.patternId,
            result.patternLabel,
            result.input.limitPerWindow,
            result.input.windowSec,
            result.input.burstCapacity,
            result.events.length,
            result.fixedWindowLeakRatio,
            result.winningAlgorithmName,
            JSON.stringify({
              fixedWindowLeakRatio: result.fixedWindowLeakRatio,
              winningAlgorithm: result.winningAlgorithm,
              algorithms: result.algorithms.map((a) => ({
                id: a.id,
                allowedCount: a.allowedCount,
                rejectedCount: a.rejectedCount,
                peakRollingWindow: a.peakRollingWindow,
                leakRatio: a.leakRatio,
              })),
            }),
          ]
        );
        const row = res.rows[0];
        return {
          id: row.id,
          patternId: row.pattern_id,
          patternLabel: row.pattern_label,
          limitPerWindow: row.limit_per_window,
          windowSec: row.window_sec,
          burstCapacity: row.burst_capacity,
          totalRequests: row.total_requests,
          fixedWindowLeakRatio: Number(row.fixed_window_leak_ratio),
          winningAlgorithm: row.winning_algorithm,
          createdAt: new Date(row.created_at).toISOString(),
        };
      } catch {
        this.mode = "memory";
      }
    }

    const record: SavedRunRecord = {
      id: this.nextId++,
      patternId: result.input.patternId,
      patternLabel: result.patternLabel,
      limitPerWindow: result.input.limitPerWindow,
      windowSec: result.input.windowSec,
      burstCapacity: result.input.burstCapacity,
      totalRequests: result.events.length,
      fixedWindowLeakRatio: result.fixedWindowLeakRatio,
      winningAlgorithm: result.winningAlgorithmName,
      createdAt: new Date().toISOString(),
    };
    this.memoryRuns.unshift(record);
    return record;
  }

  async listRuns(limit = 10): Promise<SavedRunRecord[]> {
    const safeLimit = Math.max(1, Math.min(30, limit));
    if (this.mode === "postgres" && this.pool) {
      try {
        const res = await this.pool.query(
          `SELECT id, pattern_id, pattern_label, limit_per_window, window_sec,
                  burst_capacity, total_requests, fixed_window_leak_ratio,
                  winning_algorithm, created_at
           FROM rate_limit_arena.simulation_runs
           ORDER BY created_at DESC, id DESC
           LIMIT $1`,
          [safeLimit]
        );
        return res.rows.map((row) => ({
          id: row.id,
          patternId: row.pattern_id,
          patternLabel: row.pattern_label,
          limitPerWindow: row.limit_per_window,
          windowSec: row.window_sec,
          burstCapacity: row.burst_capacity,
          totalRequests: row.total_requests,
          fixedWindowLeakRatio: Number(row.fixed_window_leak_ratio),
          winningAlgorithm: row.winning_algorithm,
          createdAt: new Date(row.created_at).toISOString(),
        }));
      } catch {
        this.mode = "memory";
      }
    }
    return this.memoryRuns.slice(0, safeLimit);
  }
}
