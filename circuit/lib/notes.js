// 音符：简谱 21 个音。'-1' 是低音 1，'1' 是中音 1，'+1' 是高音 1。
const DIGITS = ['1', '2', '3', '4', '5', '6', '7'];

export const NOTE_ROWS = Object.freeze([
  ['低音', DIGITS.map(d => `-${d}`)],
  ['中音', DIGITS],
  ['高音', DIGITS.map(d => `+${d}`)],
]);

export const NOTES = Object.freeze(NOTE_ROWS.flatMap(([, row]) => row));

// '+5' → { digit: '5', octave: 1 }；octave 是 -1、0、1。
export function noteParts(note) {
  return { digit: note.at(-1), octave: note[0] === '-' ? -1 : note[0] === '+' ? 1 : 0 };
}

// 大调音阶各音比 1 高几个半音。
const SEMITONES = [0, 2, 4, 5, 7, 9, 11];

// 频率（Hz）：1 = C，中音 1 是 C4，十二平均律，A4 = 440。
export function noteFreq(note) {
  const { digit, octave } = noteParts(note);
  return 440 * 2 ** ((SEMITONES[digit - 1] - 9) / 12 + octave);
}
