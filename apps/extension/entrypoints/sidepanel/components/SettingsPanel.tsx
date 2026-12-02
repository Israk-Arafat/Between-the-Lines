import { type DescribeMode, NARRATION_TEST_TEXT } from "@btl/core";
import { MAX_RATE, MIN_RATE, type SmartPauseMode } from "../../../lib/narrate/settings.ts";
import { extensionDefaultVoice } from "../../../lib/narrate/voices.ts";
import { usePanel } from "./context.tsx";
import { Keys } from "./PanelHeader.tsx";
import { Button } from "./ui/button.tsx";
import { Label, Select, Slider } from "./ui/form.tsx";
import { Switch } from "./ui/switch.tsx";

const MODES: Array<{ value: DescribeMode; label: string; hint: string }> = [
  { value: "essential", label: "Essential", hint: "Only what you need to follow the story." },
  { value: "cinematic", label: "Cinematic", hint: "Adds mood, lighting and camera work." },
  { value: "learning", label: "Learning", hint: "Reads slides, code and on-screen text first." },
];

const SMART_PAUSE: Array<{ value: SmartPauseMode; label: string; hint: string }> = [
  { value: "off", label: "Off", hint: "Never pauses the video." },
  {
    value: "essential",
    label: "Essential",
    hint: "Pauses briefly for a key scene change that no pause in dialogue can fit, at most every 20 seconds.",
  },
  {
    value: "learning",
    label: "Learning",
    hint: "Also pauses for new slides and code changes in talk-heavy videos, at most every 10 seconds.",
  },
];

export function SettingsPanel() {
  const settings = usePanel((s) => s.settings);
  const update = usePanel((s) => s.updateSettings);
  const mode = usePanel((s) => s.mode);
  const changeMode = usePanel((s) => s.changeMode);
  const voices = usePanel((s) => s.voices);
  const announce = usePanel((s) => s.announce);
  const shortcuts = usePanel((s) => s.shortcuts);
  const openShortcutSettings = usePanel((s) => s.openShortcutSettings);
  const tts = settings.output === "tts";
  const automaticVoice = extensionDefaultVoice(voices);
  const selectedVoice = voices.find((voice) => voice.voiceName === settings.voiceName);
  const modeHint = MODES.find((m) => m.value === mode)?.hint;

  return (
    <details className="rounded-lg border border-edge bg-panel">
      <summary className="cursor-pointer p-4 font-display text-xl tracking-tight">
        Playback settings
      </summary>
      <div className="space-y-5 border-t border-edge p-4">
        <fieldset>
          <legend className="text-sm font-semibold text-ink">Speak descriptions with</legend>
          <div className="mt-2 space-y-2">
            {(
              [
                ["tts", "Built-in voice"],
                ["screen-reader", "My screen reader"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex cursor-pointer items-center gap-2 text-sm text-ink"
              >
                <input
                  type="radio"
                  name="output"
                  value={value}
                  className="size-4 accent-forest"
                  checked={settings.output === value}
                  onChange={() => void update({ output: value })}
                />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted">
            {tts
              ? "Chrome reads each description aloud."
              : "Start a screen reader such as Narrator, NVDA, or VoiceOver to hear descriptions in this mode."}
          </p>
          {!tts && (
            <Button
              variant="secondary"
              className="mt-2"
              onClick={() => announce(NARRATION_TEST_TEXT)}
            >
              Test screen reader
            </Button>
          )}
        </fieldset>

        <div className="space-y-1">
          <Label htmlFor="voice">Voice</Label>
          <Select
            id="voice"
            value={selectedVoice?.voiceName ?? ""}
            disabled={!tts}
            onChange={(e) => void update({ voiceName: e.target.value })}
          >
            <option value="">
              {automaticVoice ? `Automatic · ${automaticVoice.voiceName}` : "Automatic"}
            </option>
            {voices.map((v) => (
              <option key={v.voiceName} value={v.voiceName}>
                {v.voiceName}
                {v.lang ? ` (${v.lang})` : ""}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="rate">
            Speech rate: <output htmlFor="rate">{settings.rate.toFixed(2)}×</output>
          </Label>
          <Slider
            id="rate"
            min={MIN_RATE}
            max={MAX_RATE}
            step={0.05}
            value={settings.rate}
            disabled={!tts}
            aria-valuetext={`${settings.rate.toFixed(2)} times normal speed`}
            onChange={(e) => void update({ rate: Number(e.target.value) })}
          />
          <p className="text-xs text-muted">Faster speech fits longer descriptions in a pause.</p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <Switch
              id="ducking"
              checked={settings.ducking}
              onCheckedChange={(ducking) => void update({ ducking })}
            />
            <Label htmlFor="ducking">Lower the video while describing</Label>
          </div>
          <Label htmlFor="duck-level" className="block">
            Video volume while describing:{" "}
            <output htmlFor="duck-level">{Math.round(settings.duckLevel * 100)}%</output>
          </Label>
          <Slider
            id="duck-level"
            min={0}
            max={1}
            step={0.05}
            value={settings.duckLevel}
            disabled={!settings.ducking}
            aria-valuetext={`${Math.round(settings.duckLevel * 100)} percent`}
            onChange={(e) => void update({ duckLevel: Number(e.target.value) })}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="mode">Description style</Label>
          <Select
            id="mode"
            value={mode}
            aria-describedby="mode-hint"
            onChange={(e) => void changeMode(e.target.value as DescribeMode)}
          >
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
          <p id="mode-hint" className="text-xs text-muted">
            {modeHint} Changing it restarts the video's descriptions in the new style.
          </p>
        </div>

        <div className="space-y-1">
          <Label htmlFor="smart-pause">Pause the video for important visuals</Label>
          <Select
            id="smart-pause"
            value={settings.smartPause}
            aria-describedby="smart-pause-hint"
            onChange={(e) => void update({ smartPause: e.target.value as SmartPauseMode })}
          >
            {SMART_PAUSE.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
          <p id="smart-pause-hint" className="text-xs text-muted">
            {SMART_PAUSE.find((m) => m.value === settings.smartPause)?.hint} Playback resumes by
            itself; pressing play, seeking or any key cancels it.
          </p>
        </div>

        <section aria-labelledby="shortcuts-heading">
          <h2 id="shortcuts-heading" className="text-sm font-semibold text-ink">
            Keyboard shortcuts
          </h2>
          {shortcuts.length > 0 ? (
            <dl className="mt-2 space-y-2" data-testid="shortcuts">
              {shortcuts.map((c) => (
                <div key={c.name} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-ink">{c.description || c.name}</dt>
                  <dd>
                    <Keys shortcut={c.shortcut} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-2 text-sm text-muted">No shortcuts registered.</p>
          )}
          <Button variant="link" className="mt-2 px-0" onClick={openShortcutSettings}>
            Change shortcuts in Chrome
          </Button>
        </section>
      </div>
    </details>
  );
}
