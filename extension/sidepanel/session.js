// The Robinhood connection: the "Launch Robinhood" button, and the hand-off
// when Robinhood needs the user to sign in. Folioglass never types into the
// login page; it waits until the tab shows a signed-in page.

import { resolvePageUrl } from '../sites/index.js';
import { robinhood } from '../sites/robinhood.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 1500;

/**
 * run(name, input): run an extension tool. onTabsChanged(): refresh tab list.
 * Returns { launch, noteSignedOut, state }.
 */
export function initSession({ run, onTabsChanged, onChange = () => {} }) {
  let state = 'idle'; // idle | opening | needs-login | connected | error
  let tabId = null;
  let poll = null;
  let error = '';

  function render() {
    const card = $('rh-card');
    card.dataset.state = state;
    const [title, text, button] = {
      idle: ['Robinhood', 'Open Robinhood in a Folioglass tab. You stay in control: Folioglass only reads and navigates.', 'Launch Robinhood'],
      opening: ['Opening Robinhood…', 'Checking whether you are signed in.', null],
      'needs-login': ['Your turn: sign in', 'Robinhood needs you to sign in. Sign in yourself in the Robinhood tab; Folioglass never sees or types passwords. It continues once you are in.', 'Go to the sign-in tab'],
      connected: ['Robinhood is open', 'You are signed in. Ask a question below and Folioglass reads the right pages.', 'Show Robinhood tab'],
      error: ['Couldn’t open Robinhood', error, 'Try again'],
    }[state];
    $('rh-title').textContent = title;
    $('rh-text').textContent = text;
    $('rh-launch').hidden = !button;
    if (button) $('rh-launch').textContent = button;
    $('rh-launch').className = `btn ${state === 'connected' ? '' : 'primary'}`;
  }

  function set(next, err = '') {
    state = next;
    error = err;
    render();
    onChange(next);
    if (next === 'needs-login') startPolling();
    else stopPolling();
  }

  // The Folioglass tab showing Robinhood, if any.
  async function findTab() {
    const { tabs } = await run('tabs_list', {});
    const rh = tabs.filter((t) => /(^|\.)robinhood\.com$/.test(new URL(t.url || 'about:blank').hostname || ''));
    return rh.find((t) => t.tabId === tabId) ?? rh.find((t) => t.active) ?? rh[0] ?? null;
  }

  // Robinhood redirects signed-out visitors after load; give it a moment.
  async function settle(id) {
    let url = '';
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const { tabs } = await run('tabs_list', {});
      const t = tabs.find((x) => x.tabId === id);
      if (!t) return null;
      if (t.url === url && i >= 2) break;
      url = t.url;
    }
    return url;
  }

  function startPolling() {
    if (poll) return;
    poll = setInterval(async () => {
      try {
        const tab = await findTab();
        if (!tab) return set('idle');
        if (!robinhood.isSignedOutUrl(tab.url)) {
          tabId = tab.tabId;
          set('connected');
        }
      } catch { /* panel busy or tab navigating: try again next tick */ }
    }, POLL_MS);
  }
  function stopPolling() {
    clearInterval(poll);
    poll = null;
  }

  async function launch() {
    if (state === 'needs-login' || state === 'connected') {
      const tab = await findTab().catch(() => null);
      if (tab) return run('tab_activate', { tabId: tab.tabId }).catch(() => {});
    }
    set('opening');
    try {
      const home = resolvePageUrl(robinhood, 'home');
      let tab = await findTab();
      if (tab) tab = await run('navigate', { tabId: tab.tabId, url: home });
      else tab = await run('tab_open', { url: home });
      tabId = tab.tabId;
      onTabsChanged();
      const url = await settle(tabId);
      if (url == null) return set('idle');
      set(robinhood.isSignedOutUrl(url) ? 'needs-login' : 'connected');
    } catch (e) {
      set('error', e.message);
    }
  }

  // Called when a page read shows the user is signed out.
  function noteSignedOut() {
    if (state !== 'needs-login') set('needs-login');
  }

  $('rh-launch').onclick = launch;
  render();
  // Pick up a Robinhood tab that is already open and signed in.
  findTab().then((t) => {
    if (!t || state !== 'idle') return;
    tabId = t.tabId;
    set(robinhood.isSignedOutUrl(t.url) ? 'needs-login' : 'connected');
  }).catch(() => {});

  return { launch, noteSignedOut, get state() { return state; } };
}
