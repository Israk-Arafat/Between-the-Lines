import { useEffect, useRef } from "react";
import { Credit } from "./components/Credit.tsx";
import { Landing } from "./pages/Landing.tsx";
import { Player } from "./pages/Player.tsx";
import { Link, useRoute } from "./router.tsx";

const TITLES = {
  home: "Between the Lines: audio description for every video",
  watch: "Watch Tears of Steel with audio description | Between the Lines",
} as const;

export function App() {
  const route = useRoute();
  const first = useRef(true);

  useEffect(() => {
    document.title = TITLES[route];
    if (first.current) {
      first.current = false;
      return;
    }
    // Move focus to the new page's heading so screen readers announce the change.
    document.querySelector<HTMLElement>("main h1")?.focus();
    window.scrollTo(0, 0);
  }, [route]);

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
            to="home"
            className="inline-flex items-center gap-2 text-lg font-bold text-white no-underline"
          >
            <img src="/favicon.svg" alt="" width={28} height={28} className="size-7" />
            Between the Lines
          </Link>
          <ul className="flex gap-4">
            <li>
              <Link to="home" aria-current={route === "home" ? "page" : undefined}>
                Home
              </Link>
            </li>
            <li>
              <Link to="watch" aria-current={route === "watch" ? "page" : undefined}>
                Watch the demo
              </Link>
            </li>
          </ul>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {route === "watch" ? <Player /> : <Landing />}
      </main>
      <footer className="border-t border-slate-800">
        <div className="mx-auto max-w-6xl space-y-1 px-4 py-6 text-sm text-slate-300">
          <p>
            <Credit />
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
