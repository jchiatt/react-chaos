// The song, made in the browser: eight bars of plucked notes over a bass.
const BEAT = 60 / 104 / 2; // an eighth note, in seconds
export const BEATS = 64;

const chords = [
  [57, 60, 64, 67], // Am7
  [53, 57, 60, 64], // Fmaj7
  [48, 52, 55, 59], // Cmaj7
  [55, 59, 62, 64], // G6
];
const pattern = [0, 2, 3, 1, 2, 3, 1, 2];

/** Plays from `from` until the returned function is called. `onBeat` hears every eighth note. */
export function startTune(
  from: number,
  onBeat: (beat: number) => void,
): () => void {
  const audio = new AudioContext();
  const out = audio.createGain();
  out.gain.value = 0.16;
  out.connect(audio.destination);

  const note = (midi: number, at: number, length: number, level: number) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    oscillator.connect(gain).connect(out);
    oscillator.start(at);
    oscillator.stop(at + length);
  };

  let beat = from;
  let at = audio.currentTime + 0.05;
  const schedule = () => {
    while (at < audio.currentTime + 0.12) {
      const chord = chords[Math.floor(beat / 16) % chords.length]!;
      const step = beat % 8;
      note(chord[pattern[step]!]! + 12, at, 0.7, 0.7);
      if (step === 0) note(chord[0]! - 12, at, 1.6, 1);
      if (step === 5) note(chord[0]! - 5, at, 0.5, 0.5);
      if (beat % 16 === 14) note(chord[3]! + 24, at, 0.9, 0.35);
      onBeat(beat);
      beat = (beat + 1) % BEATS;
      at += BEAT;
    }
  };
  schedule();
  const timer = setInterval(schedule, 40);
  return () => {
    clearInterval(timer);
    void audio.close();
  };
}
