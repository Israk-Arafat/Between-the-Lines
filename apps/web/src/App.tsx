import { useEffect, useRef } from "react";
import { useLibrary } from "./api.ts";
import { DEMO_VIDEO_ID, findVideo } from "./lib/library.ts";
import { Gallery } from "./pages/Gallery.tsx";
import { Landing } from "./pages/Landing.tsx";
import { Player } from "./pages/Player.tsx";
import { Link, pageKey, type Route, useRoute, watchHref } from "./router.tsx";

const SITE = "Between the Lines";

function NotFound() {
  return (
    <div className="space-y-4">
      <h1 tabIndex={-1} className="text-3xl font-bold">
        Page not found
      </h1>
      <p>
        Try the <Link to="/gallery">gallery</Link> or go back <Link to="/">home</Link>.
      </p>
    </div>
  );
}

export function App() {
  const route = useRoute();
  const libraryState = useLibrary();
  const key = pageKey(route);
  const first = useRef(true);

  const videoTitle =
    route.name === "watch" && libraryState.status === "ready"
      ? findVideo(libraryState.library, route.id)?.title
      : undefined;

  useEffect(() => {
    const titles: Record<Route["name"], string> = {
      home: `${SITE}: audio description for every video`,
      gallery: `Gallery: videos with audio description | ${SITE}`,
      watch: `Watch ${videoTitle ?? "a video"} with audio description | ${SITE}`,
      "not-found": `Page not found | ${SITE}`,
    };
    document.title = titles[route.name];
  }, [route.name, videoTitle]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per page, keyed by `key`.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Move focus to the new page's heading (or the linked section) so screen readers announce it.
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const section = hash ? document.getElementById(hash) : null;
    if (section) {
      section.querySelector<HTMLElement>("h1, h2, h3")?.focus();
      section.scrollIntoView();
      return;
    }
    document.querySelector<HTMLElement>("main h1")?.focus();
    window.scrollTo(0, 0);
  }, [key]);

  const isDemo = route.name === "watch" && route.id === DEMO_VIDEO_ID;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <header className="border-b border-slate-800">
        <nav
          aria-label="Primary"
          className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3"
        >
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-lg font-bold text-white no-underline"
          >
            <img src="/favicon.svg" alt="" width={28} height={28} className="size-7" />
            {SITE}
          </Link>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            <li>
              <Link to="/" aria-current={route.name === "home" ? "page" : undefined}>
                Home
              </Link>
            </li>
            <li>
              <Link to="/gallery" aria-current={route.name === "gallery" ? "page" : undefined}>
                Gallery
              </Link>
            </li>
            <li>
              <Link to={watchHref(DEMO_VIDEO_ID)} aria-current={isDemo ? "page" : undefined}>
                Watch demo
              </Link>
            </li>
          </ul>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {route.name === "watch" ? (
          <Player key={route.id} videoId={route.id} mode={route.mode} />
        ) : route.name === "gallery" ? (
          <Gallery />
        ) : route.name === "home" ? (
          <Landing />
        ) : (
          <NotFound />
        )}
      </main>
      <footer className="border-t border-slate-800">
        <div className="mx-auto max-w-6xl space-y-1 px-4 py-6 text-sm text-slate-300">
          <p>
            Videos are Blender open movies and NASA footage, used under their licenses; see the{" "}
            <Link to="/gallery#credits">credits</Link>.
          </p>
          <p>
            Descriptions written by Meta's Muse Ember and spoken by your browser or your own screen
            reader. Source on <a href="https://github.com/Israk-Arafat/Between-the-Lines">GitHub</a>
            .
          </p>
        </div>
      </footer>
    </div>
  );
}
