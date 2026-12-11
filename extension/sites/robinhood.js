// Site profile for Robinhood.
//
// Page URLs taken from the signed-in Robinhood web app (classic UI,
// `?classic=1`), checked 2026-12-10. Signed out, these redirect to the public
// marketing pages under /us/en/.

const RH = 'https://robinhood.com';
const classic = (path) => `${RH}${path}${path.includes('?') ? '&' : '?'}classic=1`;

export const robinhood = {
  id: 'robinhood',
  name: 'Robinhood',
  hosts: ['robinhood.com', '*.robinhood.com'],

  // Named pages. `{param}` placeholders are filled from tab_open's params.
  pages: {
    home: { url: classic('/'), description: 'Investing home: portfolio chart, buying power, held stocks and crypto.' },
    login: { url: `${RH}/login`, description: 'Login page. The user logs in themselves.' },
    stock: { url: classic('/stocks/{symbol}'), description: 'Stock detail page, e.g. symbol=AAPL.' },
    crypto: { url: classic('/crypto/{symbol}'), description: 'Crypto detail page, e.g. symbol=BTC.' },
    cryptoHome: { url: classic('/crypto'), description: 'Crypto home.' },
    portfolioOverview: { url: classic('/portfolio-overview'), description: 'Portfolio overview across accounts.' },
    retirement: { url: classic('/retirement'), description: 'Retirement accounts.' },
    investing: { url: classic('/account/investing'), description: 'Investing account details (what /account opens).' },
    cryptoAccount: { url: classic('/account/crypto'), description: 'Crypto account details.' },
    history: { url: classic('/account/history'), description: 'Account activity / history.' },
    recurring: { url: classic('/account/recurring'), description: 'Recurring investments (read only).' },
    statements: { url: classic('/account/reports-statements'), description: 'Reports and statements.' },
    taxCenter: { url: classic('/account/tax-center'), description: 'Tax center.' },
    settings: { url: classic('/account/settings'), description: 'Account settings.' },
  },

  // Signed out, Robinhood sends app pages to its public site under /us/en/
  // (and the login page lives at /login). Signed-in app pages never do.
  isSignedOutUrl(url) {
    try {
      const u = new URL(url);
      return /(^|\.)robinhood\.com$/.test(u.hostname) && /^\/(us\/en(\/|$)|login\b)/.test(u.pathname);
    } catch {
      return false;
    }
  },

  // Safety guard. Any click / typing / key press on an element whose text,
  // aria-label, name or value matches one of these patterns is treated as a
  // money-moving or account-changing action and needs user approval
  // (or is blocked outright in read-only mode).
  guard: {
    defaultMode: 'confirm', // 'read-only' | 'confirm' | 'off'
    riskyPatterns: [
      /\b(submit|place|review|confirm|send)\b.*\b(order|trade|transfer|buy|sell)\b/i,
      /^\s*(buy|sell|trade|submit|place order|review order|confirm|swipe to submit)\b/i,
      /\b(transfer|deposit|withdraw|withdrawal|send money|add funds|cash out)\b/i,
      /\b(cancel order|close position|exercise|roll)\b/i,
      /\b(change|update|delete|remove)\b.*\b(password|email|phone|bank|account|2fa|two-factor)\b/i,
      /\b(log ?out|sign ?out)\b/i,
    ],
    // URL paths where *every* interaction (beyond reading) needs approval.
    sensitivePaths: [
      /^\/account\/(transfers|banking|settings|recurring|stock-lending)/i,
      /^\/acats_create/i, // transfer a brokerage account in
      /\/order/i,
      /\/transfer/i,
    ],
  },
};
