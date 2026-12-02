// Groups the images that arrive at the same time and analyses them TOGETHER (one batch = one model run).
// While a batch is being analysed, the new images wait; if too many wait, the new one is refused (503).
const MAX_BATCH = Number(process.env.MAX_BATCH) || 4;       // images analysed together
const MAX_WAITING = Number(process.env.MAX_WAITING) || 20;  // images allowed to wait
const WAIT_MS = process.env.BATCH_WAIT_MS !== undefined ? Number(process.env.BATCH_WAIT_MS) : 15; // wait a little for more images
const PARALLEL = Number(process.env.PARALLEL) || 1;         // batches analysed at the same time

let running = 0;
let dropped = 0;
let batches = 0;
let images = 0;
let timer = null;
const waiting = [];

// analyse(model, picture, conf) -> { dets, ms, batch }  (batch = how many images were analysed with it)
function analyse(model, buf, conf) {
  return new Promise((resolve, reject) => {
    if (waiting.length >= MAX_WAITING) {
      dropped++;
      const err = new Error('Server busy, frame dropped');
      err.status = 503;
      return reject(err);
    }
    waiting.push({ model, buf, conf, resolve, reject });
    schedule(false);
  });
}

const limitFor = (model) => Math.min(MAX_BATCH, model.maxBatch || 1);

function schedule(afterRun) {
  if (running >= PARALLEL || !waiting.length) return;
  // go now if the batch is full, or if these images already waited during the last batch
  if (afterRun || !WAIT_MS || waiting.length >= limitFor(waiting[0].model)) return flush();
  timer ||= setTimeout(flush, WAIT_MS);
}

function flush() {
  clearTimeout(timer);
  timer = null;
  if (running >= PARALLEL || !waiting.length) return;

  const model = waiting[0].model;
  const group = [];
  while (waiting.length && group.length < limitFor(model) && waiting[0].model === model) group.push(waiting.shift());

  running++;
  batches++;
  images += group.length;
  const start = performance.now();
  model.predictBatch(group.map((g) => g.buf), group.map((g) => g.conf))
    .then((results) => {
      const ms = performance.now() - start;
      group.forEach((g, i) => g.resolve({ dets: results[i], ms, batch: group.length }));
    }, (err) => group.forEach((g) => g.reject(err)))
    .finally(() => { running--; schedule(true); });
}

const status = () => ({
  max_batch: MAX_BATCH, wait_ms: WAIT_MS, parallel: PARALLEL,
  running, waiting: waiting.length, dropped, batches, images,
  avg_batch: batches ? Math.round((images / batches) * 10) / 10 : 0,
});

module.exports = { analyse, status, MAX_BATCH };