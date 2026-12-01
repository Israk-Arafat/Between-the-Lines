import { useLibrary } from "../api.ts";
import { Credit } from "../components/Credit.tsx";
import {
  displayCategory,
  type LibraryVideo,
  MODE_INFO,
  plural,
  posterPath,
} from "../lib/library.ts";
import { formatClock, formatUsd, spokenClock } from "../lib/transcript.ts";
import { Link, watchHref } from "../router.tsx";

function VideoCard({ video }: { video: LibraryVideo }) {
  return (
    <li className="video-card">
      <img
        src={posterPath(video.id)}
        alt=""
        width={480}
        height={270}
        loading="lazy"
        decoding="async"
        className="aspect-video w-full bg-slate-800 object-cover"
      />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <h3 className="text-lg font-semibold leading-snug">
          <Link to={watchHref(video.id)} className="stretched-link text-white no-underline">
            {video.title}
          </Link>
        </h3>
        <p className="text-sm text-slate-300">
          {displayCategory(video)} ·{" "}
          <span aria-hidden="true">{formatClock(video.durationSeconds)}</span>
          <span className="sr-only">{spokenClock(video.durationSeconds)}</span>
          {!video.hasDialogue && (
            <>
              {" "}
              <span className="badge-dialogue whitespace-nowrap text-xs">No dialogue</span>
            </>
          )}
        </p>
        <ul aria-label={`Description modes for ${video.title}`} className="mt-auto space-y-1">
          {video.tracks.map((t) => (
            <li key={t.mode} className="flex flex-wrap justify-between gap-x-3 text-sm">
              <span className="font-semibold text-amber-200">{MODE_INFO[t.mode].label}</span>
              <span className="text-slate-200">
                {plural(t.cueCount, "description")} · {formatUsd(t.costUsd)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

export function Gallery() {
  const state = useLibrary();
  const library = state.status === "ready" ? state.library : null;
  const t = library?.totals;

  return (
    <div className="space-y-10">
      <section aria-labelledby="page-title" className="space-y-4">
        <h1 id="page-title" tabIndex={-1} className="text-4xl font-bold">
          Gallery
        </h1>
        <p className="max-w-3xl text-lg text-slate-200">
          Openly licensed films and NASA lessons, each with finished audio description written by
          Muse Ember. Pick one to watch with descriptions spoken between the lines, in your
          browser's voice or your own screen reader.
        </p>
        {t && (
          <p className="text-xl" data-testid="library-totals">
            <strong>{plural(t.videos, "video")}</strong> ·{" "}
            <strong>{t.minutes.toLocaleString("en-US")} minutes</strong> described for{" "}
            <strong className="text-amber-200">{formatUsd(t.costUsd)}</strong>
            <span className="text-base text-slate-300">
              {" "}
              ({plural(t.tracks, "track")}, {plural(t.cues, "description")})
            </span>
          </p>
        )}
      </section>

      {state.status === "loading" && <p className="text-slate-300">Loading the library…</p>}
      {state.status === "error" && (
        <p role="alert" className="text-red-300">
          Couldn't load the library: {state.error}
        </p>
      )}

      {library && (
        <>
          <section aria-labelledby="videos-heading">
            <h2 id="videos-heading" className="text-2xl font-semibold">
              Videos
            </h2>
            <ul className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {library.videos.map((v) => (
                <VideoCard key={v.id} video={v} />
              ))}
            </ul>
          </section>

          <section id="credits" aria-labelledby="credits-heading" className="space-y-3">
            <h2 id="credits-heading" tabIndex={-1} className="text-2xl font-semibold">
              Credits
            </h2>
            <p className="max-w-3xl text-slate-200">
              Blender films are shared under Creative Commons licenses; NASA material is not
              copyrighted in the US. The audio descriptions were written by Muse Ember for Between
              the Lines.
            </p>
            <ul className="space-y-2 text-sm text-slate-200">
              {library.videos.map((v) => (
                <li key={v.id}>
                  <Credit video={v} />
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
