import { robinhood } from './robinhood.js';

export const SITES = [robinhood];

function hostMatches(pattern, host) {
  if (pattern.startsWith('*.')) return host === pattern.slice(2) || host.endsWith(pattern.slice(1));
  return host === pattern;
}

export function siteForUrl(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  return SITES.find((s) => s.hosts.some((h) => hostMatches(h, host))) || null;
}

export function siteById(id) {
  return SITES.find((s) => s.id === id) || null;
}

export function resolvePageUrl(site, page, params = {}) {
  const def = site.pages[page];
  if (!def) throw new Error(`Unknown page "${page}" for site "${site.id}". Known: ${Object.keys(site.pages).join(', ')}`);
  return def.url.replace(/\{(\w+)\}/g, (_, k) => {
    if (params[k] == null) throw new Error(`Page "${page}" needs param "${k}".`);
    return encodeURIComponent(String(params[k]));
  });
}

export function describeSite(site) {
  return {
    id: site.id,
    name: site.name,
    hosts: site.hosts,
    pages: Object.fromEntries(Object.entries(site.pages).map(([k, v]) => [k, v])),
    guard: {
      defaultMode: site.guard?.defaultMode ?? 'off',
      riskyPatterns: (site.guard?.riskyPatterns ?? []).map(String),
      sensitivePaths: (site.guard?.sensitivePaths ?? []).map(String),
    },
  };
}
