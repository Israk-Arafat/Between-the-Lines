# Between the Lines: 3-minute demo video

## Plan

**Goal:** within 3 minutes, judges should *feel* the problem, see it solved live, see how Muse Ember is used and see proof that the work was built during the hackathon.

**Timing:** about 400 spoken words at a relaxed pace. Each line is short so it's easy to say. Record each scene separately and join them.

**What counts as "built during the hackathon" (say it, show it):**
- The repo started empty on **Nov 30** (one commit: LICENSE + README). Every line of code after that was written during the event.
- Built: web player and gallery, Chrome extension, backend API (Cloudflare Worker), batch pipeline, prompts, benchmark.
- **Not mine:** the films (Blender Foundation, Disney 1928 public domain, Buster Keaton 1920, NASA), open-source libraries (React, WXT, Hono), Muse Ember itself, and the browser's built-in voice.

### Setup checklist (before recording)
- [ ] Screen 1920×1080, browser zoom 100%, bookmarks bar hidden, notifications off.
- [ ] Recorder: OBS or Windows Game Bar (Win+G). **Record system audio**, so the spoken descriptions are captured.
- [ ] Extension loaded from the release zip; side panel opens on the B icon.
- [ ] Pick the YouTube video for the live scene (suggested: Blender "Interface Overview", `youtube.com/watch?v=8XyIYRW_2xk`, captions on). Play it once to warm up, then reload, so the live scene starts clean.
- [ ] Tabs open in order: homepage → gallery (Coffee Run) → YouTube video → GitHub commit history → `docs/benchmark.md` or the homepage benchmark card.
- [ ] A simple pipeline diagram slide (see Scene 5), or the Mermaid diagram from the README.

---

## Script

> **[Bracketed text]** = what's on screen. Plain text = what you say.

### Scene 1: The hook (0:00–0:20)

**[Black screen. Coffee Run plays with descriptions OFF. Only music.]**

Close your eyes for a second.
This is a short film. No dialogue. 
If you're blind, this is all you get.

Same clip, descriptions ON. Now listen again.
That's audio description. And almost no online video platform has it.

### Scene 2: The problem (0:20–0:35)

**[Title card: "Professional audio description: about $15 per minute."]**

Professional human audio description typically costs between $15 and $75 per minute. lowest can be 3-5 dollar per minute.
So YouTube, online courses and indie films mostly go without.
I wanted to make it cost almost nothing.

### Scene 3: What I built, part 1: the web player (0:35–1:05)

**[Title card: "Built during the hackathon: Nov 30 – Dec 2." Then the homepage. Click Play sample on the Tears of Steel clip.]**

This is Between the Lines. I built it from scratch during this hackathon.

**[Sample plays: a dialogue line, then a description, then dialogue.]**

It finds the pauses between lines of dialogue
and fills them with short descriptions that fit exactly.
It never talks over the actors.

**[Gallery: point at the "Best demos" row.]**

we have more example in this gallery. where you can try how my application works. The gallery has twenty-six open-licensed videos:
silent films, animation, tutorials.
All described by Muse Ember.

### Scene 4: What I built, part 2: the Chrome extension (1:05–1:45)

**[YouTube tutorial. Click the B icon. The side panel opens.]**

The same engine runs on extenstion, we can even use YouTube

**[Panel shows live descriptions arriving and the cost meter ticking.]**

It reads the captions, watches for scene changes,
and asks Muse Ember to describe what's new, just before each gap.

**[A smart pause happens: the video pauses, the description is read, the video resumes.]**

Tutorials barely stop talking.
So when something important changes on screen, it pauses,
describes it, and keeps going.

**[Settings: switch output to "My screen reader".]**

Blind users can also send descriptions to their own screen reader.

### Scene 5: How Muse Ember is used (1:45–2:20)

**[Diagram: Captions → Gaps → Scene changes → Muse Ember → Word check → Voice → Saved track]**

Free code does the easy work first:
finding gaps, and picking only the frames that changed.

Muse Ember sees those frames and the time it has to speak.
Structured output gives each gap a word limit,
so every line fits.

The style guide sits in the prompt cache,
so most input tokens cost almost nothing.
Live calls use minimal reasoning, so answers arrive in about two seconds.

And every finished track is saved.
The next viewer gets it for free.

### Scene 6: Proof it works: the benchmark (2:20–2:45)

**[Homepage benchmark card, or the docs/benchmark.md table.]**

I benchmarked 1,597 descriptions across ten videos.
Zero talk-overs. Zero lines over their word limit.
Under one invented detail in a thousand.
And it costs about six cents an hour of video live,
and under thirty cents an hour for the gallery's quality tracks.

### Scene 7: Close (2:45–3:00)

**[GitHub commit history scrolled from Nov 30 to Dec 2, then the logo.]**

The repo started empty on November 30th.
Everything here was built in three days, on Muse Ember.
Films are open-licensed. The voice is your browser's.

Between the Lines.
Audio description, for every video.

---

## Tips

- **Speak slower than feels natural.** The descriptions need room too.
- **Let the product talk.** In Scenes 1 and 3, pause your narration for 3–5 seconds so judges hear the descriptions.
- **Cost per hour** comes from the homepage benchmark table: $0.06/hour live, $0.13–$0.28/hour for the quality tracks.
- **If time runs over,** cut the screen reader line in Scene 4 first, then the gallery line in Scene 3.
- **Captions:** add burned-in captions for your own narration (Clipchamp can generate them). It's an accessibility project, so judges will notice.
