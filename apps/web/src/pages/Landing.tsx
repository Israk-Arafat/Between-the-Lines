import { BudgetCounter } from "../components/BudgetCounter.tsx";
import { BATCH_RESULTS, PROFESSIONAL_COST_PER_MIN_USD } from "../config.ts";
import { DEMO_VIDEO_ID } from "../lib/library.ts";
import { formatUsd } from "../lib/transcript.ts";
import { Link, watchHref } from "../router.tsx";

const STEPS = [
  {
    title: "Find the quiet",
    body: "Captions tell us exactly when people are talking. The gaps between lines, and how many words fit in each, cost nothing to compute.",
  },
  {
    title: "Describe what changed",
    body: "Only frames where the picture changes go to Meta's Muse Ember, with each gap's word budget. It writes short, objective descriptions that fit.",
  },
  {
    title: "Speak between the lines",
    body: "Your browser speaks each description in its gap and lowers the film to 35% while it does, or hands it to your own screen reader.",
  },
];

export function Landing() {
  const r = BATCH_RESULTS;
  const times = Math.floor(PROFESSIONAL_COST_PER_MIN_USD / r.costPerMinUsd / 1000) * 1000;

  return (
    <div className="space-y-12">
      <section aria-labelledby="page-title" className="space-y-6 pt-4">
        <h1 id="page-title" tabIndex={-1} className="text-4xl font-bold sm:text-5xl">
          Audio description that fits between the lines
        </h1>
        <p className="max-w-3xl text-lg text-slate-200 sm:text-xl">
          Blind and low-vision viewers rely on audio description: a narrator who says what's on
          screen during pauses in the dialogue. It's so expensive that almost no online video has
          it. Between the Lines writes it with AI and speaks it only in the gaps, so it never talks
          over anyone.
        </p>
        <dl className="grid max-w-3xl gap-4 sm:grid-cols-2">
          <div className="card">
            <dt className="stat-label">Professional audio description</dt>
            <dd className="stat-value">
              ≈ ${PROFESSIONAL_COST_PER_MIN_USD}
              <span className="text-base font-normal text-slate-300"> per minute</span>
            </dd>
          </div>
          <div className="card border-amber-300/60">
            <dt className="stat-label">Between the Lines</dt>
            <dd className="stat-value text-amber-200">
              ≈ $0.001
              <span className="text-base font-normal text-slate-300"> per minute</span>
            </dd>
          </div>
        </dl>
        <p className="text-slate-200">
          More than {times.toLocaleString("en-US")} times cheaper, and once a video is described
          every later viewer gets the finished track for free.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Link to={watchHref(DEMO_VIDEO_ID)} className="button-primary">
            Watch the demo
          </Link>
          <Link to="/gallery" className="button-secondary no-underline">
            Browse the gallery
          </Link>
        </div>
      </section>

      <BudgetCounter />

      <section aria-labelledby="how-heading">
        <h2 id="how-heading" className="text-2xl font-semibold">
          How it works
        </h2>
        <ol className="mt-4 grid gap-4 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="card">
              <h3 className="font-semibold">
                <span className="text-amber-200">{i + 1}.</span> {step.title}
              </h3>
              <p className="mt-2 text-slate-200">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="results-heading">
        <h2 id="results-heading" className="text-2xl font-semibold">
          Results: <cite>Tears of Steel</cite>
        </h2>
        <p className="mt-2 max-w-3xl text-slate-200">
          The whole {r.runtime} film was described in one batch run against the deployed API, with
          the same pipeline the browser extension uses live.
        </p>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="card">
            <dt className="stat-label">Descriptions</dt>
            <dd className="stat-value">{r.cues}</dd>
            <dd className="text-sm text-slate-300">in {r.gapPieces} dialogue gaps</dd>
          </div>
          <div className="card">
            <dt className="stat-label">Over their gap's word budget</dt>
            <dd className="stat-value">{r.overBudget}</dd>
            <dd className="text-sm text-slate-300">nothing talks over dialogue</dd>
          </div>
          <div className="card">
            <dt className="stat-label">Cost for the whole film</dt>
            <dd className="stat-value">{formatUsd(r.costUsd)}</dd>
            <dd className="text-sm text-slate-300">{formatUsd(r.costPerMinUsd)} per minute</dd>
          </div>
          <div className="card">
            <dt className="stat-label">Input from the prompt cache</dt>
            <dd className="stat-value">{Math.round(r.cachedShare * 100)}%</dd>
            <dd className="text-sm text-slate-300">
              {r.framesSent} of {r.keyframes} keyframes sent in {r.calls} calls
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
