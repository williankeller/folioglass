// Tracks which tabs the agent may control. Agent tabs live in one tab group
// ("Agent") so the user can always see what the agent is touching.
// State is kept in chrome.storage.session so it survives service-worker restarts.

const KEY = 'agentTabs';
// Folioglass's own group: Chrome offers a fixed set of colors, and yellow is the
// closest to Folioglass's sand and umber.
const GROUP_TITLE = 'Folioglass';
const GROUP_COLOR = 'yellow';

async function load() {
  const { [KEY]: s } = await chrome.storage.session.get(KEY);
  return s || { tabIds: [], activeTabId: null, groupId: null };
}
async function save(s) {
  await chrome.storage.session.set({ [KEY]: s });
}

async function ensureGroup(state, tabId) {
  try {
    if (state.groupId != null) {
      await chrome.tabGroups.get(state.groupId);
      await chrome.tabs.group({ groupId: state.groupId, tabIds: [tabId] });
      await chrome.tabGroups.update(state.groupId, { title: GROUP_TITLE, color: GROUP_COLOR }).catch(() => {});
      return;
    }
  } catch { /* group was closed */ }
  state.groupId = await chrome.tabs.group({ tabIds: [tabId] });
  await chrome.tabGroups.update(state.groupId, { title: GROUP_TITLE, color: GROUP_COLOR });
}

export async function adopt(tabId) {
  const s = await load();
  if (!s.tabIds.includes(tabId)) s.tabIds.push(tabId);
  s.activeTabId = tabId;
  try { await ensureGroup(s, tabId); } catch { /* grouping is cosmetic */ }
  await save(s);
}

export async function release(tabId) {
  const s = await load();
  s.tabIds = s.tabIds.filter((id) => id !== tabId);
  if (s.activeTabId === tabId) s.activeTabId = s.tabIds.at(-1) ?? null;
  await save(s);
}

export async function setActive(tabId) {
  const s = await load();
  await requireAgentTab(tabId, s);
  s.activeTabId = tabId;
  await save(s);
}

async function requireAgentTab(tabId, s) {
  if (!s.tabIds.includes(tabId)) {
    throw new Error(`Tab ${tabId} is not an agent tab. Open one with tab_open, or ask the user to attach it (tab_attach).`);
  }
}

// Resolve the tab a tool call targets: explicit tabId, or the last active agent tab.
export async function resolveTab(tabId) {
  const s = await load();
  const id = tabId ?? s.activeTabId;
  if (id == null) throw new Error('No agent tab yet. Call tab_open first.');
  await requireAgentTab(id, s);
  try {
    return await chrome.tabs.get(id);
  } catch {
    await release(id);
    throw new Error(`Tab ${id} no longer exists.`);
  }
}

export async function list() {
  const s = await load();
  const tabs = [];
  for (const id of s.tabIds) {
    try {
      const t = await chrome.tabs.get(id);
      tabs.push({ tabId: t.id, title: t.title, url: t.url, status: t.status, active: id === s.activeTabId });
    } catch { /* closed */ }
  }
  return tabs;
}

export function waitForLoad(tabId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    const onUpdated = (id, info) => { if (id === tabId && info.status === 'complete') finish(); };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((t) => { if (t.status === 'complete') finish(); }).catch(finish);
  });
}

chrome.tabs.onRemoved.addListener((tabId) => { release(tabId); });
