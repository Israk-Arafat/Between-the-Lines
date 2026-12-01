import { type AnchorHTMLAttributes, type MouseEvent, useEffect, useState } from "react";
import { DEMO_VIDEO_ID } from "./lib/library.ts";

export type Route =
  | { name: "home" }
  | { name: "gallery" }
  | { name: "watch"; id: string; mode: string | null }
  | { name: "not-found" };

/** Maps a URL path and query to a route; `/watch` alone is the Tears of Steel demo. */
export function parseRoute(pathname: string, search = ""): Route {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { name: "home" };
  if (path === "/gallery") return { name: "gallery" };
  const watch = /^\/watch(?:\/([a-z0-9-]+))?$/.exec(path);
  if (watch) {
    const mode = new URLSearchParams(search).get("mode");
    return { name: "watch", id: watch[1] ?? DEMO_VIDEO_ID, mode: mode || null };
  }
  return { name: "not-found" };
}

export function watchHref(id: string, mode?: string | null): string {
  const path = id === DEMO_VIDEO_ID && !mode ? "/watch" : `/watch/${id}`;
  return mode ? `${path}?mode=${encodeURIComponent(mode)}` : path;
}

/** Identifies a page; a mode change on the same video is not a new page. */
export function pageKey(route: Route): string {
  return route.name === "watch" ? `watch/${route.id}` : route.name;
}

function current(): Route {
  return parseRoute(window.location.pathname, window.location.search);
}

export function navigate(href: string, { replace = false } = {}): void {
  const url = new URL(href, window.location.href);
  const target = url.pathname + url.search + url.hash;
  if (target === window.location.pathname + window.location.search + window.location.hash) return;
  window.history[replace ? "replaceState" : "pushState"](null, "", target);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const onPop = () => setRoute(current());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return route;
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string };

/** An ordinary link that navigates in place; modified clicks still open a new tab. */
export function Link({ to, onClick, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const url = new URL(to, window.location.href);
    // Same page, different section: let the browser jump to the anchor.
    if (url.hash && url.pathname === window.location.pathname) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={handle} {...rest} />;
}
