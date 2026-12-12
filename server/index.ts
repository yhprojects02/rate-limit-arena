import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import express from "express";
import { TRAFFIC_PATTERNS, runArenaSimulation } from "../shared/engine";
import { ArenaRepository } from "./db";

dotenv.config();

export function createApp(repo: ArenaRepository) {
  const app = express();
  app.use(express.json({ limit: "256kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      storageMode: repo.mode,
      schema: "rate_limit_arena",
    });
  });

  app.get("/api/patterns", (_req, res) => {
    res.json({ patterns: TRAFFIC_PATTERNS });
  });

  app.post("/api/simulate", async (req, res) => {
    const body = req.body || {};
    const persist = body.persist !== false;
    const result = runArenaSimulation({
      patternId: typeof body.patternId === "string" ? body.patternId : undefined,
      limitPerWindow: body.limitPerWindow,
      windowSec: body.windowSec,
      burstCapacity: body.burstCapacity,
      totalRequests: body.totalRequests,
      extraSpikeAtMs:
        typeof body.extraSpikeAtMs === "number" ? body.extraSpikeAtMs : null,
    });

    const saved = persist ? await repo.saveRun(result) : null;
    res.json({
      storageMode: repo.mode,
      saved,
      result,
    });
  });

  app.get("/api/runs", async (req, res) => {
    const limit = Number(req.query.limit || "10");
    const runs = await repo.listRuns(Number.isFinite(limit) ? limit : 10);
    res.json({ storageMode: repo.mode, runs });
  });

  const clientDist = path.resolve(process.cwd(), "dist", "client");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  return app;
}

if (require.main === module) {
  const host = (process.env.HOST || "0.0.0.0").trim();
  const port = Number(process.env.PORT || "4000");
  const dbUrl = (process.env.DATABASE_URL || "").trim();
  const poolMax = Number(process.env.DB_POOL_MAX || "4");

  const repo = new ArenaRepository(dbUrl, poolMax);
  repo.initSchema().then((status) => {
    const app = createApp(repo);
    app.listen(port, host, () => {
      console.log(
        `rate-limit-arena listening on http://${host}:${port} (storage=${status.mode}, schema=rate_limit_arena)`
      );
    });
  });
}
