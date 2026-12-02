import { useLibrary } from "../api.ts";
import { BenchmarkResults } from "../components/BenchmarkResults.tsx";
import { FilmSample } from "../components/FilmSample.tsx";
import { VideoCard } from "../components/VideoCard.tsx";
import { DEMO_VIDEO_ID, findVideo, type LibraryVideo } from "../lib/library.ts";
import { formatUsd } from "../lib/transcript.ts";
import { Link, watchHref } from "../router.tsx";

const RELEASE_URL = "https://github.com/Israk-Arafat/Between-the-Lines/releases/latest";
const FEATURED = ["steamboat-willie", "coffee-run", "one-week"];

export function Landing() {
  const state = useLibrary();
  const library = state.status === "ready" ? state.library : null;
  const featured = library
    ? FEATURED.map((id) => findVideo(library, id)).filter((video): video is LibraryVideo => !!video)
    : [];

  return (
    <div className="home-layout">
      <section aria-labelledby="page-title" className="home-hero">
        <div className="hero-copy">
          <h1 id="page-title" tabIndex={-1} className="hero-title">
            Hear what the
            <br className="hero-break" /> camera <em>sees.</em>
          </h1>
          <p className="hero-intro">
            Audio description narrates the action, gestures, and on-screen text in the pauses
            between dialogue. For blind and low-vision viewers.
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link to={watchHref(DEMO_VIDEO_ID)} className="button-primary">
              Watch the full film <span aria-hidden="true">→</span>
            </Link>
            <Link to="/gallery" className="text-link">
              Browse the gallery
            </Link>
          </div>
        </div>
        <FilmSample />
      </section>

      {featured.length > 0 && (
        <section aria-labelledby="featured-heading" className="home-section">
          <div className="section-heading">
            <div>
              <h2 id="featured-heading" className="section-title">
                Find something to watch
              </h2>
              <p className="section-intro">
                Films where the story is told in pictures, with audio description ready to play.
              </p>
            </div>
            <Link to="/gallery" className="text-link">
              View all {library?.totals.videos} videos <span aria-hidden="true">→</span>
            </Link>
          </div>
          <ul className="video-grid">
            {featured.map((video) => (
              <VideoCard key={video.id} video={video} />
            ))}
          </ul>
        </section>
      )}

      <section id="youtube" aria-labelledby="youtube-heading" className="youtube-section">
        <div>
          <h2 id="youtube-heading" tabIndex={-1} className="section-title">
            Take it to YouTube.
          </h2>
          <p className="mt-3 max-w-md">
            The Chrome extension adds audio description as you watch a video with captions. Choose a
            voice or use your own screen reader.
          </p>
          <a href={RELEASE_URL} className="button-light mt-6">
            Download for Chrome <span aria-hidden="true">↗</span>
          </a>
        </div>
        <ol className="install-steps">
          <li>Download and unzip the extension from GitHub Releases.</li>
          <li>
            In <code>chrome://extensions</code>, turn on Developer mode. Choose{" "}
            <strong>Load unpacked</strong> and select the folder.
          </li>
          <li>Open a captioned YouTube video and click the Between the Lines icon.</li>
        </ol>
      </section>

      <section
        id="how-it-works"
        aria-labelledby="how-heading"
        className="home-section project-section"
      >
        <div>
          <h2 id="how-heading" tabIndex={-1} className="section-title">
            How it works
          </h2>
          <p className="section-intro">
            Captions identify pauses in the dialogue. Muse Ember describes frames where the scene
            changes, and your browser reads those descriptions in the gaps. Finished tracks can be
            reused without another model call.
          </p>
          {library && (
            <p className="mt-4 text-forest">
              <strong>{library.totals.minutes.toLocaleString("en-US")} minutes</strong> in the
              gallery described for <strong>{formatUsd(library.totals.costUsd)}</strong> in Muse
              Ember inference.
            </p>
          )}
        </div>
        <BenchmarkResults />
      </section>
    </div>
  );
}
