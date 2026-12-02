# Video hosting

Where the demo videos live, and how to add one.

## Two homes

| Where                                               | What                                                                                                                                                                         | URL pattern                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **archive.org / NASA** (the source)                 | Blender open movies, public-domain silent films, NASA clips: anything with a stable direct MP4 URL. `scripts/films.ts` points straight at it, so we don't host it.           | `https://archive.org/download/<item>/<file>.mp4`               |
| **Cloudflare R2**, bucket `between-the-lines-media` | CC BY videos that exist only on YouTube (docs/demo-candidates.md, "Please download"). YouTube can't be embedded in our own `<video>` player, so we download and rehost them. | `https://pub-657f13b23c994683b3b4365a2c62c72f.r2.dev/<id>.mp4` |

**Public base URL:** `https://pub-657f13b23c994683b3b4365a2c62c72f.r2.dev`

Object keys are flat file names: `koji.mp4`, `blender-interface-overview.en.srt`. In
`scripts/films.ts`, use the R2 URL as `videoUrls[0]` (and the subtitle URL in `subtitleUrls`);
`library.json` then gets it as `videoUrl` / `subtitleUrl`.

R2's free tier covers 10 GB of storage and has no egress fees. The account is the one
`wrangler login` uses for Pages (`between-the-lines-app`).

### In the bucket (2 Dec 2026)

| Key                                 | Size    | Notes                                           |
| ----------------------------------- | ------- | ----------------------------------------------- |
| `afternoon-class.mp4`               | 9.6 MB  | 360p, 3:50                                      |
| `blender-interface-overview.mp4`    | 14.0 MB | 360p, 11:12                                     |
| `blender-interface-overview.en.srt` | 16 KB   | official English subtitles (not auto-captions)  |
| `koji.mp4`                          | 9.8 MB  | 360p, 4:50                                      |
| `no-talk-marinara.mp4`              | 21.8 MB | 360p, 5:20                                      |
| `origami-mouse.mp4`                 | 21.0 MB | 360p, 7:32                                      |
| `fantasmagorie.mp4`                 | 4.8 MB  | public-domain smoke-test file                   |
| `steamboat-willie.mp4`              | 83.8 MB | full film, archive.org 1080p re-encoded to 720p |
| `one-week.mp4`                      | 27.4 MB | excerpt 15:00–22:16 (the storm and the train)   |
| `immigrant.mp4`                     | 30.6 MB | excerpt 0:00–8:25 (the crossing)                |
| `felix-feline-follies.mp4`          | 11.1 MB | excerpt 0:00–4:01 (stops before the ending)     |

Not uploaded: `wizard-in-the-woods` (optional pick).

The public-domain clips were cut from the archive.org files in `media/candidates/` with ffmpeg
(`-ss <start> -t <length>`, libx264 CRF 23, AAC 128k, `-movflags +faststart`) and saved as
`media/<id>.mp4`, so the batch describes exactly the file the player streams and cue times match
the clip. Coffee Run, The Skeleton Dance, Wing It! and the Perseverance landing animation stream
straight from archive.org / NASA (same bytes as the local copies).

The five YouTube videos were uploaded through the dashboard, so they have no `Cache-Control`
header. The copies in `media/` were remuxed with `-movflags +faststart` and are a few KB
bigger, so `upload-r2 all` would re-upload them. That's harmless: it's the same picture and
sound, and it adds cache headers. Both versions already have `moov` before `mdat`, so playback
starts without fetching the end of the file.

## Uploading

1. Download into `media/` (gitignored), named as in docs/demo-candidates.md, e.g.
   `yt-dlp -f "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[ext=mp4]" --merge-output-format mp4 -o media/koji.mp4 https://www.youtube.com/watch?v=61zI4eE92xM`
2. Upload:

   ```sh
   pnpm --filter @btl/scripts upload-r2 all       # every CC BY YouTube pick found in media/
   pnpm --filter @btl/scripts upload-r2 koji      # one id: media/koji.mp4 (or media/candidates/koji.mp4)
   pnpm --filter @btl/scripts upload-r2 path/to/file.mp4
   pnpm --filter @btl/scripts upload-r2 koji --force   # re-upload even if unchanged
   ```

`scripts/upload-r2.ts`:

- Uses `wrangler r2 object put --remote` from `apps/web` with your wrangler login, so you don't
  need an API token.
