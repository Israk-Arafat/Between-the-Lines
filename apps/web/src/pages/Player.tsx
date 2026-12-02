import {
  type CaptionCue,
  type DescribeMode,
  NARRATION_TEST_TEXT,
  type Track,
  toWebVtt,
} from "@btl/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadCaptions, loadTrack, type TrackSource, useLibrary } from "../api.ts";
import { Credit } from "../components/Credit.tsx";
import { SettingsPanel } from "../components/SettingsPanel.tsx";
import { Transcript } from "../components/Transcript.tsx";
import {
  captionsPath,
  displayCategory,
  findVideo,
  type LibraryTrack,
  type LibraryVideo,
  MODE_INFO,
  plural,
  posterPath,
  selectTrack,
} from "../lib/library.ts";
import {
  Ducker,
  Narrator,
  needsExtendedPause,
  type SpeechPort,
  type SpokenCue,
} from "../lib/narrator.ts";
import { CueScheduler } from "../lib/scheduler.ts";
import { buildTranscript, formatClock, formatUsd } from "../lib/transcript.ts";
import { Link, navigate, watchHref } from "../router.tsx";
import { usePrefersReducedMotion, useSettings, useVoices } from "../settings.ts";
import { createScreenReaderPort, createVoicePort, speechSupported } from "../speech.ts";

const TICK_MS = 100;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement &&
    !["checkbox", "radio", "range", "button"].includes(target.type)
  );
}

interface PlayerProps {
  videoId: string;
  /** From `?mode=`; a mode the video lacks falls back to essential. */
  mode: string | null;
}

/** `/watch/:id`: one library video with its description track. */
export function Player({ videoId, mode }: PlayerProps) {
  const state = useLibrary();
  const video = state.status === "ready" ? findVideo(state.library, videoId) : undefined;

  // One heading element across loading and loaded states keeps focus after a route change.
  return (
    <div className="watch-layout">
      <Link to="/gallery" className="text-link">
        <span aria-hidden="true">←</span> Gallery
      </Link>
      <h1 tabIndex={-1} className="watch-title">
        {video?.title ?? (state.status === "loading" ? "Loading the video…" : "Video not found")}
      </h1>
      {video ? (
        <VideoPlayer video={video} entry={selectTrack(video, mode)} />
      ) : state.status === "error" ? (
        <p role="alert" className="text-clay">
          Couldn't load the library: {state.error}. <Link to="/gallery">Back to the gallery</Link>
        </p>
      ) : state.status === "ready" ? (
        <p>
          There's no video called “{videoId}”. <Link to="/gallery">Browse the gallery</Link>.
        </p>
      ) : null}
    </div>
  );
}

