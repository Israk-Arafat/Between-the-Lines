import { describe, expect, it } from "vitest";
import {
  mergeRegistry,
  REGISTRY_MAX_TOKENS,
  registryTokens,
  repeatsSaid,
  saidFacts,
  serializeRegistry,
} from "../src/registry.ts";
import type { RegistryEntry } from "../src/schemas.ts";

const entry = (key: string, value: string): RegistryEntry => ({ key, value });

describe("mergeRegistry", () => {
  it("adds new facts and replaces changed ones, moving them to the newest position", () => {
    const merged = mergeRegistry(
      [entry("setting", "hospital lab"), entry("woman in red coat", "unnamed")],
      [entry("Setting", "rooftop at night"), entry("bald man", "the pilot")],
    );
    expect(merged).toEqual([
      entry("woman in red coat", "unnamed"),
      entry("Setting", "rooftop at night"),
      entry("bald man", "the pilot"),
    ]);
  });

  it("deletes a key when the update's value is empty", () => {
    expect(mergeRegistry([entry("bald man", "the pilot")], [entry("bald man", " ")])).toEqual([]);
  });

  it("accumulates said facts without duplicates", () => {
    const merged = mergeRegistry(
      [entry("said", "lab bench"), entry("said", "centrifuge")],
      [entry("SAID", "Lab bench"), entry("said", "red alarm")],
    );
    expect(saidFacts(merged)).toEqual(["centrifuge", "Lab bench", "red alarm"]);
  });

  it("trims whitespace, clips long values and skips blank keys", () => {
    const merged = mergeRegistry([], [entry("  tall   woman ", "x".repeat(200)), entry("", "a")]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.key).toBe("tall woman");
    expect(merged[0]?.value).toHaveLength(80);
  });

  it("evicts the oldest entries first to stay within the token cap", () => {
    const updates = Array.from({ length: 60 }, (_, i) => entry(`said`, `described fact ${i}`));
    const merged = mergeRegistry([entry("setting", "desert road")], updates);
    expect(registryTokens(merged)).toBeLessThanOrEqual(REGISTRY_MAX_TOKENS);
    expect(merged.some((e) => e.key === "setting")).toBe(false);
    expect(saidFacts(merged).at(-1)).toBe("described fact 59");
    expect(saidFacts(merged)).not.toContain("described fact 0");
  });

  it("honors a custom cap", () => {
    const merged = mergeRegistry([entry("a", "one"), entry("b", "two")], [], 5);
    expect(merged).toEqual([entry("b", "two")]);
  });
});

describe("serializeRegistry", () => {
  it("writes compact JSON with said facts last as a list", () => {
    const text = serializeRegistry([
      entry("said", "lab bench"),
      entry("woman in red coat", "the doctor"),
      entry("said", "centrifuge"),
      entry("setting", "hospital lab"),
    ]);
    expect(text).toBe(
      '{"woman in red coat":"the doctor","setting":"hospital lab","said":["lab bench","centrifuge"]}',
    );
    expect(JSON.parse(text)).toBeTypeOf("object");
  });

  it("writes {} when empty", () => {
    expect(serializeRegistry([])).toBe("{}");
  });
});

describe("repeatsSaid", () => {
  const registry = [entry("said", "glowing brain"), entry("setting", "lab")];

  it("flags cues that restate an already-described fact", () => {
    expect(repeatsSaid(registry, "The man studies the glowing-brain.")).toBe(true);
    expect(repeatsSaid(registry, "The man leaves.")).toBe(false);
  });

  it("ignores non-said entries", () => {
    expect(repeatsSaid(registry, "Back in the lab.")).toBe(false);
  });
});