- Also uploads subtitles that sit next to the video: `<id>.vtt`, `<id>.srt`, `<id>.en.vtt`,
  `<id>.en.srt`. Generated tracks (`<id>.essential.vtt`) are not uploaded; those go through the
  API and `library.json`.
- Sets `Content-Type` (`video/mp4`, `text/vtt; charset=utf-8`, `application/x-subrip`) and
  `Cache-Control` (`public, max-age=31536000` for video, one day for subtitles).
- Skips a file if the public URL already returns the same `Content-Length`.
- Prints the public URL of each file. `all` also lists the picks that aren't downloaded yet.
- Refuses files over wrangler's **300 MiB** per-object limit. None of the current picks come
  close (720p, under 5 minutes). For a bigger file, re-encode it, or upload with the S3 API
  (`@aws-sdk/client-s3`, endpoint `https://<account-id>.r2.cloudflarestorage.com`) using an R2
  API token kept in `.env` as `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` /
  `CLOUDFLARE_ACCOUNT_ID`.

Set `R2_PUBLIC_URL` to skip the script's `wrangler r2 bucket dev-url get` lookup.

## How the bucket is set up

These steps were done once on 2 Dec 2026 and are listed here so they can be redone:

```sh
cd apps/web
npx wrangler r2 bucket create between-the-lines-media
npx wrangler r2 bucket dev-url enable between-the-lines-media
npx wrangler r2 bucket cors set between-the-lines-media --file ../../scripts/r2-cors.json
```

**CORS** (`scripts/r2-cors.json`) allows `GET`/`HEAD` and the `Range` request header from:

- `https://between-the-lines-app.pages.dev` and `https://between-the-lines-ehy.pages.dev`
- `http://localhost:` on ports 5173 (vite dev), 4173 (vite preview), 3000, 8080 and 8787. R2
  rejects a `localhost:*` wildcard, so each port is listed. Add another port to the file and
  re-run `cors set` if you need one.

It exposes `Content-Length`, `Content-Range`, `Accept-Ranges`, `Content-Type` and `ETag`. Preview
deployments (`<hash>.between-the-lines-app.pages.dev`) are not listed. A plain `<video src>`
without `crossorigin` doesn't need CORS at all, so playback still works there. Only canvas frame
grabs and `fetch` need it.

**Range requests / seeking:** R2 serves `Accept-Ranges: bytes` and answers `Range` with
`206 Partial Content`. Checked on 2 Dec 2026:

```sh
curl -s -o /dev/null -D - -H "Range: bytes=0-1023" \
  https://pub-657f13b23c994683b3b4365a2c62c72f.r2.dev/fantasmagorie.mp4
# HTTP/1.1 206 Partial Content, Content-Range: bytes 0-1023/4803755
```

Headless Edge, loading from `http://localhost:5173`, played the same file in a
`<video crossorigin="anonymous">`, seeked to 60 s (all responses 206), and read a frame into a
canvas without CORS errors. `fantasmagorie.mp4` (public domain, Émile Cohl 1908) stays in the
bucket as the smoke-test file.

**Caveat:** Cloudflare documents `r2.dev` URLs as rate-limited and meant for development, with
no edge cache. That's fine for a demo. For real traffic, attach a custom domain to the bucket
in the dashboard (R2 → bucket → Settings → Custom Domains) and change the base URL in
`films.ts`.

## Attribution

CC BY means anyone showing the video must credit the author, link the license and say whether
changes were made. Our audio description is a separate track, and the video file is
unmodified. The player page must show, for every R2-hosted video:

- the **attribution string**: title, author, license and source link. Exact strings are in
  docs/demo-candidates.md ("Please download"); put them in the film's `attribution` field in
  `scripts/films.ts`.
- the **license** as a link (`license: { name: "CC BY", url: "https://creativecommons.org/licenses/by/3.0/" }`;
  YouTube's "Creative Commons Attribution license (reuse allowed)" is CC BY 3.0).
- the **source page** (the YouTube URL) as `sourcePage`.

Public-domain films need no credit, but we show the source anyway (e.g. "Steamboat Willie (1928),
Walt Disney & Ub Iwerks. Public domain in the US. Source: archive.org"). NASA footage is credited
"NASA/JPL-Caltech" by convention.

Don't upload anything all-rights-reserved (the "Extension demo only" list in
docs/demo-candidates.md). Those stay on YouTube and only our description track is stored.
