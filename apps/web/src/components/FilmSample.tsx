import { useEffect, useMemo, useRef, useState } from "react";
import { loadCaptions, loadTrack, useLibrary } from "../api.ts";
import { captionsPath, DEMO_VIDEO_ID, findVideo, selectTrack } from "../lib/library.ts";
import { Ducker, Narrator } from "../lib/narrator.ts";
import { CueScheduler, lastStartedIndex } from "../lib/scheduler.ts";
import {
  buildTranscript,
  excerptCues,
  formatClock,
  type TranscriptEntry,
} from "../lib/transcript.ts";
import { createScreenReaderPort, createVoicePort, speechSupported } from "../speech.ts";

/**
 * Where `/demo/tears-of-steel.mp4` was cut from the showcase film: dialogue and descriptions
 * take turns here. The cut ends after the 1:13 description is spoken, before the next at 1:19.
 */
const SAMPLE_START = 50;
const SAMPLE_END = 77.5;

/** The excerpt's dialogue and descriptions, on its own clock, from the film's live track. */
function useSampleTranscript(): TranscriptEntry[] {
  const state = useLibrary();
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  useEffect(() => {
    const video = state.status === "ready" ? findVideo(state.library, DEMO_VIDEO_ID) : undefined;
    if (!video) return;
    let cancelled = false;
    const captions = captionsPath(video);
    Promise.all([
      loadTrack(video.id, selectTrack(video, "essential")),
      captions ? loadCaptions(captions).catch(() => []) : [],
    ])
      .then(([{ track }, dialogue]) => {
        if (cancelled) return;
        setEntries(
          buildTranscript(
            excerptCues(dialogue, SAMPLE_START, SAMPLE_END),
            excerptCues(track.cues, SAMPLE_START, SAMPLE_END),
          ),
        );
      })
      .catch((e: unknown) => console.warn("Sample descriptions unavailable", e));
    return () => {
      cancelled = true;
    };
  }, [state]);
  return entries;
}

/** A 27-second, locally served excerpt of the showcase film, from 0:50. */
export function FilmSample() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const narratorRef = useRef<Narrator | null>(null);
  const entries = useSampleTranscript();
  const scheduler = useMemo(
    () => new CueScheduler(entries.filter((e) => e.kind === "description")),
    [entries],
  );
  const [time, setTime] = useState(0);
  const active = lastStartedIndex(entries, time);
  const [descriptions, setDescriptions] = useState(true);
  const [started, setStarted] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState(false);
  const [speechFailed, setSpeechFailed] = useState(false);

  useEffect(() => {
    if (!videoRef.current) return;
    const port = speechSupported()
      ? createVoicePort(
          () => ({ voiceURI: null, rate: 1.1 }),
          (played) => setSpeechFailed(!played),
        )
      : createScreenReaderPort(setAnnouncement);
    const narrator = new Narrator(port, new Ducker(videoRef.current));
    narratorRef.current = narrator;
    return () => {
      narrator.stop();
      narratorRef.current = null;
    };
  }, []);

  function play() {
    const video = videoRef.current;
    if (!video) return;
    setError(false);
    void video.play().then(
      () => {
        setStarted(true);
        video.focus();
      },
      () => setError(true),
    );
  }

  return (
    <figure className="film-sample" aria-labelledby="sample-title">
      <div className="sample-screen">
        <video
          ref={videoRef}
          aria-label="Tears of Steel sample"
          src="/demo/tears-of-steel.mp4"
          poster="/demo/tears-of-steel.webp"
          preload="none"
          playsInline
          controls={started}
          tabIndex={started ? 0 : -1}
          onTimeUpdate={(event) => {
            const video = event.currentTarget;
            setTime(video.currentTime);
            if (video.paused || video.seeking) return;
            const cue = scheduler.update(video.currentTime);
            if (cue && descriptions) narratorRef.current?.say(cue);
          }}
          onSeeking={(event) => {
            narratorRef.current?.stop();
            scheduler.reset(event.currentTarget.currentTime);
            setAnnouncement("");
          }}
          onPause={() => narratorRef.current?.stop()}
        >
          <track kind="captions" src="/demo/tears-of-steel.en.vtt" srcLang="en" label="English" />
        </video>
        {!started && (
          <button type="button" className="sample-play" onClick={play}>
            <span aria-hidden="true" className="play-icon" />
            Play sample
          </button>
        )}
      </div>
      <figcaption className="sample-caption">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <p id="sample-title" className="font-semibold">
              Tears of Steel
            </p>
            <p className="text-sm text-muted">
              27-second excerpt from 0:50 · Blender Foundation ·{" "}
              <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>
            </p>
          </div>
          <label className="check text-sm font-semibold">
            <input
              type="checkbox"
              checked={descriptions}
              onChange={(event) => {
                setDescriptions(event.target.checked);
                if (!event.target.checked) {
                  narratorRef.current?.stop();
                  setAnnouncement("");
                }
              }}
            />
            Audio description
          </label>
        </div>
        {entries.length > 0 && (
          <ol aria-label="Excerpt transcript" className="sample-transcript">
            {entries.map((entry, i) => {
              const isDescription = entry.kind === "description";
              return (
                <li
                  key={entry.key}
                  aria-current={started && i === active ? "true" : undefined}
                  className={`sample-line ${started && i === active ? "transcript-active" : ""}`}
                >
                  <span className="font-mono text-xs text-muted">
                    {formatClock(SAMPLE_START + entry.start)}
                  </span>
                  <span
                    className={`text-xs ${isDescription ? "badge-description" : "badge-dialogue"}`}
                  >
                    {isDescription ? "Description" : "Dialogue"}
                  </span>
                  <span className={isDescription ? "italic" : ""}>{entry.text}</span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="sr-only" role="status" aria-atomic="true">
          {announcement}
        </p>
        {descriptions && speechFailed && (
          <p role="status" className="mt-3 text-sm text-clay">
            The browser could not read the description aloud. Open the full film to test another
            voice.
          </p>
        )}
        {error && (
          <p role="status" className="mt-3 text-sm text-clay">
            The sample could not play. Try again or open the full film.
          </p>
        )}
      </figcaption>
    </figure>
  );
}
