/**
 * Measures real speech time of every benchmark cue with the Windows default SAPI voice at rate 0
 * (the local voice Chrome and Edge `speechSynthesis` use on Windows), via Windows PowerShell's
 * System.Speech. Writes scripts/.cache/bench/tts.json: { text: seconds }.
 *
 *   pnpm --filter @btl/scripts bench:tts
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execa } from "execa";
import { BENCH_CACHE } from "./config.ts";
import { loadRuns } from "./judge.ts";

export const TTS_PATH = join(BENCH_CACHE, "tts.json");

const SCRIPT = `
param([string]$In, [string]$Out)
Add-Type -AssemblyName System.Speech
$texts = Get-Content -Raw -Encoding UTF8 $In | ConvertFrom-Json
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.Rate = 0
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$result = New-Object 'System.Collections.Generic.Dictionary[string,double]'
foreach ($t in $texts) {
  $ms = New-Object System.IO.MemoryStream
  $synth.SetOutputToAudioStream($ms, $fmt)
  $synth.Speak($t)
  $synth.SetOutputToNull()
  $result[$t] = [math]::Round($ms.Length / 32000.0, 3)
}
"voice=" + $synth.Voice.Name | Write-Host
$result | ConvertTo-Json -Compress | Set-Content -Encoding UTF8 $Out
`;

async function main() {
  const runs = await loadRuns();
  const known: Record<string, number> = existsSync(TTS_PATH)
    ? JSON.parse(await readFile(TTS_PATH, "utf8"))
    : {};
  const texts = [...new Set(runs.flatMap((r) => r.cues.map((c) => c.text)))].filter(
    (t) => known[t] === undefined,
  );
  console.log(`${texts.length} new cue texts to speak`);
  if (texts.length > 0) {
    const input = join(BENCH_CACHE, "tts-in.json");
    const output = join(BENCH_CACHE, "tts-out.json");
    const script = join(BENCH_CACHE, "tts.ps1");
    await writeFile(input, JSON.stringify(texts));
    await writeFile(script, SCRIPT);
    const { stdout } = await execa("powershell.exe", [
      ...["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
      ...["-In", input, "-Out", output],
    ]);
    console.log(stdout.trim());
    const measured = JSON.parse((await readFile(output, "utf8")).replace(/^\uFEFF/, ""));
    Object.assign(known, measured);
    await writeFile(TTS_PATH, `${JSON.stringify(known, null, 1)}\n`);
  }
  console.log(`tts.json has ${Object.keys(known).length} cues`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
