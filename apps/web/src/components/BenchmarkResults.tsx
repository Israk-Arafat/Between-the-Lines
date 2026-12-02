/**
 * Results of the Dec 2 benchmark (docs/benchmark.md, "Per arm"): 10 clips of 2:30, every cue
 * graded by Muse Ember at high effort. Cost per hour is the measured cost per minute × 60.
 */
const BENCHMARK_URL =
  "https://github.com/Israk-Arafat/Between-the-Lines/blob/main/docs/benchmark.md";

interface Arm {
  setting: string;
  detail: string;
  correct: number;
  contentRight: number;
  latencySeconds: number;
  costPerMinute: number;
}

export const BENCHMARK_ARMS: readonly Arm[] = [
  {
    setting: "Live",
    detail: "extension · minimal",
    correct: 58,
    contentRight: 79,
    latencySeconds: 1.5,
    costPerMinute: 0.001,
  },
  {
    setting: "Quality",
    detail: "minimal effort",
    correct: 76,
    contentRight: 91,
    latencySeconds: 1.2,
    costPerMinute: 0.00211,
  },
  {
    setting: "Quality",
    detail: "low effort",
    correct: 70,
    contentRight: 89,
    latencySeconds: 1.8,
    costPerMinute: 0.00289,
  },
  {
    setting: "Quality",
    detail: "medium · gallery",
    correct: 72,
    contentRight: 90,
    latencySeconds: 2.5,
    costPerMinute: 0.0037,
  },
  {
    setting: "Quality",
    detail: "high effort",
    correct: 74,
    contentRight: 91,
    latencySeconds: 3.2,
    costPerMinute: 0.00472,
  },
];

const best = Math.max(...BENCHMARK_ARMS.map((arm) => arm.correct));

export const costPerHour = (arm: Arm) => `$${(arm.costPerMinute * 60).toFixed(2)}`;

export function BenchmarkResults() {
  return (
    <section aria-labelledby="benchmark-heading" className="bench-panel">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="benchmark-heading" className="font-semibold">
          Benchmark results
        </h3>
        <a href={BENCHMARK_URL} className="text-link text-sm">
          Full benchmark <span aria-hidden="true">↗</span>
        </a>
      </div>
      <table className="bench-table" data-testid="benchmark">
        <caption className="bench-caption">
          1,597 descriptions on 10 clips, every one graded: <strong>0</strong> over their word
          budget, <strong>0.1%</strong> invented.
        </caption>
        <thead>
          <tr>
            <th scope="col">Setting</th>
            <th scope="col">Correct</th>
            <th scope="col">Content right</th>
            <th scope="col">Latency</th>
            <th scope="col">Cost / hour</th>
          </tr>
        </thead>
        <tbody>
          {BENCHMARK_ARMS.map((arm) => (
            <tr key={arm.detail}>
              <th scope="row">
                {arm.setting} <span className="bench-detail">{arm.detail}</span>
              </th>
              <td className={arm.correct === best ? "bench-best" : undefined}>{arm.correct}%</td>
              <td>{arm.contentRight}%</td>
              <td>{arm.latencySeconds.toFixed(1)} s</td>
              <td>{costPerHour(arm)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-sm text-muted">
        Graded by Muse Ember at high effort against the frames (93% self-consistent). Latency is the
        median describe call; cost per hour of video is measured Muse Ember spend.
      </p>
    </section>
  );
}
