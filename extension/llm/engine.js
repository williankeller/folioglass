// The local model (WebLLM on WebGPU), adapted from novaa's localModel.ts.
// The model downloads once into the browser's storage and loads from there
// after that. Nothing asked of it leaves this computer.

export const MODELS = {
  'Qwen3-4B-q4f16_1-MLC': {
    name: 'Qwen3 4B',
    size: '2.3 GB',
    vram: '3.4 GB',
    blurb: 'Best answers on most computers.',
  },
  'Qwen3-1.7B-q4f16_1-MLC': {
    name: 'Qwen3 1.7B',
    size: '1 GB',
    vram: '2 GB',
    blurb: 'Fastest, for older or laptop graphics. Plainer answers.',
  },
  'Phi-3.5-vision-instruct-q4f16_1-MLC': {
    name: 'Phi 3.5 Vision',
    size: '2.8 GB',
    vram: '4.5 GB',
    vision: true,
    blurb: 'Can take and look at screenshots when page text is not enough. Slower.',
  },
};

/** Whether the selected model can look at images (and so gets the screenshot tool). */
export const canSee = (model = state.model) => !!MODELS[model]?.vision;
export const DEFAULT_MODEL = 'Qwen3-4B-q4f16_1-MLC';

/** Tokens the models can hold (prompt + reply). */
export const CONTEXT_WINDOW = 4096;

export const canRunModels = typeof navigator !== 'undefined' && 'gpu' in navigator;
export const UNSUPPORTED = "This browser can't run the local model: it needs WebGPU (Chrome 113+ on a computer).";

let state = { model: null, status: canRunModels ? 'idle' : 'unsupported', progress: 0, error: null };
const listeners = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
};
export const getState = () => state;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let webllm = null;
const lib = () => (webllm ??= import('../vendor/web-llm.js'));

let engine = null;
let worker = null; // kept so a download can be cancelled
let loaded = null;
let loadQueue = Promise.resolve();

function loadError(err) {
  const message = err instanceof Error ? err.message : String(err);
  if (/out of memory|device.*lost|OOM/i.test(message)) return 'Your graphics card ran out of memory for this model. Try the smaller one.';
  if (/quota|storage/i.test(message)) return 'Not enough free disk space for the model. Free some space or pick the smaller one.';
  if (/fetch|network/i.test(message)) return 'The model download was interrupted. Check your connection and try again.';
  return `Couldn't load the model: ${message}`;
}

/** Switches to a model: loads it now if it's already downloaded, otherwise waits for download(). */
export async function selectModel(model) {
  if (!canRunModels || !MODELS[model]) return;
  if (state.model === model && !['idle', 'error'].includes(state.status)) return;
  set({ model, status: 'checking', progress: 0, error: null });
  try {
    const cached = await (await lib()).hasModelInCache(model);
    if (state.model !== model) return;
    if (cached) await load(model);
    else set({ status: 'not-downloaded' });
  } catch (err) {
    if (state.model === model) set({ status: 'error', error: loadError(err) });
  }
}

/** Downloads (once) and loads the selected model. */
/**
 * AI off: code-only mode (Snapshot, Flags, History and the bridge don't need a
 * model). Frees the graphics card; downloads stay unless removed.
 */
export async function turnOff() {
  set({ model: null, status: canRunModels ? 'off' : 'unsupported', progress: 0, error: null });
  loadQueue = loadQueue.then(async () => {
    if (engine && loaded) { loaded = null; await engine.unload().catch(() => {}); }
  });
  await loadQueue;
}

/**
 * Stops a download in progress. Files already downloaded stay in the browser's
 * cache, so downloading again later picks up from there.
 */
export function cancelDownload() {
  if (state.status !== 'loading') return;
  try { worker?.terminate(); } catch { /* already gone */ }
  worker = null;
  engine = null;
  loaded = null;
  loadQueue = Promise.resolve();
  set({ status: 'not-downloaded', progress: 0, error: null });
}

/**
 * The model that fits this computer: the 4B only where the hardware clearly
 * handles it (a discrete NVIDIA or AMD card and 8 GB+ of memory), otherwise
 * the 1.7B. Null without WebGPU.
 */
export async function recommendedModel() {
  if (!canRunModels) return null;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    const info = adapter.info ?? (await adapter.requestAdapterInfo?.()) ?? {};
    const vendor = String(info.vendor ?? '').toLowerCase();
    const memory = navigator.deviceMemory ?? 4; // GB, capped at 8 by the browser
    const bigBuffers = (adapter.limits?.maxBufferSize ?? 0) >= 1024 ** 3;
    if ((vendor === 'nvidia' || vendor === 'amd') && memory >= 8 && bigBuffers) return 'Qwen3-4B-q4f16_1-MLC';
    return 'Qwen3-1.7B-q4f16_1-MLC';
  } catch {
    return 'Qwen3-1.7B-q4f16_1-MLC';
  }
}

