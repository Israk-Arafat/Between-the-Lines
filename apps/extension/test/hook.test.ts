import { describe, expect, it, vi } from "vitest";
import { installNetworkHook } from "../lib/captions/hook.ts";

function fakeWindow(body: string) {
  const fetch = vi.fn(async (_input: RequestInfo | URL) => new Response(body, { status: 200 }));
  class FakeXhr {
    open(_method: string, _url: string) {}
    send() {}
  }
  return { fetch, XMLHttpRequest: FakeXhr } as unknown as Window & typeof globalThis;
}

describe("installNetworkHook", () => {
  it("copies timedtext fetch bodies and leaves the page's response readable", async () => {
    const w = fakeWindow('{"events":[]}');
    const captures: string[][] = [];
    installNetworkHook((type, url, body) => captures.push([type, url, body]), w);

    const url = "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en&fmt=json3";
    const response = await w.fetch(url);
    expect(await response.text()).toBe('{"events":[]}');
    await vi.waitFor(() => expect(captures).toEqual([["timedtext", url, '{"events":[]}']]));
  });

  it("ignores unrelated requests and installs only once", async () => {
    const w = fakeWindow("x");
    const onCapture = vi.fn();
    installNetworkHook(onCapture, w);
    const patched = w.fetch;
    installNetworkHook(onCapture, w);
    expect(w.fetch).toBe(patched);

    await w.fetch("https://www.youtube.com/youtubei/v1/player");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onCapture).not.toHaveBeenCalled();
  });
});
