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
    <section aria-labelledby="counter-heading" className="card">
      <h2 id="counter-heading" className="text-xl font-semibold">
        Live from the API
      </h2>
      {budget ? (
        <>
          <dl className="mt-4 grid gap-4 sm:grid-cols-3" data-testid="budget">
            <div>
              <dt className="stat-label">Spent so far</dt>
              <dd className="stat-value">
                {formatUsd(budget.spentUsd)}
                <span className="text-base font-normal text-slate-300">
                  {" "}
                  of ${PROJECT_BUDGET_USD}
                </span>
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
          <div className="mt-4 h-2 overflow-hidden rounded bg-slate-800" aria-hidden="true">
            <div
              className="h-full bg-amber-300"
              style={{ width: `${Math.max(0.5, share * 100)}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-slate-300">
            {budget.calls} Ember calls in total, across every test, batch run and viewer. The API
            refuses new calls at its ${budget.capUsd.toFixed(2)} hard cap.
            {updatedAt && <> Updated {updatedAt.toLocaleTimeString()}.</>}
          </p>
        </>
      ) : failed ? (
        <p className="mt-4 text-slate-300">
          The live counter is unavailable right now. The results below are from the last batch run.
        </p>
      ) : (
        <p className="mt-4 text-slate-300">Loading the live counter…</p>
      )}
    </section>
  );
}