function VideoPlayer({ video, entry }: { video: LibraryVideo; entry: LibraryTrack }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [settings, update] = useSettings();
  const settingsRef = useRef(settings);
  const voices = useVoices();
  const reducedMotion = usePrefersReducedMotion();
  const voiceAvailable = useMemo(speechSupported, []);
  const captionsUrl = captionsPath(video);
  const hasCaptions = captionsUrl !== null;

  const [track, setTrack] = useState<Track | null>(null);
  const [source, setSource] = useState<TrackSource | null>(null);
  const [dialogue, setDialogue] = useState<CaptionCue[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [lastSpoken, setLastSpoken] = useState<SpokenCue | null>(null);
  const [cueAnnouncement, setCueAnnouncement] = useState("");
  const [speechFailed, setSpeechFailed] = useState(false);
  const [status, setStatus] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);

  const narratorRef = useRef<Narrator | null>(null);
  const speechPortRef = useRef<SpeechPort | null>(null);
  const duckerRef = useRef<Ducker | null>(null);
  const modeChanged = useRef(false);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // The description track for the chosen mode (API, else bundled copy).
  useEffect(() => {
    let cancelled = false;
    narratorRef.current?.stop();
    setTrack(null);
    setLastSpoken(null);
    setLoadError(null);
    loadTrack(video.id, entry)
      .then(({ track, source }) => {
        if (cancelled) return;
        setTrack(track);
        setSource(source);
        if (modeChanged.current) {
          modeChanged.current = false;
          const label = MODE_INFO[entry.mode].label.toLowerCase();
          setStatus(`${plural(track.cues.length, `${label} description`)} loaded`);
        }
      })
      .catch((e: unknown) => !cancelled && setLoadError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [video.id, entry]);

  // Dialogue captions, for the transcript.
  useEffect(() => {
    if (!captionsUrl) return;
    let cancelled = false;
    loadCaptions(captionsUrl)
      .then((cues) => !cancelled && setDialogue(cues))
      .catch((e: unknown) => console.warn("Captions unavailable", e));
    return () => {
      cancelled = true;
    };
  }, [captionsUrl]);

  // One narrator per mounted video; the output effect below gives it a speech port.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const ducker = new Ducker(video, { enabled: settingsRef.current.ducking });
    const narrator = new Narrator({ speak: (_cue, onEnd) => onEnd(), cancel: () => {} }, ducker);
    duckerRef.current = ducker;
    narratorRef.current = narrator;
    return () => {
      narrator.stop();
      narratorRef.current = null;
      duckerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const narrator = narratorRef.current;
    if (!narrator) return;
    const useVoice = settings.output === "voice" && voiceAvailable;
    setSpeechFailed(false);
    const inner = useVoice
      ? createVoicePort(
          () => ({
            voiceURI: settingsRef.current.voiceURI,
            rate: settingsRef.current.rate,
          }),
          (played) => setSpeechFailed(!played),
        )
      : createScreenReaderPort(setCueAnnouncement);
    speechPortRef.current = inner;
    narrator.setPort({
      speak(cue, onEnd) {
        setLastSpoken(cue);
        inner.speak(cue, onEnd);
      },
      cancel: () => inner.cancel(),
    });
    return () => {
      inner.cancel();
      speechPortRef.current = null;
    };
  }, [settings.output, voiceAvailable]);

  function testOutput() {
    videoRef.current?.pause();
    narratorRef.current?.stop();
    setSpeechFailed(false);
    speechPortRef.current?.speak({ start: 0, end: 2, text: NARRATION_TEST_TEXT }, () => {});
  }

  useEffect(() => {
    if (duckerRef.current) duckerRef.current.enabled = settings.ducking;
    if (!settings.ducking) duckerRef.current?.restore();
  }, [settings.ducking]);

  useEffect(() => {
    if (!settings.descriptions) narratorRef.current?.stop();
  }, [settings.descriptions]);

  // Captions: keep the native track and our setting in sync both ways.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasCaptions) return;
    const captions = Array.from(video.textTracks).find((t) => t.kind === "captions");
    if (captions) captions.mode = settings.captions ? "showing" : "hidden";
    const onChange = () => {
      const showing = captions?.mode === "showing";
      if (showing !== settingsRef.current.captions) update({ captions: showing });
    };
    video.textTracks.addEventListener("change", onChange);
    return () => video.textTracks.removeEventListener("change", onChange);
  }, [settings.captions, update, hasCaptions]);

  // Schedule description cues against playback.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !track) return;
    const scheduler = new CueScheduler(track.cues);
    let interval: number | undefined;
    // True while the video is paused for an extended description, until it has been spoken.
    let holding = false;
    const tick = () => {
      const cue = scheduler.update(video.currentTime);
      const s = settingsRef.current;
      if (!cue || !s.descriptions) return;
      const rate = s.output === "voice" ? s.rate : 1;
      if (!s.extendedPauses || !needsExtendedPause(cue, rate)) {
        narratorRef.current?.say(cue);
        return;
      }
      holding = true;
      video.pause();
      narratorRef.current?.say(cue, () => {
        if (!holding) return;
        holding = false;
        video.play().catch(() => {});
      });
    };
    const start = () => {
      holding = false;
      window.clearInterval(interval);
      interval = window.setInterval(tick, TICK_MS);
    };
    const stop = () => {
      window.clearInterval(interval);
      if (!holding) narratorRef.current?.stop();
    };
    const onSeeking = () => {
      holding = false;
      narratorRef.current?.stop();
      scheduler.reset(video.currentTime);
    };
    const onTime = () => setTime(video.currentTime);
    video.addEventListener("play", start);
    video.addEventListener("pause", stop);
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("timeupdate", onTime);
    scheduler.reset(video.currentTime);
    if (!video.paused) start();
    return () => {
      window.clearInterval(interval);
      video.removeEventListener("play", start);
      video.removeEventListener("pause", stop);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("timeupdate", onTime);
    };
  }, [track]);

  const toggleDescriptions = useCallback(() => {
    const next = !settingsRef.current.descriptions;
    update({ descriptions: next });
    setStatus(`Audio description ${next ? "on" : "off"}`);
  }, [update]);

  const toggleCaptions = useCallback(() => {
    if (!hasCaptions) {
      setStatus("This video has no dialogue, so it has no captions");
      return;
    }
    const next = !settingsRef.current.captions;
    update({ captions: next });
    setStatus(`Captions ${next ? "on" : "off"}`);
  }, [update, hasCaptions]);

  const repeat = useCallback(() => {
    if (!narratorRef.current?.repeat()) setStatus("No description has played yet");
  }, []);

  const changeMode = useCallback(
    (mode: DescribeMode) => {
      modeChanged.current = true;
      navigate(watchHref(video.id, mode), { replace: true });
      setStatus(`Loading ${MODE_INFO[mode].label.toLowerCase()} descriptions`);
    },
    [video.id],
  );

  // Keyboard shortcuts: D, R, C (or with Alt+Shift, which also works inside form fields).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.repeat) return;
      const chord = e.altKey && e.shiftKey;
      if (
        !chord &&
        (!settingsRef.current.singleKeyShortcuts ||
          e.altKey ||
          e.shiftKey ||
          isTypingTarget(e.target))
      )
        return;
      const action = { KeyD: toggleDescriptions, KeyR: repeat, KeyC: toggleCaptions }[e.code];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleDescriptions, toggleCaptions, repeat]);

  const descriptionsVtt = useMemo(() => {
    if (!track) return null;
    return URL.createObjectURL(new Blob([toWebVtt(track.cues)], { type: "text/vtt" }));
  }, [track]);
  useEffect(
    () => () => {
      if (descriptionsVtt) URL.revokeObjectURL(descriptionsVtt);
    },
    [descriptionsVtt],
  );

  const entries = useMemo(() => buildTranscript(dialogue, track?.cues ?? []), [dialogue, track]);

  const seek = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (video) video.currentTime = seconds;
  }, []);

  const modeLabel = MODE_INFO[entry.mode].label.toLowerCase();
  const keyShortcut = (key: string) =>
    settings.singleKeyShortcuts ? `${key} Alt+Shift+${key}` : `Alt+Shift+${key}`;

  return (
    <>
      <p className="-mt-2 text-sm font-semibold text-muted">
        {displayCategory(video)} · {formatClock(video.durationSeconds)} ·{" "}
        {video.hasDialogue ? "Audio description available" : "No dialogue"}
      </p>

      <div className="watch-grid">
        <div className="min-w-0 space-y-4">
          <section aria-label="Video player" className="player-frame">
            {/* biome-ignore lint/a11y/useMediaCaption: videos without dialogue have no captions; the transcript lists every description. */}
            <video
              ref={videoRef}
              aria-label={video.title}
              controls
              preload="metadata"
              playsInline
              poster={posterPath(video.id)}
              src={video.videoUrl}
            >
              {captionsUrl && (
                <track kind="captions" src={captionsUrl} srcLang="en" label="English" />
              )}
              {descriptionsVtt && (
                <track
                  kind="descriptions"
                  src={descriptionsVtt}
                  srcLang="en"
                  label="Audio description"
                />
              )}
              Your browser can't play this video.{" "}
              <a href={video.videoUrl}>Download {video.title}</a>.
            </video>
            <div className="player-toolbar">
              <label className="check">
                <input
                  type="checkbox"
                  checked={settings.descriptions}
                  onChange={toggleDescriptions}
                  aria-keyshortcuts={keyShortcut("D")}
                />
                Audio description
              </label>
              {hasCaptions && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={settings.captions}
                    onChange={toggleCaptions}
                    aria-keyshortcuts={keyShortcut("C")}
                  />
                  Captions
                </label>
              )}
              <button
                type="button"
                className="text-link cursor-pointer"
                onClick={repeat}
                aria-keyshortcuts={keyShortcut("R")}
              >
                Repeat last description
              </button>
            </div>
          </section>

          <section aria-labelledby="now-heading" className="current-cue">
            <h2 id="now-heading" className="text-sm font-semibold text-forest">
              {lastSpoken
                ? `Last description · ${formatClock(lastSpoken.start)}`
                : "Audio description"}
            </h2>
            <p id="now-describing" className="mt-1 leading-relaxed">
              {lastSpoken?.text ??
                (settings.descriptions
                  ? "Descriptions appear here as they play."
                  : "Audio description is off.")}
            </p>
            {speechFailed && (
              <p role="status" className="mt-2 text-sm text-clay">
                The browser could not play the description. Try testing a voice in Playback
                settings.
              </p>
            )}
          </section>

          <details className="disclosure">
            <summary>Playback settings</summary>
            <div className="disclosure-content">
              {video.tracks.length > 1 && (
                <fieldset className="min-w-0">
                  <legend className="font-semibold">Description style</legend>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {video.tracks.map((t) => (
                      <label key={t.mode} className="check items-start">
                        <input
                          type="radio"
                          name="mode"
                          value={t.mode}
                          checked={t.mode === entry.mode}
                          onChange={() => changeMode(t.mode)}
                          className="mt-1"
                        />
                        <span>
                          <strong>{MODE_INFO[t.mode].label}</strong>
                          <span className="block text-sm text-muted">
                            {MODE_INFO[t.mode].summary}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <SettingsPanel
                settings={settings}
                update={update}
                voices={voices}
                voiceAvailable={voiceAvailable}
                hasCaptions={hasCaptions}
                onTestOutput={testOutput}
              />
            </div>
          </details>

          <p className="text-xs leading-relaxed text-muted" data-testid="credit">
            <Credit video={video} />
          </p>
        </div>

        <section aria-labelledby="transcript-heading" className="transcript-panel">
          <div className="border-b border-edge px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <h2 id="transcript-heading" className="font-display text-2xl tracking-tight">
                Transcript
              </h2>
              <label className="check text-sm text-muted">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(event) => setAutoScroll(event.target.checked)}
                />
                Follow playback
              </label>
            </div>
            <p className="text-sm text-muted">Choose a line to jump to that moment.</p>
          </div>
          {loadError ? (
            <p role="alert" className="px-4 py-3 text-sm text-clay">
              Couldn't load the description track: {loadError}
            </p>
          ) : track ? (
            <>
              <Transcript
                entries={entries}
                time={time}
                autoScroll={autoScroll}
                reducedMotion={reducedMotion}
                onSeek={seek}
              />
              <p
                className="border-t border-edge px-4 py-3 text-xs text-muted"
                data-testid="track-source"
              >
                {plural(track.cues.length, `${modeLabel} description`)} ·{" "}
                {source === "api" ? "Shared track" : "Bundled track"} · {formatUsd(track.costUsd)}{" "}
                in inference
              </p>
            </>
          ) : (
            <p role="status" className="px-4 py-3 text-sm text-muted">
              Loading the description track…
            </p>
          )}
        </section>
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {settings.output === "screen-reader" || !voiceAvailable ? cueAnnouncement : ""}
      </div>
      <div role="status" className="sr-only">
        {status}
      </div>
    </>
  );
}
