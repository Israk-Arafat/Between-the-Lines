/**
 * Openly licensed films the offline batch may download, describe and host. Never add YouTube
 * downloads here: only works whose licence allows redistribution.
 */
export interface Film {
  /** Used as the API `videoId` and the file stem under `media/`. */
  id: string;
  title: string;
  /** Tried in order. */
  videoUrls: string[];
  /** English subtitles (SRT or WebVTT), tried in order. */
  subtitleUrls: string[];
  license: { name: string; url: string };
  /** Credit line to show wherever the film or its description track is shown. */
  attribution: string;
  sourcePage: string;
}

const TOS_SUBTITLE_PATH = "blender/demo/movies/ToS/subtitles/TOS-en.srt";

export const FILMS: Record<string, Film> = {
  "tears-of-steel": {
    id: "tears-of-steel",
    title: "Tears of Steel",
    // 864x360 H.264/AAC MP4, 76 MB: small enough to host, and plays in every browser.
    videoUrls: ["https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4"],
    // download.blender.org is the canonical host; the mirrors carry the same file.
    subtitleUrls: [
      "https://download.blender.org/demo/movies/ToS/subtitles/TOS-en.srt",
      `https://ftp.nluug.nl/pub/graphics/${TOS_SUBTITLE_PATH}`,
      `https://ftp.halifax.rwth-aachen.de/${TOS_SUBTITLE_PATH}`,
      `https://mirror.clarkson.edu/${TOS_SUBTITLE_PATH}`,
    ],
    license: { name: "CC BY 3.0", url: "https://creativecommons.org/licenses/by/3.0/" },
    attribution: "Tears of Steel © Blender Foundation | mango.blender.org (CC BY 3.0)",
    sourcePage: "https://mango.blender.org/",
  },
};

export function getFilm(id: string): Film {
  const film = FILMS[id];
  if (!film) {
    throw new Error(`Unknown film "${id}". Known films: ${Object.keys(FILMS).join(", ")}`);
  }
  return film;
}
