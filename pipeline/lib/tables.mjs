// Small CSV and XLSX readers for fund companies' holdings files.
import { inflateRawSync } from 'node:zlib';
import { unescapeXml } from './nport.mjs';

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

/** Files in a zip, by name. */
export function unzip(buf) {
  const out = new Map();
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const [nameLen, extraLen, noteLen] = [28, 30, 32].map((o) => buf.readUInt16LE(at + o));
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    out.set(name, () => (method === 8 ? inflateRawSync(data) : data));
    at += 46 + nameLen + extraLen + noteLen;
  }
  return out;
}

/** The first sheet of a workbook as rows of strings. */
export function parseXlsx(buf) {
  const zip = unzip(buf);
  const read = (n) => zip.get(n)?.().toString('utf8') ?? '';
  const text = (x) => unescapeXml([...x.matchAll(/<(?:x:)?t(?:\s[^>]*)?>([^<]*)</g)].map((m) => m[1]).join(''));
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<(?:x:)?si>([\s\S]*?)<\/(?:x:)?si>/g)].map((m) => text(m[1]));
  const sheet = read([...zip.keys()].filter((k) => /^xl\/worksheets\/sheet\d*\.xml$/.test(k)).sort()[0]);
  return [...sheet.matchAll(/<(?:x:)?row\b[^>]*>([\s\S]*?)<\/(?:x:)?row>/g)].map(([, r]) => {
    const cells = [];
    for (const [, a, body = ''] of r.matchAll(/<(?:x:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:x:)?c>)/g)) {
      const col = [...(a.match(/\br="([A-Z]+)/)?.[1] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      const v = body.match(/<(?:x:)?v>([^<]*)</)?.[1];
      cells[col < 0 ? cells.length : col] = /t="s"/.test(a) ? shared[Number(v)] ?? '' : /t="inlineStr"/.test(a) ? text(body) : unescapeXml(v ?? '');
    }
    return Array.from(cells, (c) => (c ?? '').trim());
  });
}
