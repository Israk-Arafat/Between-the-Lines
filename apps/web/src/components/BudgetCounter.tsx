import type { BudgetStatus } from "@btl/core";
import { useEffect, useState } from "react";
import { loadBudget } from "../api.ts";
import { PROJECT_BUDGET_USD } from "../config.ts";
import { formatUsd } from "../lib/transcript.ts";

const REFRESH_MS = 30_000;

/** Live spend from `GET /v1/budget`, refreshed every 30 s while the tab is visible. */
export function BudgetCounter() {
  const [budget, setBudget] = useState<BudgetStatus | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const next = await loadBudget();
        if (cancelled) return;
        setBudget(next);
        setUpdatedAt(new Date());
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    refresh();
    const id = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const share = budget ? Math.min(1, budget.spentUsd / PROJECT_BUDGET_USD) : 0;

  return (
    <section aria-labelledby="counter-heading" className="budget-panel">
      <h3 id="counter-heading" className="font-semibold">
        Live Muse Ember spend
      </h3>
      {budget ? (
        <>
          <dl className="budget-stats" data-testid="budget">
            <div>
              <dt className="stat-label">Spent so far</dt>
              <dd className="stat-value">
                {formatUsd(budget.spentUsd)}
                <span className="text-sm font-normal text-muted"> of ${PROJECT_BUDGET_USD}</span>
              </dd>
            </div>
            <div>
              <dt className="stat-label">Minutes described</dt>
              <dd className="stat-value">{budget.minutesDescribed.toFixed(1)}</dd>
            </div>
            <div>
              <dt className="stat-label">Cost per minute</dt>
              <dd className="stat-value">{formatUsd(budget.avgCostPerMin)}</dd>
            </div>
          </dl>
          <div className="mt-4 h-1.5 overflow-hidden rounded bg-edge" aria-hidden="true">
            <div className="h-full bg-forest" style={{ width: `${Math.max(0.5, share * 100)}%` }} />
          </div>
          <p className="mt-3 text-sm text-muted">
            {budget.calls.toLocaleString("en-US")} calls recorded by the deployed API. Hard cap $
            {budget.capUsd.toFixed(2)}.
            {updatedAt && <> Updated {updatedAt.toLocaleTimeString()}.</>}
          </p>
        </>
      ) : failed ? (
        <p className="mt-3 text-muted">The live counter is temporarily unavailable.</p>
      ) : (
        <p className="mt-3 text-muted">Loading the live counter…</p>
      )}
    </section>
  );
}
