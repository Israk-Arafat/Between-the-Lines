import { isTimedTextUrl, isTranscriptUrl } from "./urls.ts";

export type CaptureType = "timedtext" | "transcript";
export type CaptureHandler = (type: CaptureType, url: string, body: string) => void;

function classify(url: string): CaptureType | null {
  if (isTimedTextUrl(url)) return "timedtext";
  if (isTranscriptUrl(url)) return "transcript";
  return null;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function xhrBody(xhr: XMLHttpRequest): string | null {
  switch (xhr.responseType) {
    case "":
    case "text":
      return xhr.responseText;
    case "json":
      return xhr.response == null ? "" : JSON.stringify(xhr.response);
    case "arraybuffer":
      return xhr.response ? new TextDecoder().decode(xhr.response as ArrayBuffer) : "";
    default:
      return null;
  }
}

const INSTALLED = Symbol.for("between-the-lines.network-hook");

/**
 * Copies the bodies of the player's own caption and transcript responses. The page still gets
 * the original response untouched: fetch responses are cloned and XHRs are only listened to.
 */
export function installNetworkHook(
  onCapture: CaptureHandler,
  target: Window & typeof globalThis = window,
): void {
  const w = target as typeof target & { [INSTALLED]?: boolean };
  if (w[INSTALLED]) return;
  w[INSTALLED] = true;

  const report = (type: CaptureType, url: string, body: string | null) => {
    try {
      if (body !== null) onCapture(type, url, body);
    } catch {
      // Never let capture errors reach the page.
    }
  };

  const originalFetch = w.fetch;
  w.fetch = function fetch(this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const promise = originalFetch.call(this ?? w, input, init) as Promise<Response>;
    try {
      const url = requestUrl(input);
      const type = classify(url);
      if (type) {
        promise
          .then((response) => (response.ok ? response.clone().text() : null))
          .then((body) => report(type, url, body))
          .catch(() => {});
      }
    } catch {
      // Ignore: the page's request continues regardless.
    }
    return promise;
  } as typeof fetch;

  const proto = w.XMLHttpRequest.prototype;
  const urls = new WeakMap<XMLHttpRequest, string>();
  const originalOpen = proto.open;
  const originalSend = proto.send;
  proto.open = function open(this: XMLHttpRequest, ...args: unknown[]) {
    try {
      urls.set(this, String(args[1]));
    } catch {
      // Ignore.
    }
    return (originalOpen as (...a: unknown[]) => void).apply(this, args);
  } as typeof proto.open;
  proto.send = function send(
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    try {
      const url = urls.get(this);
      const type = url ? classify(url) : null;
      if (url && type) {
        this.addEventListener("load", () => {
          if (this.status >= 200 && this.status < 300) report(type, url, xhrBody(this));
        });
      }
    } catch {
      // Ignore.
    }
    return originalSend.call(this, body);
  };
}
