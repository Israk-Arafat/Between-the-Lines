import { useMemo } from "react";
import { formatUsd, PROJECT_BUDGET_USD, talkOverStat, videoCost } from "../../../lib/panel/view.ts";
import { usePanel } from "./context.tsx";
import { Card, CardTitle } from "./ui/card.tsx";

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wide text-slate-300 uppercase">{label}</dt>
      <dd className="mt-0.5 text-lg font-bold text-white" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

export function CostMeter() {
  const description = usePanel((s) => s.description);
  const results = usePanel((s) => s.results);
  const budget = usePanel((s) => s.budget);
  const budgetError = usePanel((s) => s.budgetError);
  const updatedAt = usePanel((s) => s.budgetUpdatedAt);
  const cost = useMemo(() => videoCost(description, results), [description, results]);
  const capShare = budget ? Math.min(1, budget.capUsd / PROJECT_BUDGET_USD) : 0;

  return (
    <Card aria-labelledby="cost-heading">
      <CardTitle id="cost-heading">Cost</CardTitle>
      {description ? (
        <>
          {cost.fromCache && (
            <p className="mt-2 rounded-md bg-emerald-950 px-3 py-2 text-sm text-emerald-100">
              Loaded from the shared cache: <strong>$0</strong> for this video.
            </p>
          )}
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <Stat label="This video" value={formatUsd(cost.spentUsd)} testId="video-cost" />
            <Stat label="Ember calls" value={String(cost.calls)} testId="video-calls" />
            <Stat
              label="Cues"
              value={`${cost.cachedCues} cached · ${cost.liveCues} live`}
              testId="video-cues"
            />
            <Stat
              label="Last call"
              value={cost.lastCallUsd === null ? "—" : formatUsd(cost.lastCallUsd)}
            />
          </dl>
          {cost.medianLeadSeconds !== null && (
            <p className="mt-2 text-sm text-slate-300">
              Descriptions were ready a median of{" "}
              {cost.medianLeadSeconds >= 0
                ? `${cost.medianLeadSeconds.toFixed(1)} s before their pause`
                : `${(-cost.medianLeadSeconds).toFixed(1)} s after their pause began`}
              .
            </p>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-slate-300">No video yet: nothing spent in this tab.</p>
      )}

      <h3 className="mt-4 text-sm font-bold text-white">Project budget (shared by everyone)</h3>
      {budget ? (
        <>
          <p className="mt-1 text-sm text-slate-100" data-testid="budget-spent">
            <strong className="text-lg text-white">{formatUsd(budget.spentUsd)}</strong> of $
            {PROJECT_BUDGET_USD} spent · hard cap ${budget.capUsd.toFixed(2)}
          </p>
          <div className="relative mt-2">
            <meter
              aria-label="Project budget spent"
              min={0}
              max={PROJECT_BUDGET_USD}
              value={budget.spentUsd}
              aria-valuetext={`${formatUsd(budget.spentUsd)} of $${PROJECT_BUDGET_USD}`}
              className="budget-meter block h-3 w-full"
            />
            <div
              aria-hidden="true"
              className="absolute inset-y-0 w-0.5 bg-rose-300"
              style={{ left: `${capShare * 100}%` }}
            />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <Stat label="Per minute" value={formatUsd(budget.avgCostPerMin)} />
            <Stat label="Minutes described" value={budget.minutesDescribed.toFixed(1)} />
          </dl>
          <p className="mt-2 text-xs text-slate-300">
            {budget.calls} Ember calls across every viewer and batch run.
            {updatedAt && ` Updated ${new Date(updatedAt).toLocaleTimeString()}.`}
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-300">
          {budgetError ? `The budget counter is unavailable (${budgetError}).` : "Loading…"}
        </p>
      )}
    </Card>
  );
}

export function NarrationStats() {
  const counts = usePanel((s) => s.narration?.counts);
  const output = usePanel((s) => s.narration?.output);
  if (!counts) return null;
  const talk = talkOverStat(counts);
  const skipped = counts.skippedLate + counts.skippedOverlap + counts.skippedRate;
  return (
    <Card aria-labelledby="narration-heading">
      <CardTitle id="narration-heading">Narration</CardTitle>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        <Stat label="Spoken" value={String(counts.spoken)} testId="spoken-count" />
        <Stat label="Skipped" value={String(skipped)} />
        <Stat
          label="Talk-over"
          value={talk.measured ? `${talk.talkOver}/${talk.measured}` : "—"}
          testId="talk-over"
        />
      </dl>
      <p className="mt-2 text-sm text-slate-300">
        {talk.rate === null
          ? output === "screen-reader"
            ? "Talk-over is measured for the built-in voice only; your screen reader sets its own pace."
            : "Talk-over is measured once the built-in voice finishes a description."
          : `${Math.round(talk.rate * 100)}% of measured descriptions ran into dialogue.`}
        {counts.cutAtDialogue > 0 &&
          ` ${counts.cutAtDialogue} cut short when dialogue resumed rather than talk over it.`}
      </p>
    </Card>
  );
}
