// Read-only browsing helpers shared by the panel views and the Ask loop:
// find the Folioglass Robinhood tab, open a page in it, read it once it settles,
// take a screenshot. Nothing here clicks or types.

import { resolvePageUrl } from '../sites/index.js';
import { robinhood } from '../sites/robinhood.js';
import { rowsSettled } from '../data/portfolio.js';

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}

const isRobinhood = (url) => {
  try { return /(^|\.)robinhood\.com$/.test(new URL(url).hostname); } catch { return false; }
};

/** run(name, input) runs an extension tool and returns its result. stopReading(): end a long one early. */
export function createBrowser(run, stopReading = async () => {}) {
  async function agentTab() {
    const { tabs } = await run('tabs_list', {});
    return tabs.find((t) => t.active && isRobinhood(t.url)) ?? tabs.find((t) => isRobinhood(t.url)) ?? tabs.find((t) => t.active) ?? tabs[0] ?? null;
  }

  /** Opens a named Robinhood page in the Folioglass tab (or a new one). Returns { tabId, url, title }. */
  async function openPage(page, params = {}, { active = true } = {}) {
    const url = resolvePageUrl(robinhood, page, params);
    const tab = await agentTab();
    return tab ? run('navigate', { tabId: tab.tabId, url }) : run('tab_open', { url, active });
  }

  // Robinhood renders after load; read until the text stops growing.
  async function readSettled(tabId, signal) {
    let last = null;
    for (let i = 0; i < 8; i++) {
      await sleep(i === 0 ? 1200 : 700, signal);
      const page = await run('get_text', { tabId, maxChars: 20000 });
      if (last && page.text.length === last.text.length && page.text.length > 200) return page;
      last = page;
    }
    return last;
  }

  /**
   * Home page numbers (raw, see data/portfolio.js parseHome), once the holdings list is there.
   * active: whether a tab opened for this comes to the front.
   */
  async function readHome(signal, { active = true } = {}) {
    const tab = await openPage('home', {}, { active });
    let raw = null;
    let lastError = null;
    for (let i = 0; i < 16; i++) {
      await sleep(i === 0 ? 1500 : 700, signal);
      const prev = raw;
      try {
        raw = await run('extract', { tabId: tab.tabId, kind: 'robinhood-home' });
      } catch (e) {
        if (signal?.aborted) throw e;
        lastError = e; // the page may still be loading: try again
        raw = prev;
        continue;
      }
      if (robinhood.isSignedOutUrl(raw.url)) return { signedOut: true };
      if (rowsSettled(prev, raw)) break;
    }
    if (!raw && lastError) throw lastError;
    return raw;
  }

  /** A JPEG screenshot of the Folioglass tab as a data: URL (for a model that can see). */
  async function screenshot(tabId) {
    await run('tab_activate', { tabId }).catch(() => {});
    const r = await run('screenshot', { tabId, format: 'jpeg' });
    return `data:${r.image.mimeType};base64,${r.image.data}`;
  }

  return { run, stopReading, agentTab, openPage, readSettled, readHome, screenshot, isSignedOut: robinhood.isSignedOutUrl };
}
