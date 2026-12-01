import { DUCK_LEVEL } from "../lib/narrator.ts";
import { MAX_RATE, MIN_RATE, type Settings } from "../settings.ts";

interface Props {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  voices: readonly SpeechSynthesisVoice[];
  voiceAvailable: boolean;
  /** False for a video without dialogue, which has no captions to toggle. */
  hasCaptions: boolean;
  onRepeat: () => void;
}

export function SettingsPanel({
  settings,
  update,
  voices,
  voiceAvailable,
  hasCaptions,
  onRepeat,
}: Props) {
  const usingVoice = settings.output === "voice";

  return (
    <section aria-labelledby="settings-heading" className="card space-y-5">
      <h2 id="settings-heading" className="text-xl font-semibold">
        Description settings
      </h2>

      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <label className="check">
          <input
            type="checkbox"
            checked={settings.descriptions}
            onChange={(e) => update({ descriptions: e.target.checked })}
            aria-keyshortcuts="D Alt+Shift+D"
          />
          Audio description <kbd>D</kbd>
        </label>
        {hasCaptions && (
          <label className="check">
            <input
              type="checkbox"
              checked={settings.captions}
              onChange={(e) => update({ captions: e.target.checked })}
              aria-keyshortcuts="C Alt+Shift+C"
            />
            Captions <kbd>C</kbd>
          </label>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={settings.ducking}
            onChange={(e) => update({ ducking: e.target.checked })}
          />
          Lower the video to {Math.round(DUCK_LEVEL * 100)}% while describing
        </label>
      </div>

      <fieldset>
        <legend className="font-semibold">Speak descriptions with</legend>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          <label className="check">
            <input
              type="radio"
              name="output"
              value="voice"
              checked={usingVoice}
              disabled={!voiceAvailable}
              onChange={() => update({ output: "voice" })}
            />
            Built-in voice
          </label>
          <label className="check">
            <input
              type="radio"
              name="output"
              value="screen-reader"
              checked={!usingVoice}
              onChange={() => update({ output: "screen-reader" })}
            />
            My screen reader
          </label>
        </div>
        <p className="mt-2 text-sm text-slate-300">
          {voiceAvailable
            ? "“My screen reader” sends each description to NVDA, JAWS or VoiceOver through a live region, in your own voice and speed."
            : "This browser has no built-in voice, so descriptions go to your screen reader."}
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="voice" className="block font-semibold">
            Voice
          </label>
          <select
            id="voice"
            className="field mt-1 w-full"
            value={settings.voiceURI ?? ""}
            disabled={!usingVoice || voices.length === 0}
            onChange={(e) => update({ voiceURI: e.target.value || null })}
          >
            <option value="">Browser default</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rate" className="block font-semibold">
            Speech rate: <output htmlFor="rate">{settings.rate.toFixed(2)}×</output>
          </label>
          <input
            id="rate"
            type="range"
            className="mt-3 w-full accent-amber-300"
            min={MIN_RATE}
            max={MAX_RATE}
            step={0.05}
            value={settings.rate}
            disabled={!usingVoice}
            aria-valuetext={`${settings.rate.toFixed(2)} times normal speed`}
            onChange={(e) => update({ rate: Number(e.target.value) })}
          />
        </div>
      </div>

      <button
        type="button"
        className="button-secondary"
        onClick={onRepeat}
        aria-keyshortcuts="R Alt+Shift+R"
      >
        Repeat last description <kbd>R</kbd>
      </button>
    </section>
  );
}
