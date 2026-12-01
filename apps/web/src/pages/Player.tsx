import { type CaptionCue, type Track, toWebVtt } from "@btl/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadCaptions, loadTrack, type TrackSource } from "../api.ts";
import { Credit } from "../components/Credit.tsx";
import { SettingsPanel } from "../components/SettingsPanel.tsx";
import { Transcript } from "../components/Transcript.tsx";
import { FILM } from "../config.ts";
import { Ducker, Narrator, type SpokenCue } from "../lib/narrator.ts";
import { CueScheduler } from "../lib/scheduler.ts";
import { buildTranscript, formatClock, formatUsd } from "../lib/transcript.ts";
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

export function Player() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [settings, update] = useSettings();
  const settingsRef = useRef(settings);
  const voices = useVoices();
  const reducedMotion = usePrefersReducedMotion();
  const voiceAvailable = useMemo(speechSupported, []);

  const [track, setTrack] = useState<Track | null>(null);
  const [source, setSource] = useState<TrackSource | null>(null);
  const [dialogue, setDialogue] = useState<CaptionCue[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [lastSpoken, setLastSpoken] = useState<SpokenCue | null>(null);
  const [cueAnnouncement, setCueAnnouncement] = useState("");
  const [status, setStatus] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);

  const narratorRef = useRef<Narrator | null>(null);
  const duckerRef = useRef<Ducker | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Load the description track (API, else bundled copy) and the dialogue captions.
  useEffect(() => {
    let cancelled = false;
    loadTrack()
      .then(({ track, source }) => {
        if (cancelled) return;
        setTrack(track);
        setSource(source);
      })
      .catch((e: unknown) => !cancelled && setLoadError(String(e)));
    loadCaptions()
      .then((cues) => !cancelled && setDialogue(cues))
      .catch((e: unknown) => console.warn("Captions unavailable", e));
    return () => {
      cancelled = true;
    };
  }, []);

  const announceCue = useCallback((text: string) => {
    // Clear first so a repeated description is announced again.
    setCueAnnouncement("");
    window.setTimeout(() => setCueAnnouncement(text), 60);
  }, []);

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
    const inner = useVoice
      ? createVoicePort(() => ({
          voiceURI: settingsRef.current.voiceURI,
          rate: settingsRef.current.rate,
        }))
      : createScreenReaderPort(announceCue);
    narrator.setPort({
      speak(cue, onEnd) {
        setLastSpoken(cue);
        inner.speak(cue, onEnd);
      },
      cancel: () => inner.cancel(),
    });
  }, [settings.output, voiceAvailable, announceCue]);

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
    if (!video) return;
    const captions = Array.from(video.textTracks).find((t) => t.kind === "captions");
    if (captions) captions.mode = settings.captions ? "showing" : "hidden";
    const onChange = () => {
      const showing = captions?.mode === "showing";
      if (showing !== settingsRef.current.captions) update({ captions: showing });
    };
    video.textTracks.addEventListener("change", onChange);
    return () => video.textTracks.removeEventListener("change", onChange);
  }, [settings.captions, update]);

  // Schedule description cues against playback.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !track) return;
    const scheduler = new CueScheduler(track.cues);
    let interval: number | undefined;
    const tick = () => {
      const cue = scheduler.update(video.currentTime);
      if (cue && settingsRef.current.descriptions) narratorRef.current?.say(cue);
    };
    const start = () => {
      window.clearInterval(interval);
      interval = window.setInterval(tick, TICK_MS);
    };
    const stop = () => {
      window.clearInterval(interval);
      narratorRef.current?.stop();
    };
    const onSeeking = () => {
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
    const next = !settingsRef.current.captions;
    update({ captions: next });
    setStatus(`Captions ${next ? "on" : "off"}`);
  }, [update]);

  const repeat = useCallback(() => {
    if (!narratorRef.current?.repeat()) setStatus("No description has played yet");
  }, []);

  // Keyboard shortcuts: D, R, C (or with Alt+Shift, which also works inside form fields).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.repeat) return;
      const chord = e.altKey && e.shiftKey;
      if (!chord && (e.altKey || e.shiftKey || isTypingTarget(e.target))) return;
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

  return (
    <div className="space-y-6">
      <div>
        <h1 tabIndex={-1} className="text-3xl font-bold">
          <cite className="not-italic">Tears of Steel</cite>, with audio description
        </h1>
        <p className="mt-2 max-w-3xl text-slate-200">
          Press play. Descriptions are spoken only in the pauses between lines of dialogue, and the
          film is lowered while they play. Every description was written by Muse Ember.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <section aria-label="Video player">
            <video
              ref={videoRef}
              className="aspect-[862/360] w-full rounded-lg bg-black"
              controls
              preload="metadata"
              playsInline
              src={FILM.videoUrl}
            >
              <track kind="captions" src={FILM.captionsUrl} srcLang="en" label="English" />
              {descriptionsVtt && (
                <track
                  kind="descriptions"
                  src={descriptionsVtt}
                  srcLang="en"
                  label="Audio description"
                />
              )}
              Your browser can't play this video.{" "}
              <a href={FILM.videoUrl}>Download Tears of Steel</a>.
            </video>
            <p className="mt-2 text-sm text-slate-300">
              <Credit />
            </p>
          </section>

          <section aria-labelledby="now-heading" className="card">
            <h2 id="now-heading" className="stat-label">
              {lastSpoken ? `Last description, at ${formatClock(lastSpoken.start)}` : "Description"}
            </h2>
            <p id="now-describing" className="mt-1 text-lg">
              {lastSpoken?.text ??
                (settings.descriptions
                  ? "Descriptions will appear here as they are spoken."
                  : "Audio description is off.")}
            </p>
          </section>

          <SettingsPanel
            settings={settings}
            update={update}
            voices={voices}
            voiceAvailable={voiceAvailable}
            onRepeat={repeat}
          />

          <section aria-labelledby="keys-heading" className="card">
            <h2 id="keys-heading" className="text-xl font-semibold">
              Keyboard shortcuts
            </h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt>
                <kbd>D</kbd> or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>
              </dt>
              <dd>Turn audio description on or off</dd>
              <dt>
                <kbd>R</kbd> or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>R</kbd>
              </dt>
              <dd>Repeat the last description</dd>
              <dt>
                <kbd>C</kbd> or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd>
              </dt>
              <dd>Turn captions on or off</dd>
              <dt>
                <kbd>Space</kbd>, arrows
              </dt>
              <dd>Play, pause and seek when the video has focus</dd>
            </dl>
            <p className="mt-3 text-sm text-slate-300">
              Single letters work when focus isn't in a text field. In a screen reader's browse
              mode, use the Alt+Shift versions.
            </p>
          </section>
        </div>

        <section aria-labelledby="transcript-heading" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="transcript-heading" className="text-xl font-semibold">
              Transcript
            </h2>
            <label className="check text-sm">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
              />
              Follow playback
            </label>
          </div>
          <p className="text-sm text-slate-300">
            Select any line to jump there. Descriptions are marked in amber.
          </p>
          {loadError ? (
            <p role="alert" className="text-red-300">
              Couldn't load the description track: {loadError}
            </p>
          ) : track ? (
            <>
              <p className="text-sm text-slate-300" data-testid="track-source">
                {track.cues.length} descriptions,{" "}
                {source === "api"
                  ? "loaded live from the Between the Lines API"
                  : "from the copy bundled with this page (the API is unreachable)"}
                . Prompt {track.pipelineVersion}, track {track.status}, written for{" "}
                {formatUsd(track.costUsd)}.
              </p>
              <Transcript
                entries={entries}
                time={time}
                autoScroll={autoScroll}
                reducedMotion={reducedMotion}
                onSeek={seek}
              />
            </>
          ) : (
            <p className="text-slate-300">Loading the description track…</p>
          )}
        </section>
      </div>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {settings.output === "screen-reader" ? cueAnnouncement : ""}
      </div>
      <div role="status" className="sr-only">
        {status}
      </div>
    </div>
  );
}
