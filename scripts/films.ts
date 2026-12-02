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
  /** Position in the gallery's "Best demos" row (1 first); unset for the rest. */
  featured?: number;
  /**
   * Speech leaves no gaps (a talking tutorial), so the batch adds extended-description windows
   * at sentence ends and the player pauses the video while they are spoken.
   */
  extendedDescription?: boolean;
  /**
   * Who is who, as a human describer's cast list: visual label → name. Seeds the registry, which
   * prompt rule 8 lets the model take names from. Only for characters a title card names.
   */
  cast?: Record<string, string>;
  /** The mode the player opens in, when not essential: the track that shows the video best. */
  defaultMode?: "cinematic" | "learning";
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
/** Published in 1930 or earlier, so public domain in the US (docs/demo-candidates.md). */
const PD_US = {
  name: "Public domain (US)",
  url: "https://creativecommons.org/publicdomain/mark/1.0/",
};
/** YouTube's "Creative Commons Attribution license (reuse allowed)" is CC BY 3.0. */
const YT_CC_BY = {
  name: "CC BY 3.0 (YouTube)",
  url: "https://creativecommons.org/licenses/by/3.0/",
};
/**
 * Our bucket (docs/hosting.md): CC BY YouTube downloads, and public-domain excerpts trimmed with
 * ffmpeg so the clip's timeline is the one the batch described.
 */
