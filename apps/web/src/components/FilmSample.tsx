import { useEffect, useRef, useState } from "react";
import { Ducker, Narrator } from "../lib/narrator.ts";
import { CueScheduler } from "../lib/scheduler.ts";
import { createScreenReaderPort, createVoicePort, speechSupported } from "../speech.ts";

const SAMPLE_CUE = {
  start: 3.7,
  end: 10.8,
  text: "A man with glasses works at glowing holograms. Text: SIMULATION READY...",
};

/** One short, locally served excerpt from 0:50 in the showcase film. */
export function FilmSample() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const narratorRef = useRef<Narrator | null>(null);
  const scheduler = useRef(new CueScheduler([SAMPLE_CUE]));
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
            if (video.paused || video.seeking) return;
            const cue = scheduler.current.update(video.currentTime);
            if (cue && descriptions) narratorRef.current?.say(cue);
            if (video.currentTime >= SAMPLE_CUE.end && narratorRef.current?.speaking) {
              narratorRef.current.stop();
            }
          }}
          onSeeking={(event) => {
            narratorRef.current?.stop();
            scheduler.current.reset(event.currentTarget.currentTime);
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
              14-second excerpt · Blender Foundation ·{" "}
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
        <p className="sample-quote">
          <span className="description-label">Description</span>
          <span>{SAMPLE_CUE.text}</span>
        </p>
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
