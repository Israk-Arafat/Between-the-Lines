import { FILM } from "../config.ts";

/** The CC BY 3.0 credit the film's license requires wherever it is shown. */
export function Credit() {
  return (
    <>
      <cite>Tears of Steel</cite> © Blender Foundation |{" "}
      <a href={FILM.creditUrl}>mango.blender.org</a> (<a href={FILM.licenseUrl}>CC BY 3.0</a>)
    </>
  );
}
