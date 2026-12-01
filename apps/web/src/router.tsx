import { type AnchorHTMLAttributes, type MouseEvent, useEffect, useState } from "react";

export type Route = "home" | "watch";

function routeFor(pathname: string): Route {
  return pathname.replace(/\/+$/, "") === "/watch" ? "watch" : "home";
}

export function pathFor(route: Route): string {
  return route === "watch" ? "/watch" : "/";
}

export function navigate(route: Route): void {
  if (routeFor(window.location.pathname) === route) return;
  window.history.pushState(null, "", pathFor(route));
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => routeFor(window.location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(routeFor(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return route;
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: Route };

/** An ordinary link that navigates in place; modified clicks still open a new tab. */
export function Link({ to, onClick, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    navigate(to);
  };
  return <a href={pathFor(to)} onClick={handle} {...rest} />;
}
