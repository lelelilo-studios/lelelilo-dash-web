const WORKER = `
let x = null;
const MOST = 1 << 20;
const put = bytes => { const at = x.alloc(bytes.length); new Uint8Array(x.memory.buffer).set(bytes, at); return at; };
onmessage = ({ data }) => {
if (data.module) { x = new WebAssembly.Instance(data.module, {}).exports; return; }
const { slot, way, skip, most, level, need, files: [a, b] } = data;
let count = 0;
try {
const at = [put(a), put(b)];
count = x.picture(way, at[0], a.length, at[1], b.length, skip, most);
x.release(at[0], a.length);
x.release(at[1], b.length);
for (let which = 0; which < count; which++) {
const width = x.picture_width(which);
for (let l = 0; ; l++) {
const len = x.picture_bytes(which, l), from = x.picture_at(which, l);
if (!len) break;
const row = Math.max(1, width >> l) * 4, step = Math.max(1, Math.floor(MOST / row));
for (let y = 0; y * row < len; y += step) {
const bytes = new Uint8Array(x.memory.buffer.slice(from + y * row, from + Math.min(len, (y + step) * row)));
postMessage([slot, which, level + l, y, bytes], [bytes.buffer]);
}
}
}
x.picture(9, 0, 0, 0, 0, 0, 0);
} catch { count = 0; }
postMessage([slot, count ? -1 : -2, need]);
};
`;
export function pictures(module) {
const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
const most = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
const workers = [], jobs = [], ready = [];
let rest = 0;
const give = w => {
const job = jobs.shift();
w.job = job;
if (job) w.postMessage(job, job.files.map(f => f.buffer));
else if (!rest) rest = setTimeout(sleep, 4000);
};
const sleep = () => { rest = 0; if (workers.every(w => !w.job)) for (const w of workers.splice(0)) w.terminate(); };
const hire = () => {
const w = new Worker(url);
w.onmessage = ({ data }) => { ready.push(data); if (data[1] < 0) give(w); };
w.onerror = () => { if (w.job) ready.push([w.job.slot, -2, w.job.need]); w.job = null; workers.splice(workers.indexOf(w), 1); w.terminate(); };
w.postMessage({ module });
workers.push(w);
return w;
};
return {
decode(slot, way, skip, most_, level, need, a, b) {
clearTimeout(rest); rest = 0;
jobs.push({ slot, way, skip, most: most_, level, need, files: [a, b] });
const idle = workers.find(w => !w.job) || (workers.length < most ? hire() : null);
if (idle) give(idle);
},
next() { return ready.shift(); },
};
}
