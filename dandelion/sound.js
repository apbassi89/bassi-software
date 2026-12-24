// Key clicks and wind, made on the spot from noise. Browsers stay silent until the first click or key press.

let audio;
let noise;

const allowed = () => navigator.userActivation?.hasBeenActive ?? true;

function open() {
  if (!audio) {
    audio = new AudioContext();
    noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (audio.state === 'suspended') audio.resume();
  return audio.currentTime;
}

function fade(volume, start, length) {
  const gain = new GainNode(audio, { gain: 0 });
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0005, start + length);
  gain.connect(audio.destination);
  return gain;
}

// Filtered noise. The filter can slide from one frequency to another.
function hiss({ delay = 0, length, type = 'bandpass', from, to = from, q = 0.7, volume }) {
  const start = open() + delay;
  const source = new AudioBufferSourceNode(audio, { buffer: noise, loop: true });
  const filter = new BiquadFilterNode(audio, { type, frequency: from, Q: q });
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, start + length);
  source.connect(filter).connect(fade(volume, start, length));
  source.start(start, Math.random() * 0.9);
  source.stop(start + length);
}

// A short burst of noise over a low thock. Wider keys sound deeper.
export function click(key, down) {
  if (!allowed()) return;
  const start = open();
  const pitch = (down ? 1 : 1.35) * (0.94 + Math.random() * 0.12) / key.width ** 0.25;
  const volume = down ? 0.2 : 0.08;
  hiss({ length: 0.03, from: 2600 * pitch, q: 0.9, volume });
  const thock = new OscillatorNode(audio, { type: 'triangle', frequency: 210 * pitch });
  thock.frequency.exponentialRampToValueAtTime(95 * pitch, start + 0.05);
  thock.connect(fade(volume * 0.7, start, 0.07));
  thock.start(start);
  thock.stop(start + 0.08);
}

// A breath of wind.
export function wind(length, volume) {
  if (!allowed()) return;
  hiss({ length, from: 420, to: 2600, volume });
  hiss({ delay: 0.1, length: length * 0.8, type: 'highpass', from: 5200, volume: volume * 0.3 });
}

// A few seeds letting go.
export function rustle() {
  if (!allowed()) return;
  hiss({ delay: 0.05, length: 0.5, from: 1800, to: 4600, q: 0.8, volume: 0.035 });
}
