import { describe, expect, it } from "vitest";
import { selectTrack, trackScore } from "../lib/captions/tracks.ts";

const manualEn = { languageCode: "en", vssId: ".en", name: "English" };
const manualEnGb = { languageCode: "en-GB", vssId: ".en-GB", name: "English (UK)" };
const asrEn = { languageCode: "en", kind: "asr", vssId: "a.en", name: "English (auto-generated)" };
const manualFr = { languageCode: "fr", vssId: ".fr", name: "French" };
const asrFr = { languageCode: "fr", kind: "asr", vssId: "a.fr" };

describe("selectTrack", () => {
  it("prefers manual English over ASR English", () => {
    expect(selectTrack([asrEn, manualFr, manualEn])).toBe(manualEn);
  });

  it("prefers exact English over a regional variant", () => {
    expect(selectTrack([manualEnGb, manualEn])).toBe(manualEn);
    expect(selectTrack([asrEn, manualEnGb])).toBe(manualEnGb);
  });

  it("prefers ASR English over other languages", () => {
    expect(selectTrack([manualFr, asrEn])).toBe(asrEn);
  });

  it("falls back to manual, then ASR, in another language", () => {
    expect(selectTrack([asrFr, manualFr])).toBe(manualFr);
    expect(selectTrack([asrFr])).toBe(asrFr);
    expect(selectTrack([])).toBeUndefined();
  });

  it("detects ASR from the vssId when kind is missing", () => {
    expect(selectTrack([{ languageCode: "en", vssId: "a.en" }, manualEnGb])).toBe(manualEnGb);
  });

  it("honors another preferred language", () => {
    expect(selectTrack([manualEn, manualFr], "fr")).toBe(manualFr);
  });
});

describe("trackScore", () => {
  it("ranks machine translations below every original track", () => {
    const translated = trackScore({ lang: "en", asr: false, translated: true });
    expect(translated).toBeLessThan(trackScore({ lang: "fr", asr: true }));
  });
});
