import type { RegistryEntry } from "./schemas.ts";

/** Registry budget in the prompt, in approximate tokens. */
export const REGISTRY_MAX_TOKENS = 250;
/** Key Ember uses for facts it has already described. */
export const SAID_KEY = "said";
export const REGISTRY_KEY_MAX_CHARS = 60;
export const REGISTRY_VALUE_MAX_CHARS = 80;

/** Rough token estimate for prompt budgeting: about 4 characters per token. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Merges Ember's registry updates into the rolling scene registry.
 *
 * The registry is a list in recency order, oldest first. An update to an existing key replaces it
 * and moves it to the end; an empty value deletes the key. `said` entries accumulate as a list of
 * already-described facts (repeats move to the end). Oldest entries are evicted until the
 * serialized registry fits `maxTokens`.
 */
export function mergeRegistry(
  current: readonly RegistryEntry[],
  updates: readonly RegistryEntry[] = [],
  maxTokens = REGISTRY_MAX_TOKENS,
): RegistryEntry[] {
  let entries: RegistryEntry[] = [];
  for (const raw of [...current, ...updates]) {
    const key = clean(raw.key, REGISTRY_KEY_MAX_CHARS);
    const value = clean(raw.value, REGISTRY_VALUE_MAX_CHARS);
    if (!key) continue;
    if (isSaid(key)) {
      if (!value) continue;
      entries = entries.filter((e) => !(isSaid(e.key) && same(e.value, value)));
      entries.push({ key: SAID_KEY, value });
    } else {
      entries = entries.filter((e) => !same(e.key, key));
      if (value) entries.push({ key, value });
    }
  }
  return capRegistry(entries, maxTokens);
}

/** Drops the oldest entries until the serialized registry fits `maxTokens`. */
export function capRegistry(
  entries: readonly RegistryEntry[],
  maxTokens = REGISTRY_MAX_TOKENS,
): RegistryEntry[] {
  let start = 0;
  while (start < entries.length && registryTokens(entries.slice(start)) > maxTokens) start++;
  return entries.slice(start);
}

/** Approximate prompt tokens of the serialized registry. */
export function registryTokens(entries: readonly RegistryEntry[]): number {
  return estimateTokens(serializeRegistry(entries));
}

/**
 * Compact JSON for the prompt, e.g.
 * `{"woman in red coat":"the doctor","setting":"hospital lab","said":["lab bench","centrifuge"]}`.
 * Keys keep recency order; `said` facts come last as one list.
 */
export function serializeRegistry(entries: readonly RegistryEntry[]): string {
  const facts = entries
    .filter((e) => !isSaid(e.key))
    .map((e) => `${JSON.stringify(e.key)}:${JSON.stringify(e.value)}`);
  const said = saidFacts(entries);
  if (said.length) facts.push(`${JSON.stringify(SAID_KEY)}:${JSON.stringify(said)}`);
  return `{${facts.join(",")}}`;
}

/** Facts already described, oldest first. */
export function saidFacts(entries: readonly RegistryEntry[]): string[] {
  return entries.filter((e) => isSaid(e.key)).map((e) => e.value);
}

/** True when `text` mentions a fact the registry says was already described. */
export function repeatsSaid(entries: readonly RegistryEntry[], text: string): boolean {
  const haystack = normalize(text);
  return saidFacts(entries).some((fact) => {
    const needle = normalize(fact);
    return needle.length >= 3 && haystack.includes(needle);
  });
}

function clean(text: string, maxChars: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, maxChars).trim();
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function isSaid(key: string): boolean {
  return same(key.trim(), SAID_KEY);
}
