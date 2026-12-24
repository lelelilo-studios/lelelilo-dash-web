const PLAYER = `
class Player extends AudioWorkletProcessor {
constructor(options) {
super();
const { wasm, seed } = options.processorOptions;
this.x = new WebAssembly.Instance(new WebAssembly.Module(wasm), {}).exports;
const x = this.x;
x.release(x.alloc(6e6), 6e6);
x.init(sampleRate, 1);
x.param(6, 1);
for (const kind of [31, 0, 3, 4, 5, 8, 10, 11, 20]) { x.event(kind, 1, 0); for (let i = 0; i < 20; i++) x.render(128); }
x.init(sampleRate, seed);
this.view = null;
this.port.onmessage = e => { try { this.take(e.data); } catch { this.x = null; } };
}
take(m) {
const x = this.x;
if (!x) return;
if (Array.isArray(m)) {
for (let i = 0; i < m.length; i += 4) m[i] ? x.param(m[i + 1], m[i + 2]) : x.event(m[i + 1], m[i + 2], m[i + 3]);
return;
}
const name = Uint8Array.from(m.id, c => c.charCodeAt(0)), bytes = m.pcm.length * 2;
const a = x.alloc(name.length), b = x.alloc(bytes);
new Uint8Array(x.memory.buffer).set(name, a);
new Int16Array(x.memory.buffer).set(m.pcm, b >> 1);
x.voice_pcm(a, name.length, b, m.pcm.length, m.rate);
x.release(a, name.length);
x.release(b, bytes);
}
process(_, outputs) {
const out = outputs[0], n = out[0].length, x = this.x;
if (!x) return false;
try {
const at = x.render(n) >> 2;
if (!this.view || this.view.buffer !== x.memory.buffer) this.view = new Float32Array(x.memory.buffer);
out[0].set(this.view.subarray(at, at + n));
if (out[1]) out[1].set(this.view.subarray(at + n, at + 2 * n));
} catch { this.x = null; return false; }
return true;
}
}
registerProcessor('dash-player', Player);
`;
const READER = `
let x = null;
const nothing = new Int16Array(0);
const read = bytes => {
const n = bytes.byteLength, at = x.alloc(n);
new Uint8Array(x.memory.buffer).set(new Uint8Array(bytes), at);
const frames = x.decode(at, n), from = x.decoded();
x.release(at, n);
return new Int16Array(x.memory.buffer.slice(from, from + frames * 2));
};
onmessage = ({ data }) => {
if (data.wasm) { x = new WebAssembly.Instance(new WebAssembly.Module(data.wasm), {}).exports; return; }
let pcm = nothing;
try { pcm = read(data.bytes); } catch {}
postMessage({ id: data.id, pcm, rate: x ? x.decoded_rate() : 0 }, pcm.length ? [pcm.buffer] : []);
};
`;
const source = text => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
const first = id => { const i = ['hello', 'jump', 'land', 'slide', 'near', 'stumble', 'crash'].findIndex(n => id.includes(n)); return i < 0 ? 99 : i; };
function readVoices(wasm, voices, done) {
const url = source(READER);
const worker = new Worker(url);
let left = voices.length;
const end = () => { worker.terminate(); URL.revokeObjectURL(url); };
if (!left) { end(); return; }
worker.onmessage = ({ data }) => { if (data.pcm.length) done(data); if (--left === 0) end(); };
worker.onerror = end;
worker.postMessage({ wasm });
for (const v of [...voices].sort((a, b) => first(a.id) - first(b.id))) worker.postMessage({ id: v.id, bytes: v.bytes });
}
export async function startSound({ wasm, voices = [], seed = 1 }) {
const silent = { event() {}, param() {}, resume() {}, suspend() {}, context: null };
const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
if (!Context || !globalThis.AudioWorkletNode) return silent;
let context;
try {
if (navigator.audioSession) navigator.audioSession.type = 'ambient';
} catch {  }
try { context = new Context({ latencyHint: 'interactive' }); } catch { return silent; }
let wanted = true;
const settle = () => {
const run = wanted && document.visibilityState !== 'hidden';
try {
if (run && context.state !== 'running' && context.state !== 'closed') context.resume().catch(() => {});
if (!run && context.state === 'running') context.suspend().catch(() => {});
} catch {  }
};
settle();
const touched = () => { if (context.state !== 'running') settle(); };
for (const type of ['pointerup', 'touchend', 'click']) addEventListener(type, touched, { passive: true });
document.addEventListener('visibilitychange', settle);
addEventListener('pagehide', settle);
addEventListener('pageshow', settle);
context.addEventListener('statechange', () => { if (context.state === 'interrupted') setTimeout(settle, 300); });
let node;
try {
const url = source(PLAYER);
await context.audioWorklet.addModule(url);
URL.revokeObjectURL(url);
node = new AudioWorkletNode(context, 'dash-player', {
numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { wasm, seed: seed >>> 0 },
});
node.connect(context.destination);
try { readVoices(wasm, voices, line => node.port.postMessage(line, [line.pcm.buffer])); } catch {  }
} catch {
try { context.close(); } catch {  }
return silent;
}
let batch = [];
const last = new Map();
const send = (...four) => {
if (!batch.length) queueMicrotask(() => { node.port.postMessage(batch); batch = []; });
batch.push(...four);
};
return {
event(kind, a = 1, b = 0) { send(0, kind, a, b); },
param(kind, v) {
const old = last.get(kind);
if (old !== undefined && v !== old && Math.abs(v - old) < 0.002 && v !== 0 && v !== 1) return;
if (v === old) return;
last.set(kind, v);
send(1, kind, v, 0);
},
resume() { wanted = true; settle(); },
suspend() { wanted = false; settle(); },
context,
};
}
