import type { PlayerCaptionTrack } from "./bridge.ts";

/** What a track ranking needs: the source language, whether it's ASR, and any translation. */
export interface TrackTraits {
  lang: string;
  asr: boolean;
  translated?: boolean;
}

function matchesLanguage(lang: string, preferred: string): boolean {
  const l = lang.toLowerCase();
  const p = preferred.toLowerCase();
  return l === p || l.startsWith(`${p}-`);
}

/**
 * Higher is better. Order: preferred language first, then human-made over ASR, then an exact
 * language code over a regional variant, and never a machine translation if anything else exists.
 */
export function trackScore(traits: TrackTraits, preferredLang = "en"): number {
  let score = 0;
  if (!traits.translated) score += 1000;
  if (matchesLanguage(traits.lang, preferredLang)) score += 100;
  if (!traits.asr) score += 10;
  if (traits.lang.toLowerCase() === preferredLang.toLowerCase()) score += 1;
  return score;
}

export function playerTrackTraits(track: PlayerCaptionTrack): TrackTraits {
  return {
    lang: track.languageCode,
    asr: track.kind === "asr" || (track.vssId?.startsWith("a.") ?? false),
  };
}

/**
 * Picks the best track from the player's `captionTracks`: manual English, then ASR English,
 * then manual in any language, then ASR in any language. Ties keep the player's order.
 */
export function selectTrack<T extends PlayerCaptionTrack>(
  tracks: readonly T[],
  preferredLang = "en",
): T | undefined {
  let best: T | undefined;
  let bestScore = -1;
  for (const track of tracks) {
    const score = trackScore(playerTrackTraits(track), preferredLang);
    if (score > bestScore) {
      best = track;
      bestScore = score;
    }
  }
  return best;
}
