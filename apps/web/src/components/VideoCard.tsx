import { displayCategory, type LibraryVideo, MODE_INFO, posterPath } from "../lib/library.ts";
import { formatClock, spokenClock } from "../lib/transcript.ts";
import { Link, watchHref } from "../router.tsx";

export function VideoCard({ video }: { video: LibraryVideo }) {
  return (
    <li className="video-card">
      <div className="video-card-image">
        <img
          src={posterPath(video.id)}
          alt=""
          width={480}
          height={270}
          loading="lazy"
          decoding="async"
        />
        <span className="video-duration" aria-hidden="true">
          {formatClock(video.durationSeconds)}
        </span>
      </div>
      <p className="text-sm text-muted">
        {displayCategory(video)}
        {!video.hasDialogue && " · No dialogue"}
        <span className="sr-only"> · {spokenClock(video.durationSeconds)}</span>
      </p>
      <h3 className="video-card-title">
        <Link to={watchHref(video.id)} className="stretched-link">
          {video.title}
        </Link>
      </h3>
      <p className="mt-auto pt-2 text-sm text-muted">
        {video.tracks.map((track) => MODE_INFO[track.mode].label).join(" · ")}
      </p>
    </li>
  );
}
