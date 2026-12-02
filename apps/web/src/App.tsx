import { useEffect, useRef } from "react";
import { useLibrary } from "./api.ts";
import { findVideo } from "./lib/library.ts";
import { Gallery } from "./pages/Gallery.tsx";
import { Landing } from "./pages/Landing.tsx";
import { Player } from "./pages/Player.tsx";
import { Link, pageKey, type Route, useRoute } from "./router.tsx";

const SITE = "Between the Lines";

function NotFound() {
  return (
    <div className="space-y-4 py-12">
      <h1 tabIndex={-1} className="page-title">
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
  const previousPage = useRef(key);

  const videoTitle =
    route.name === "watch" && libraryState.status === "ready"
      ? findVideo(libraryState.library, route.id)?.title
      : undefined;

  useEffect(() => {
    const titles: Record<Route["name"], string> = {
      home: `${SITE} | Audio description for video`,
      gallery: `Gallery: videos with audio description | ${SITE}`,
      watch: `Watch ${videoTitle ?? "a video"} with audio description | ${SITE}`,
      "not-found": `Page not found | ${SITE}`,
    };
    document.title = titles[route.name];
  }, [route.name, videoTitle]);

  useEffect(() => {
    if (previousPage.current === key) return;
    previousPage.current = key;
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

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <header className="site-header">
        <nav aria-label="Primary" className="page-shell site-nav">
          <Link to="/" className="brand" aria-current={route.name === "home" ? "page" : undefined}>
            <img src="/favicon.svg" alt="" width={32} height={32} />
            {SITE}
          </Link>
          <ul className="site-nav-links">
            <li>
              <Link to="/gallery" aria-current={route.name === "gallery" ? "page" : undefined}>
                Gallery
              </Link>
            </li>
            <li>
              <Link to="/#how-it-works">How it works</Link>
            </li>
            <li>
              <Link to="/#youtube" className="nav-action">
                Get the extension <span aria-hidden="true">↓</span>
              </Link>
            </li>
          </ul>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="page-shell flex-1">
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
      <footer className="site-footer">
        <div className="page-shell flex flex-wrap items-center justify-between gap-4 py-7">
          <p className="font-display text-xl font-bold">{SITE}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <li>
              <Link to="/gallery#credits">Film credits</Link>
            </li>
            <li>
              <a href="https://github.com/Israk-Arafat/Between-the-Lines">Source on GitHub</a>
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
