import type { LibraryVideo } from "../lib/library.ts";

/** The attribution a video's license requires wherever it is shown, with source and license links. */
export function Credit({ video }: { video: LibraryVideo }) {
  return (
    <>
      {video.attribution}.{" "}
      <a href={video.sourcePage}>
        Source<span className="sr-only"> of {video.title}</span>
      </a>
      {" · "}
      <a href={video.license.url}>
        {video.license.name}
        <span className="sr-only"> license terms</span>
      </a>
    </>
  );
}
