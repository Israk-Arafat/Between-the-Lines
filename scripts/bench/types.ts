/** Records written by the benchmark (scripts/.cache/bench). */
import type { Usage } from "@btl/core";

export interface BenchCall {
  index: number;
  attempt: "initial" | "retry";
  ok: boolean;
  error?: string;
  gapIds: string[];
  frames: number;
  usage: Usage;
  reasoningTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface BenchWindow {
  id: string;
  start: number;
  end: number;
  maxWords: number;
  /** An extended-description window: the player pauses for it, so it may not fit. */
  extended: boolean;
  /** Frame times the describer saw for this window. */
  frames: number[];
  /** Whether the change detector saw a keyframe inside the window (a visual change). */
  changed: boolean;
}

export interface BenchCue {
  gapId: string;
  start: number;
  end: number;
  text: string;
  priority: string;
  words: number;
  maxWords: number;
  extended: boolean;
  /** Frame times the describer saw for the cue's window. */
  frames: number[];
  call: number;
}

export interface BenchRun {
  arm: string;
  film: string;
  /** Replicate number (1 when absent). */
  rep?: number;
  category: string;
  mode: string;
  effort: string;
  frameWidth: number;
  from: number;
  to: number;
  promptVersion: string;
  /** Usable gap seconds of the excerpt (windows that are not extended). */
  gapSeconds: number;
  windows: BenchWindow[];
  calls: BenchCall[];
  cues: BenchCue[];
  costUsd: number;
  generatedAt: string;
}

export type Verdict = "correct" | "partly_wrong" | "invented";

export interface CueGrade {
  arm: string;
  film: string;
  rep?: number;
  gapId: string;
  verdict: Verdict;
  issues: string[];
  /** Video times of the judge frames that show what the cue describes. */
  evidence: number[];
  /** Every frame time the judge saw for this cue. */
  frames: number[];
  notes: string;
}

export interface GradeFile {
  arm: string;
  film: string;
  rep?: number;
  grades: CueGrade[];
  costUsd: number;
  calls: { latencyMs: number; usage: Usage; reasoningTokens: number; costUsd: number }[];
}