export function download() {
  if (!state.model) return Promise.resolve();
  // Ask the browser not to evict a multi-gigabyte download when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  return load(state.model);
}

function load(model) {
  set({ status: 'loading', progress: 0, error: null });
  const run = async () => {
    if (state.model !== model) return;
    if (engine && loaded === model) return set({ status: 'ready', progress: 1 });
    try {
      const { CreateWebWorkerMLCEngine } = await lib();
      const onProgress = (r) => state.model === model && set({ progress: r.progress });
      loaded = null;
      if (engine) {
        engine.setInitProgressCallback(onProgress);
        await engine.reload(model);
      } else {
        worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        engine = await CreateWebWorkerMLCEngine(worker, model, { initProgressCallback: onProgress });
      }
      loaded = model;
      if (state.model === model) set({ status: 'ready', progress: 1 });
    } catch (err) {
      if (state.model === model) set({ status: 'error', error: loadError(err) });
    }
  };
  loadQueue = loadQueue.then(run);
  return loadQueue;
}

/** Deletes the selected model's download to free disk space. */
export async function removeDownload(model = state.model) {
  if (!model) return;
  await loadQueue;
  if (loaded === model && engine) {
    loaded = null;
    await engine.unload().catch(() => {});
  }
  await (await lib()).deleteModelAllInfoInCache(model);
  if (state.model === model) set({ status: 'not-downloaded', progress: 0 });
  else set({}); // let listeners refresh "downloaded" badges
}

/** Which of MODELS are downloaded in this browser. */
export async function downloadedModels() {
  if (!canRunModels) return new Set();
  const { hasModelInCache } = await lib();
  const ids = Object.keys(MODELS);
  const has = await Promise.all(ids.map((id) => hasModelInCache(id).catch(() => false)));
  return new Set(ids.filter((_, i) => has[i]));
}

/** A short description of the graphics card WebGPU will use, or null. */
export async function gpuDescription() {
  if (!canRunModels) return null;
  try {
    const adapter = await navigator.gpu.requestAdapter(); // (powerPreference is ignored on Windows and logs a warning)
    if (!adapter) return null;
    const info = adapter.info ?? (await adapter.requestAdapterInfo?.()) ?? {};
    if (info.description) return info.description;
    const VENDORS = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', apple: 'Apple', qualcomm: 'Qualcomm', arm: 'Arm' };
    const vendor = VENDORS[info.vendor?.toLowerCase()] ?? info.vendor;
    const arch = info.architecture ? info.architecture.replace(/(^|[-\s])\w/g, (c) => c.toUpperCase()) : '';
    return [vendor, arch].filter(Boolean).join(' ') || null;
  } catch {
    return null;
  }
}

function notReady() {
  switch (state.status) {
    case 'off': return new Error('AI answers are off. Turn them on in Settings (the model downloads once).');
    case 'unsupported': return new Error(UNSUPPORTED);
    case 'not-downloaded': return new Error(`Download the model first (${MODELS[state.model]?.size}, once).`);
    case 'error': return new Error(state.error ?? "The model couldn't load.");
    default: return new Error("The model isn't ready yet. Try again in a moment.");
  }
}

let generating = Promise.resolve();

/**
 * Streams a reply as text pieces. Aborting the signal stops it mid-reply.
 * Qwen3's thinking mode is off: answers come faster and fit the small window.
 */
export async function* generate(messages, { maxTokens = 600, signal } = {}) {
  if (state.status === 'checking' || state.status === 'loading') {
    await new Promise((resolve) => {
      const stop = subscribe((s) => {
        if (s.status !== 'checking' && s.status !== 'loading') { stop(); resolve(); }
      });
    });
  }
  const current = engine;
  if (!current || state.status !== 'ready' || loaded !== state.model) throw notReady();

  const previous = generating;
  let release;
  generating = new Promise((r) => (release = r));
  const onAbort = () => current.interruptGenerate();
  try {
    await previous;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    signal?.addEventListener('abort', onAbort);
    const stream = await current.chat.completions.create({
      messages,
      max_tokens: maxTokens,
      temperature: 0.3,
      stream: true,
      // Qwen3 only: answer without a thinking pass (faster, fits the small window).
      ...(/^Qwen3/.test(loaded) ? { extra_body: { enable_thinking: false } } : {}),
    });
    for await (const chunk of stream) {
      if (signal?.aborted) break;
      const text = chunk.choices[0]?.delta?.content;
      if (text) yield text;
    }
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  } finally {
    signal?.removeEventListener('abort', onAbort);
    release();
  }
}
