// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  parseClock,
  parseGetTranscript,
  readTranscriptRows,
  rowsToCues,
} from "../lib/captions/transcript.ts";

function html(markup: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = markup;
  return root;
}

describe("parseClock", () => {
  it("parses m:ss and h:mm:ss", () => {
    expect(parseClock("0:07")).toBe(7);
    expect(parseClock(" 12:34 ")).toBe(754);
    expect(parseClock("1:02:03")).toBe(3723);
    expect(parseClock("Chapter 1")).toBeNull();
    expect(parseClock("7")).toBeNull();
  });
});

describe("readTranscriptRows", () => {
  it("reads the 2026 view-model layout", () => {
    const root = html(`
      <transcript-segment-view-model>
        <div class="ytwTranscriptSegmentViewModelTimestamp">0:01</div>
        <span class="yt-core-attributed-string" role="text">Hello   there</span>
      </transcript-segment-view-model>
      <transcript-segment-view-model>
        <div class="ytwTranscriptSegmentViewModelTimestamp">1:05</div>
        <span class="yt-core-attributed-string" role="text">[Music]</span>
      </transcript-segment-view-model>`);
    expect(readTranscriptRows(root)).toEqual([
      { start: 1, text: "Hello there" },
      { start: 65, text: "[Music]" },
    ]);
  });

  it("reads the Polymer layout and skips chapter headers", () => {
    const root = html(`
      <ytd-transcript-section-header-renderer>Intro</ytd-transcript-section-header-renderer>
      <ytd-transcript-segment-renderer>
        <div class="segment-timestamp"> 0:03 </div>
        <yt-formatted-string class="segment-text">First line</yt-formatted-string>
      </ytd-transcript-segment-renderer>
      <ytd-transcript-segment-renderer>
        <div class="segment-timestamp">0:09</div>
        <yt-formatted-string class="segment-text">Second
          line</yt-formatted-string>
      </ytd-transcript-segment-renderer>`);
    expect(readTranscriptRows(root)).toEqual([
      { start: 3, text: "First line" },
      { start: 9, text: "Second line" },
    ]);
  });

  it("reads the original cue-group layout", () => {
    const root = html(`
      <div class="cue-group">
        <div class="cue-group-start-offset">0:00</div>
        <div class="cues"><div class="cue">Old school</div></div>
      </div>`);
    expect(readTranscriptRows(root)).toEqual([{ start: 0, text: "Old school" }]);
  });

  it("returns nothing when no transcript is rendered", () => {
    expect(readTranscriptRows(html("<p>No transcript</p>"))).toEqual([]);
  });
});

describe("parseGetTranscript", () => {
  it("finds segments anywhere in the response", () => {
    const response = {
      actions: [
        {
          updateEngagementPanelAction: {
            content: {
              transcriptRenderer: {
                body: {
                  transcriptSegmentListRenderer: {
                    initialSegments: [
                      {
                        transcriptSegmentRenderer: {
                          startMs: "1000",
                          endMs: "2500",
                          snippet: { runs: [{ text: "Hi " }, { text: "there" }] },
                        },
                      },
                      { transcriptSectionHeaderRenderer: { startMs: "0", endMs: "0" } },
                      {
                        transcriptSegmentRenderer: {
                          startMs: "4000",
                          endMs: "6000",
                          snippet: { simpleText: "Bye" },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      ],
    };
    expect(parseGetTranscript(JSON.stringify(response))).toEqual([
      { start: 1, end: 2.5, text: "Hi there" },
      { start: 4, end: 6, text: "Bye" },
    ]);
  });
});

describe("rowsToCues", () => {
  it("ends each cue at its estimated speaking time or the next row", () => {
    expect(
      rowsToCues(
        [
          { start: 10, text: "one two three four five six seven eight" },
          { start: 0, text: "Hi" },
          { start: 13, text: "end" },
        ],
        14,
      ),
    ).toEqual([
      { start: 0, end: 1, text: "Hi" },
      { start: 10, end: 13, text: "one two three four five six seven eight" },
      { start: 13, end: 14, text: "end" },
    ]);
  });

  it("keeps a reported end time when it is shorter than the estimate", () => {
    expect(rowsToCues([{ start: 0, end: 0.6, text: "a b c d" }])).toEqual([
      { start: 0, end: 0.6, text: "a b c d" },
    ]);
  });
});
