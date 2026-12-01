import { describe, expect, it } from "vitest";
import { pageKey, parseRoute, watchHref } from "../src/router.tsx";

describe("parseRoute", () => {
  it("maps the home, gallery and unknown paths", () => {
    expect(parseRoute("/")).toEqual({ name: "home" });
    expect(parseRoute("")).toEqual({ name: "home" });
    expect(parseRoute("/gallery/")).toEqual({ name: "gallery" });
    expect(parseRoute("/nope")).toEqual({ name: "not-found" });
    expect(parseRoute("/watch/Bad_Id")).toEqual({ name: "not-found" });
  });

  it("treats /watch as the Tears of Steel demo", () => {
    expect(parseRoute("/watch")).toEqual({ name: "watch", id: "tears-of-steel", mode: null });
  });

  it("reads the video id and the mode query", () => {
    expect(parseRoute("/watch/sintel", "?mode=cinematic")).toEqual({
      name: "watch",
      id: "sintel",
      mode: "cinematic",
    });
    expect(parseRoute("/watch/sintel/", "?mode=")).toMatchObject({ id: "sintel", mode: null });
  });
});

describe("watchHref", () => {
  it("round-trips through parseRoute", () => {
    for (const [id, mode] of [
      ["tears-of-steel", null],
      ["tears-of-steel", "essential"],
      ["nasa-snowball-mars", "learning"],
      ["spring", null],
    ] as const) {
      const url = new URL(watchHref(id, mode), "https://example.org");
      expect(parseRoute(url.pathname, url.search)).toEqual({ name: "watch", id, mode });
    }
  });

  it("keeps the demo at /watch", () => {
    expect(watchHref("tears-of-steel")).toBe("/watch");
    expect(watchHref("sintel", "cinematic")).toBe("/watch/sintel?mode=cinematic");
  });
});

describe("pageKey", () => {
  it("ignores the mode, so switching modes is not a new page", () => {
    const essential = parseRoute("/watch/sintel", "?mode=essential");
    const cinematic = parseRoute("/watch/sintel", "?mode=cinematic");
    expect(pageKey(essential)).toBe(pageKey(cinematic));
    expect(pageKey(essential)).not.toBe(pageKey(parseRoute("/watch/spring")));
  });
});
