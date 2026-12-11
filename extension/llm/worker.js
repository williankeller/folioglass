// Runs the in-browser model off the side panel's main thread.
import { WebWorkerMLCEngineHandler } from '../vendor/web-llm.js';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
