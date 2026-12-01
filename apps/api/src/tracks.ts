/**
 * Track cache: cues accumulate per (video, pipeline version, mode) as videos are described, so a
 * finished video is described once and later viewers download it for free.
 */
import { type DescribeMode, PROMPT_VERSION, type Track, TrackCue } from "@btl/core";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { tracks } from "./db/schema.ts";

/** Tracks are keyed by the prompt version that wrote them; a new prompt starts fresh tracks. */
export const PIPELINE_VERSION = PROMPT_VERSION;

export interface TrackKey {
  videoId: string;
  mode: DescribeMode;
  pipelineVersion: string;
}

export interface TrackStore {
  /**
   * Merges cues into a `partial` track, creating it if needed. A cue replaces an earlier one with
   * the same id (gap). Complete tracks are left untouched.
   */
  append(key: TrackKey, cues: TrackCue[], costUsd: number): Promise<void>;
  get(key: TrackKey): Promise<Omit<Track, "vtt"> | null>;
  /** Freezes a track as `complete`; false if there is no such track. */
  complete(key: TrackKey): Promise<boolean>;
}

export function d1TrackStore(db: Db, now: () => Date = () => new Date()): TrackStore {
  const where = (key: TrackKey) =>
    and(
      eq(tracks.videoId, key.videoId),
      eq(tracks.pipelineVersion, key.pipelineVersion),
      eq(tracks.mode, key.mode),
    );

  return {
    async append(key, cues, costUsd) {
      if (cues.length === 0) return;
      // One statement so concurrent appends to the same track cannot drop each other's cues.
      await db.run(sql`
        INSERT INTO tracks (video_id, pipeline_version, mode, status, cues_json, cost_usd, updated_at)
        VALUES (${key.videoId}, ${key.pipelineVersion}, ${key.mode}, 'partial',
                ${JSON.stringify(sortCues(cues))}, ${costUsd}, ${now().toISOString()})
        ON CONFLICT (video_id, pipeline_version, mode) DO UPDATE SET
          cues_json = (
            SELECT json_group_array(json(value)) FROM (
              SELECT value, json_extract(value, '$.start') AS start FROM json_each(tracks.cues_json)
              WHERE json_extract(value, '$.id') NOT IN (
                SELECT json_extract(value, '$.id') FROM json_each(excluded.cues_json)
              )
              UNION ALL
              SELECT value, json_extract(value, '$.start') AS start FROM json_each(excluded.cues_json)
              ORDER BY start
            )
          ),
          cost_usd = tracks.cost_usd + excluded.cost_usd,
          updated_at = excluded.updated_at
        WHERE tracks.status = 'partial'
      `);
    },

    async get(key) {
      const row = await db.select().from(tracks).where(where(key)).get();
      if (!row) return null;
      const cues = TrackCue.array().parse(JSON.parse(row.cuesJson));
      return {
        videoId: row.videoId,
        mode: key.mode,
        pipelineVersion: row.pipelineVersion,
        status: row.status,
        cues: sortCues(cues),
        costUsd: row.costUsd,
        updatedAt: row.updatedAt,
      };
    },

    async complete(key) {
      const result = await db
        .update(tracks)
        .set({ status: "complete", updatedAt: now().toISOString() })
        .where(where(key))
        .run();
      return (result.meta.changes ?? 0) > 0;
    },
  };
}

function sortCues(cues: TrackCue[]): TrackCue[] {
  return cues.slice().sort((a, b) => a.start - b.start || a.end - b.end);
}
