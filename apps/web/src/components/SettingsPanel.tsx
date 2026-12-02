import { DUCK_LEVEL } from "../lib/narrator.ts";
import { MAX_RATE, MIN_RATE, type Settings } from "../settings.ts";

interface Props {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  voices: readonly SpeechSynthesisVoice[];
  voiceAvailable: boolean;
  hasCaptions: boolean;
}

export function SettingsPanel({ settings, update, voices, voiceAvailable, hasCaptions }: Props) {
  const usingVoice = settings.output === "voice";

  return (
    <>
      <fieldset>
        <legend className="font-semibold">Speak descriptions with</legend>
        <div className="mt-1 flex flex-wrap gap-x-6">
          <label className="check">
            <input
              type="radio"
              name="output"
              value="voice"
              checked={usingVoice && voiceAvailable}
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
              checked={!usingVoice || !voiceAvailable}
              onChange={() => update({ output: "screen-reader" })}
            />
            My screen reader
          </label>
        </div>
        <p className="mt-1 text-sm text-muted">
          {voiceAvailable
            ? "Screen-reader output uses your own voice and speed settings."
            : "Your browser has no built-in voice. Descriptions are sent to your screen reader."}
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="voice" className="block font-semibold">
            Voice
          </label>
          <select
            id="voice"
            className="field mt-1 w-full"
            value={settings.voiceURI ?? ""}
            disabled={!usingVoice || !voiceAvailable || voices.length === 0}
            onChange={(event) => update({ voiceURI: event.target.value || null })}
          >
            <option value="">Browser default</option>
            {voices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {voice.name} ({voice.lang})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rate" className="block font-semibold">
            Speech rate <output htmlFor="rate">{settings.rate.toFixed(2)}×</output>
          </label>
          <input
            id="rate"
            type="range"
            className="mt-3 w-full accent-forest"
            min={MIN_RATE}
            max={MAX_RATE}
            step={0.05}
            value={settings.rate}
            disabled={!usingVoice || !voiceAvailable}
            aria-valuetext={`${settings.rate.toFixed(2)} times normal speed`}
            onChange={(event) => update({ rate: Number(event.target.value) })}
          />
        </div>
      </div>

      <label className="check">
        <input
          type="checkbox"
          checked={settings.ducking}
          onChange={(event) => update({ ducking: event.target.checked })}
        />
        Lower the video to {Math.round(DUCK_LEVEL * 100)}% while describing
      </label>

      <section aria-labelledby="keys-heading" className="border-t border-edge pt-3">
        <h3 id="keys-heading" className="font-semibold">
          Keyboard shortcuts
        </h3>
        <label className="check mt-1 text-sm">
          <input
            type="checkbox"
            checked={settings.singleKeyShortcuts}
            onChange={(event) => update({ singleKeyShortcuts: event.target.checked })}
          />
          Enable single-letter shortcuts
        </label>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
          <li>
            <kbd>D</kbd> Audio description
          </li>
          <li>
            <kbd>R</kbd> Repeat
          </li>
          {hasCaptions && (
            <li>
              <kbd>C</kbd> Captions
            </li>
          )}
        </ul>
        <p className="mt-3 text-sm text-muted">You can always use these letters with Alt+Shift.</p>
      </section>
    </>
  );
}
