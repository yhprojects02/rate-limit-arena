-- Isolated schema for rate-limit-arena inside shared BranchLah all_projects database
CREATE SCHEMA IF NOT EXISTS rate_limit_arena;

CREATE TABLE IF NOT EXISTS rate_limit_arena.simulation_runs (
    id SERIAL PRIMARY KEY,
    pattern_id TEXT NOT NULL,
    pattern_label TEXT NOT NULL,
    limit_per_window INTEGER NOT NULL,
    window_sec INTEGER NOT NULL,
    burst_capacity INTEGER NOT NULL,
    total_requests INTEGER NOT NULL,
    fixed_window_leak_ratio DOUBLE PRECISION NOT NULL,
    winning_algorithm TEXT NOT NULL,
    summary_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rla_runs_created_at
    ON rate_limit_arena.simulation_runs (created_at DESC);