const R2 = "https://pub-657f13b23c994683b3b4365a2c62c72f.r2.dev";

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
  // Picked on Dec 2 for scenes whose meaning is visual (docs/demo-candidates.md).
  {
    id: "steamboat-willie",
    title: "Steamboat Willie",
    category: "Animated cartoon (1928), no dialogue",
    durationSeconds: 466.68,
    // The full film, re-encoded from archive.org's 1080p upload (198 MB) to 720p.
    videoUrls: [`${R2}/steamboat-willie.mp4`],
    subtitleUrls: [],
    license: PD_US,
    attribution:
      "Steamboat Willie (1928), Walt Disney & Ub Iwerks. Public domain in the US. Source: archive.org (re-encoded to 720p)",
    sourcePage: "https://archive.org/details/steamboat-willie-1928_202406",
    featured: 1,
    // The cinematic run named the cat and kept Minnie apart; essential confused them at 5:08.
    defaultMode: "cinematic",
    // The opening title card reads "Mickey Mouse Sound Cartoon".
    cast: {
      "mouse in shorts, the boat's deckhand": "Mickey",
      "mouse in a skirt and flowered hat": "Minnie",
      "big black cat, the captain": "Pete",
    },
  },
  {
    id: "coffee-run",
    title: "Coffee Run",
    category: "Animated short, no dialogue",
    durationSeconds: 184.67,
    videoUrls: [`${ARCHIVE}/coffee-run/Coffee%20Run.mp4`],
    subtitleUrls: [],
    license: CC_BY_4,
    attribution: "Coffee Run © Blender Foundation | studio.blender.org (CC BY 4.0)",
    sourcePage: "https://studio.blender.org/projects/coffee-run/",
    featured: 2,
  },
  {
    id: "one-week",
    title: "One Week: The Storm and the Train",
    category: "Silent comedy (1920), no dialogue",
    durationSeconds: 436.8,
    videoUrls: [`${R2}/one-week.mp4`],
    subtitleUrls: [],
    license: PD_US,
    attribution:
      "One Week (1920), Buster Keaton & Eddie Cline. Public domain. Source: archive.org; excerpt 15:00–22:16",
    sourcePage: "https://archive.org/details/OneWeek512kb",
    featured: 3,
  },
  {
    id: "blender-interface-overview",
    title: "Interface Overview: Blender 2.80 Fundamentals",
    category: "Software tutorial",
    durationSeconds: 672.59,
    videoUrls: [`${R2}/blender-interface-overview.mp4`],
    subtitleUrls: [`${R2}/blender-interface-overview.en.srt`],
    license: YT_CC_BY,
    attribution:
      "“Interface Overview – Blender 2.80 Fundamentals” © Blender Foundation, CC BY, youtube.com/watch?v=8XyIYRW_2xk",
    sourcePage: "https://www.youtube.com/watch?v=8XyIYRW_2xk",
    featured: 4,
    extendedDescription: true,
    defaultMode: "learning",
  },
  {
    id: "afternoon-class",
    title: "Afternoon Class",
    category: "Animated short, no dialogue",
    durationSeconds: 230.02,
    videoUrls: [`${R2}/afternoon-class.mp4`],
    subtitleUrls: [],
    license: YT_CC_BY,
    attribution:
      "“Afternoon Class” by Seoro Oh (Osro), 2015, CC BY, youtube.com/watch?v=CAYDRIbXFAc",
    sourcePage: "https://www.youtube.com/watch?v=CAYDRIbXFAc",
  },
  {
    id: "skeleton-dance",
    title: "The Skeleton Dance",
    category: "Animated cartoon (1929), no dialogue",
    durationSeconds: 331.06,
    videoUrls: [`${ARCHIVE}/the-skeleton-dance-1929/The%20Skeleton%20Dance%20%281929%29.mp4`],
    subtitleUrls: [],
    license: PD_US,
    attribution:
      "The Skeleton Dance (1929), Walt Disney & Ub Iwerks. Public domain in the US. Source: archive.org",
    sourcePage: "https://archive.org/details/the-skeleton-dance-1929",
  },
  {
    id: "wing-it",
    title: "Wing It!",
    category: "Animated comedy, no dialogue",
    durationSeconds: 237.94,
    videoUrls: [`${ARCHIVE}/wing_it/wing_it.mp4`],
    subtitleUrls: [],
    license: CC_BY_4,
    attribution: "Wing It! © Blender Foundation | studio.blender.org (CC BY 4.0)",
    sourcePage: "https://studio.blender.org/projects/wing-it/",
  },
  {
    id: "koji",
    title: "Koji",
    category: "Animated action, no dialogue",
    durationSeconds: 290.09,
    videoUrls: [`${R2}/koji.mp4`],
    subtitleUrls: [],
    license: YT_CC_BY,
    attribution:
      "“Koji” by Ammonite & Zean (dir. Robbie McFadzean, Glen Johnston), CC BY, youtube.com/watch?v=61zI4eE92xM",
    sourcePage: "https://www.youtube.com/watch?v=61zI4eE92xM",
  },
  {
    id: "felix-feline-follies",
    title: "Felix the Cat: Feline Follies",
    category: "Silent cartoon (1919), no dialogue",
    durationSeconds: 241.02,
    // Stops at 4:01, after the kittens; the original ending that follows is bleak.
    videoUrls: [`${R2}/felix-feline-follies.mp4`],
    subtitleUrls: [],
    license: PD_US,
    attribution:
      "Feline Follies (1919), Pat Sullivan / Otto Messmer. Public domain. Source: archive.org; excerpt 0:00–4:01",
    sourcePage: "https://archive.org/details/FelixTheCat-FelineFollies1919",
  },
  {
    id: "immigrant",
    title: "The Immigrant: The Crossing",
    category: "Silent comedy (1917), no dialogue",
    durationSeconds: 505.01,
    videoUrls: [`${R2}/immigrant.mp4`],
    subtitleUrls: [],
    license: PD_US,
    attribution:
      "The Immigrant (1917), Charlie Chaplin. Public domain. Source: archive.org; excerpt 0:00–8:25",
    sourcePage: "https://archive.org/details/CC_1917_06_17_TheImmigrant",
  },
  {
    id: "no-talk-marinara",
    title: "Best Marinara Sauce Ever! No-Talk Recipe",
    category: "Cooking how-to, no dialogue",
    durationSeconds: 319.93,
    videoUrls: [`${R2}/no-talk-marinara.mp4`],
    subtitleUrls: [],
    license: YT_CC_BY,
    attribution:
      "“Best Marinara Sauce Ever! – No Talk Recipe” by Connie's RAWsome Kitchen, CC BY, youtube.com/watch?v=sK3nnQLWwiA",
    sourcePage: "https://www.youtube.com/watch?v=sK3nnQLWwiA",
    defaultMode: "learning",
  },
  {
    id: "origami-mouse",
    title: "How To Make an Origami Mouse",
    category: "Craft how-to, no dialogue",
    durationSeconds: 452.21,
    videoUrls: [`${R2}/origami-mouse.mp4`],
    subtitleUrls: [],
    license: YT_CC_BY,
    attribution:
      "“How To Make an Origami Mouse” by Simple Folding, CC BY, youtube.com/watch?v=O1sJDMwjvpg",
    sourcePage: "https://www.youtube.com/watch?v=O1sJDMwjvpg",
    defaultMode: "learning",
  },
  {
    id: "nasa-mars2020-edl",
    title: "Perseverance Rover's Descent and Touchdown on Mars (Animation)",
    category: "Space animation (NASA/JPL), no dialogue",
    durationSeconds: 190.33,
    // Its SRT holds only sound tags ("[whoosh]"), not speech, so it is left out.
    videoUrls: [
      "https://images-assets.nasa.gov/video/JPL-20201221-M2020f-0002-EDL%20Full%20Version%20w%20SFX/JPL-20201221-M2020f-0002-EDL%20Full%20Version%20w%20SFX~medium.mp4",
    ],
    subtitleUrls: [],
    license: NASA_PD,
    attribution:
      "Mars 2020 Perseverance entry, descent and landing animation. Credit: NASA/JPL-Caltech",
    sourcePage:
      "https://images.nasa.gov/details/JPL-20201221-M2020f-0002-EDL%20Full%20Version%20w%20SFX",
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
