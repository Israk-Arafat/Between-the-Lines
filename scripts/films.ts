/**
 * The showcase library: openly licensed videos the offline batch may download, describe and
 * host. Never add YouTube downloads here: only works whose licence allows redistribution.
 */
export interface Film {
  /** Used as the API `videoId` and the file stem under `media/`. */
  id: string;
  title: string;
  /** Short label for the gallery, e.g. "Sci-fi short". */
  category: string;
  /** Running time from the source's metadata, in seconds. */
  durationSeconds: number;
  /** Tried in order; the first is the canonical public URL the web player streams. */
  videoUrls: string[];
  /**
   * English subtitles (SRT or WebVTT), tried in order. Empty only for videos with no spoken
   * words: the batch then treats the whole video as one silence and splits it at cuts.
   */
  subtitleUrls: string[];
  license: { name: string; url: string };
  /** Credit line to show wherever the film or its description track is shown. */
  attribution: string;
  sourcePage: string;
}

const TOS_SUBTITLE_PATH = "blender/demo/movies/ToS/subtitles/TOS-en.srt";
const CC_BY_3 = { name: "CC BY 3.0", url: "https://creativecommons.org/licenses/by/3.0/" };
const CC_BY_4 = { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" };
/** Works made by NASA employees are not copyrighted in the US (NASA media usage guidelines). */
const NASA_PD = {
  name: "Public domain (NASA)",
  url: "https://www.nasa.gov/nasa-brand-center/images-and-media/",
};
const ARCHIVE = "https://archive.org/download";

const LIBRARY: Film[] = [
  {
    id: "tears-of-steel",
    title: "Tears of Steel",
    category: "Live-action sci-fi",
    durationSeconds: 734.13,
    // 864x360 H.264/AAC MP4, 76 MB: small enough to host, and plays in every browser.
    videoUrls: [`${ARCHIVE}/Tears-of-Steel/tears_of_steel_720p.mp4`],
    // download.blender.org is the canonical host; the mirrors carry the same file.
    subtitleUrls: [
      "https://download.blender.org/demo/movies/ToS/subtitles/TOS-en.srt",
      `https://ftp.nluug.nl/pub/graphics/${TOS_SUBTITLE_PATH}`,
      `https://ftp.halifax.rwth-aachen.de/${TOS_SUBTITLE_PATH}`,
      `https://mirror.clarkson.edu/${TOS_SUBTITLE_PATH}`,
    ],
    license: CC_BY_3,
    attribution: "Tears of Steel © Blender Foundation | mango.blender.org (CC BY 3.0)",
    sourcePage: "https://mango.blender.org/",
  },
  {
    id: "sintel",
    title: "Sintel",
    category: "Animated fantasy",
    durationSeconds: 888.06,
    videoUrls: [
      `${ARCHIVE}/Sintel/sintel-2048-stereo.mp4`,
      `${ARCHIVE}/Sintel/sintel-2048-stereo_512kb.mp4`,
    ],
    subtitleUrls: ["https://durian.blender.org/wp-content/content/subtitles/sintel_en.srt"],
    license: CC_BY_3,
    attribution: "Sintel © Blender Foundation | durian.blender.org (CC BY 3.0)",
    sourcePage: "https://durian.blender.org/",
  },
  {
    id: "cosmos-laundromat",
    title: "Cosmos Laundromat: First Cycle",
    category: "Animated drama",
    durationSeconds: 730.62,
    videoUrls: [
      `${ARCHIVE}/CosmosLaundromatFirstCycle/Cosmos%20Laundromat%20-%20First%20Cycle%20(1080p).mp4`,
    ],
    subtitleUrls: [`${ARCHIVE}/CosmosLaundromatFirstCycle/CosmosLaundromat-FirstCycle1080p.en.srt`],
    license: CC_BY_4,
    attribution: "Cosmos Laundromat © Blender Foundation | gooseberry.blender.org (CC BY 4.0)",
    sourcePage: "https://gooseberry.blender.org/",
  },
  {
    id: "big-buck-bunny",
    title: "Big Buck Bunny",
    category: "Animated comedy, no dialogue",
    durationSeconds: 596.5,
    videoUrls: [
      `${ARCHIVE}/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4`,
      `${ARCHIVE}/BigBuckBunny_328/BigBuckBunny_512kb.mp4`,
    ],
    subtitleUrls: [],
    license: CC_BY_3,
    attribution: "Big Buck Bunny © 2008 Blender Foundation | www.bigbuckbunny.org (CC BY 3.0)",
    sourcePage: "https://peach.blender.org/",
  },
  {
    id: "spring",
    title: "Spring",
    category: "Animated fantasy, no dialogue",
    durationSeconds: 464.17,
    videoUrls: [`${ARCHIVE}/springopenmovie/springopenmovie.mp4`],
    subtitleUrls: [],
    license: CC_BY_4,
    attribution: "Spring © Blender Animation Studio | cloud.blender.org/spring (CC BY 4.0)",
    sourcePage: "https://studio.blender.org/projects/spring/",
  },
  {
    id: "caminandes-llama-drama",
    title: "Caminandes 1: Llama Drama",
    category: "Animated short, no dialogue",
    durationSeconds: 90,
    videoUrls: [`${ARCHIVE}/Caminandes1LlamaDrama/01_llama_drama_1080p.mp4`],
    subtitleUrls: [],
    license: CC_BY_3,
    attribution: "Caminandes: Llama Drama © 2013 Blender Foundation | caminandes.com (CC BY 3.0)",
    sourcePage: "https://studio.blender.org/projects/caminandes/",
  },
  {
    id: "caminandes-gran-dillama",
    title: "Caminandes 2: Gran Dillama",
    category: "Animated short, no dialogue",
    durationSeconds: 146.05,
    videoUrls: [`${ARCHIVE}/Caminandes2GranDillama/02_gran_dillama_1080p.mp4`],
    subtitleUrls: [],
    license: CC_BY_3,
    attribution: "Caminandes: Gran Dillama © 2013 Blender Foundation | caminandes.com (CC BY 3.0)",
    sourcePage: "https://studio.blender.org/projects/caminandes/",
  },
  {
    id: "nasa-biomining",
    title: "Biomining in Space",
    category: "Science explainer (NASA)",
    durationSeconds: 95.96,
    videoUrls: [
      `${ARCHIVE}/jsc2019m000619_Biomining_in_Space/jsc2019m000619_Biomining_in_Space-MP4.ia.mp4`,
    ],
    subtitleUrls: [
      `${ARCHIVE}/jsc2019m000619_Biomining_in_Space/jsc2019m000619_Biomining_in_Space-SRT.srt`,
    ],
    license: NASA_PD,
    attribution: "Biomining in Space, courtesy NASA Johnson Space Center (public domain)",
    sourcePage: "https://archive.org/details/jsc2019m000619_Biomining_in_Space",
  },
  {
    id: "nasa-launch-windows",
    title: "Real World: Calculating Shuttle Launch Windows",
    category: "Math lesson (NASA eClips)",
    durationSeconds: 408.49,
    videoUrls: [`${ARCHIVE}/RealWorldCalculatingShuttleLaunchWindows/Rw40windowClean.mp4`],
    subtitleUrls: [`${ARCHIVE}/RealWorldCalculatingShuttleLaunchWindows/RW40_SubRip.srt`],
    license: NASA_PD,
    attribution:
      "Real World: Calculating Shuttle Launch Windows, courtesy NASA eClips (public domain)",
    sourcePage: "https://archive.org/details/RealWorldCalculatingShuttleLaunchWindows",
  },
  {
    id: "nasa-snowball-mars",
    title: "Launchpad: Phase Diagrams and Why You Cannot Make a Snowball on Mars",
    category: "Science lesson (NASA eClips)",
    durationSeconds: 438.02,
    videoUrls: [
      `${ARCHIVE}/LaunchpadPhaseDiagramsAndWhyYouCannotMakeASnowballOnMars/NASA_Launchpad_Phase_Diagrams_HD.mp4`,
    ],
    subtitleUrls: [
      `${ARCHIVE}/LaunchpadPhaseDiagramsAndWhyYouCannotMakeASnowballOnMars/NASA_Launchpad_Phase_Diagrams.srt`,
    ],
    license: NASA_PD,
    attribution:
      "Launchpad: Phase Diagrams and Why You Cannot Make a Snowball on Mars, courtesy NASA eClips (public domain)",
    sourcePage:
      "https://archive.org/details/LaunchpadPhaseDiagramsAndWhyYouCannotMakeASnowballOnMars",
  },
  {
    id: "nasa-iss-orbit",
    title: "Real World: Keeping the International Space Station in Orbit",
    category: "Math lesson (NASA eClips)",
    durationSeconds: 338.28,
    videoUrls: [
      `${ARCHIVE}/RealWorldKeepingTheInternationalSpaceStationInOrbit/Rw44spacestationFixClean.mp4`,
    ],
    subtitleUrls: [`${ARCHIVE}/RealWorldKeepingTheInternationalSpaceStationInOrbit/RW44_SRT.srt`],
    license: NASA_PD,
    attribution:
      "Real World: Keeping the International Space Station in Orbit, courtesy NASA eClips (public domain)",
    sourcePage: "https://archive.org/details/RealWorldKeepingTheInternationalSpaceStationInOrbit",
  },
  {
    id: "nasa-shuttle-discovery",
    title: "Timelapse: Space Shuttle Discovery Arrives at the Mate/Demate Device",
    category: "Space footage (NASA), no dialogue",
    durationSeconds: 128.41,
    videoUrls: [`${ARCHIVE}/NASAKennedy-hBN1LHKGjXM/NASAKennedy-hBN1LHKGjXM.mp4`],
    subtitleUrls: [],
    license: NASA_PD,
    attribution:
      "Timelapse: Space Shuttle Discovery Arrives at the Mate/Demate Device, courtesy NASA Kennedy Space Center (public domain)",
    sourcePage: "https://archive.org/details/NASAKennedy-hBN1LHKGjXM",
  },
  {
    id: "nasa-mobile-launcher",
    title: "Time Lapse: Mobile Launcher Moves",
    category: "Space footage (NASA), no dialogue",
    durationSeconds: 258.05,
    videoUrls: [`${ARCHIVE}/NASAKennedy-GYyoOkv5ahk/NASAKennedy-GYyoOkv5ahk.mp4`],
    subtitleUrls: [],
    license: NASA_PD,
    attribution:
      "Time Lapse: Mobile Launcher Moves, courtesy NASA Kennedy Space Center (public domain)",
    sourcePage: "https://archive.org/details/NASAKennedy-GYyoOkv5ahk",
  },
];

export const FILMS: Record<string, Film> = Object.fromEntries(LIBRARY.map((f) => [f.id, f]));

export function getFilm(id: string): Film {
  const film = FILMS[id];
  if (!film) {
    throw new Error(`Unknown film "${id}". Known films: ${Object.keys(FILMS).join(", ")}`);
  }
  return film;
}

/** `all` expands to the whole library, in manifest order; `a,b` lists several. */
export function getFilms(id: string): Film[] {
  return id === "all" ? LIBRARY.slice() : id.split(",").map((one) => getFilm(one.trim()));
}
