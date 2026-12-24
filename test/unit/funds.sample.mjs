// A made-up all-funds file, shared by the tests.
export const sample = () => ({
  v: 1, built: '2026-12-20', countries: ['US', 'TW'], sectors: ['Tech', 'Energy'],
  sec: {
    t: ['AAA', 'BBB.A', 'BBB.B', '', 'INNER', 'TWN', 'LOOP'],
    n: ['Aaa Inc', 'Bbb Inc', 'Bbb Inc', 'Cash', 'Inner Fund', 'Taiwan Co', 'Loop Fund'],
    c: [0, 0, 0, -1, 0, 1, 0], s: [0, 1, 1, -1, -1, 0, -1], k: 'EEECFEF', g: [0, 1, 1, 3, 4, 5, 6],
  },
  funds: [
    { t: 'OUTER', n: 'Outer Fund', d: '2026-09-30', f: 0.1, k: 'stock', src: 'sec', h: [0, 4], w: [50000, 50000] },
    { t: 'INNER', n: 'Inner Fund', d: '2026-10-31', f: 0.2, k: 'stock', src: 'sec', h: [0, 1, 1, 1, 2], w: [40000, 20000, 10000, 10000, 20000] },
    { t: 'LOOP', n: 'Loop Fund', d: '2026-10-31', f: null, k: 'stock', src: 'sec', h: [6], w: [100000], x: [['Nasdaq-100', 300, 'swap']], note: ['Uses swaps'] },
  ],
});
