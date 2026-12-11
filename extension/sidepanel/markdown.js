// A small Markdown renderer for model output.
//
// Safety: text is parsed into a tree and built with createElement /
// createTextNode only. Raw HTML in the text stays text (it is never parsed),
// and links are shown as their text with the address on hover, not as
// clickable links: model output can echo page text, so it must not be able to
// inject markup or send the user somewhere.
//
// Supported: paragraphs (single newlines become line breaks), # headings,
// **bold**, *italic*, ~~strike~~, `code`, fenced code blocks, - and 1. lists
// (nested by indentation), > quotes, --- rules and | tables |. Unclosed
// markers (mid-stream) render as plain text until they close.

const RE = {
  fence: /^\s{0,3}(```+|~~~+)\s*([\w+-]*)\s*$/,
  heading: /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
  hr: /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/,
  quote: /^\s{0,3}>\s?(.*)$/,
  item: /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/,
  tableSep: /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/,
};

const indentOf = (line) => line.match(/^ */)[0].length;

function isTableStart(lines, i) {
  return lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && RE.tableSep.test(lines[i + 1]);
}

function startsBlock(lines, i) {
  const l = lines[i];
  return RE.fence.test(l) || RE.heading.test(l) || RE.hr.test(l) || RE.quote.test(l) || RE.item.test(l) || isTableStart(lines, i);
}

const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());

/** Markdown text -> block tree. */
export function parseBlocks(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = line.match(RE.fence))) {
      const fence = m[1];
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++]);
      i++; // closing fence (or past the end while streaming)
      blocks.push({ type: 'code', lang: m[2], text: body.join('\n') });
      continue;
    }
    if ((m = line.match(RE.heading))) {
      blocks.push({ type: 'heading', level: m[1].length, children: parseInline(m[2]) });
      i++;
      continue;
    }
    if (RE.hr.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }
    if (RE.quote.test(line)) {
      const body = [];
      while (i < lines.length && RE.quote.test(lines[i])) body.push(lines[i++].match(RE.quote)[1]);
      blocks.push({ type: 'quote', children: parseBlocks(body.join('\n')) });
      continue;
    }
    if (RE.item.test(line)) {
      const [list, next] = parseList(lines, i);
      blocks.push(list);
      i = next;
      continue;
    }
    if (isTableStart(lines, i)) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null));
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(splitRow(lines[i++]));
      blocks.push({
        type: 'table',
        align: head.map((_, k) => align[k] ?? null),
        head: head.map(parseInline),
        rows: rows.map((r) => head.map((_, k) => parseInline(r[k] ?? ''))),
      });
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !startsBlock(lines, i))) para.push(lines[i++].trim());
    blocks.push({ type: 'paragraph', children: para.flatMap((l, k) => (k ? [{ type: 'br' }, ...parseInline(l)] : parseInline(l))) });
  }
  return blocks;
}

function parseList(lines, start) {
  const first = lines[start].match(RE.item);
  const base = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items = [];
  let cur = null;
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(RE.item);
    if (m && m[1].length === base) {
      if (/\d/.test(m[2]) !== ordered) break;
      cur = { lines: [m[3]] };
      items.push(cur);
      i++;
      continue;
    }
    if (!line.trim()) {
      // A blank line continues the list only if more of it follows.
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const nm = j < lines.length ? lines[j].match(RE.item) : null;
      if (j < lines.length && (indentOf(lines[j]) > base || (nm && nm[1].length === base && /\d/.test(nm[2]) === ordered))) {
        cur.lines.push('');
        i++;
        continue;
      }
      break;
    }
    if (indentOf(line) > base) {
      cur.lines.push(line.slice(Math.min(indentOf(line), base + 2)));
      i++;
      continue;
    }
    if (!startsBlock(lines, i)) { // lazy continuation of the item's text
      cur.lines.push(line.trim());
      i++;
      continue;
    }
    break;
  }
  const list = {
    type: 'list',
    ordered,
    start: ordered ? parseInt(first[2], 10) : 1,
    items: items.map((it) => parseBlocks(it.lines.join('\n'))),
  };
  return [list, i];
}

const INLINE = [
  { type: 'code', re: /`([^`\n]+)`/ },
  { type: 'escape', re: /\\([\\`*_{}[\]()#+\-.!|~>])/ },
  { type: 'strong', re: /\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)|__(?=\S)([\s\S]*?\S)__(?![A-Za-z0-9_])/ },
  { type: 'del', re: /~~(?=\S)([\s\S]*?\S)~~/ },
  { type: 'em', re: /\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)|(?<![A-Za-z0-9_])_(?=[^\s_])([\s\S]*?[^\s_])_(?![A-Za-z0-9_])/ },
  { type: 'link', re: /\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/ },
];

/** Inline markdown -> inline nodes. */
export function parseInline(text) {
  const out = [];
  const pushText = (t) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last?.type === 'text') last.text += t;
    else out.push({ type: 'text', text: t });
  };
  let rest = String(text ?? '');
  while (rest) {
    let best = null;
    for (const p of INLINE) {
      const m = p.re.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { p, m };
    }
    if (!best) {
      pushText(rest);
      break;
    }
    const { p, m } = best;
    pushText(rest.slice(0, m.index));
    if (p.type === 'code') out.push({ type: 'code', text: m[1] });
    else if (p.type === 'escape') pushText(m[1]);
    else if (p.type === 'link') out.push({ type: 'link', href: m[2], children: parseInline(m[1]) });
    else out.push({ type: p.type, children: parseInline(m[1] ?? m[2]) });
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

// ---- DOM -----------------------------------------------------------------------------

function el(tag, cls) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

function inlineNodes(nodes) {
  const frag = document.createDocumentFragment();
  for (const n of nodes) {
    if (n.type === 'text') frag.append(document.createTextNode(n.text));
    else if (n.type === 'br') frag.append(el('br'));
    else if (n.type === 'code') {
      const c = el('code');
      c.textContent = n.text;
      frag.append(c);
    } else if (n.type === 'link') {
      // Not clickable on purpose (see top of file); the address shows on hover.
      const s = el('span', 'md-link');
      s.title = n.href;
      s.append(inlineNodes(n.children));
      frag.append(s);
    } else {
      const e = el({ strong: 'strong', em: 'em', del: 'del' }[n.type]);
      e.append(inlineNodes(n.children));
      frag.append(e);
    }
  }
  return frag;
}

function blockNodes(blocks) {
  const frag = document.createDocumentFragment();
  for (const b of blocks) {
    switch (b.type) {
      case 'paragraph': {
        const p = el('p');
        p.append(inlineNodes(b.children));
        frag.append(p);
        break;
      }
      case 'heading': {
        const h = el('p', `md-h md-h${Math.min(b.level, 3)}`);
        h.setAttribute('role', 'heading');
        h.setAttribute('aria-level', String(b.level));
        h.append(inlineNodes(b.children));
        frag.append(h);
        break;
      }
      case 'code': {
        const pre = el('pre');
        const code = el('code');
        code.textContent = b.text;
        pre.append(code);
        frag.append(pre);
        break;
      }
      case 'hr':
        frag.append(el('hr'));
        break;
      case 'quote': {
        const q = el('blockquote');
        q.append(blockNodes(b.children));
        frag.append(q);
        break;
      }
      case 'list': {
        const list = el(b.ordered ? 'ol' : 'ul');
        if (b.ordered && b.start !== 1) list.start = b.start;
        for (const item of b.items) {
          const li = el('li');
          // Tight item: one paragraph renders inline, without a <p>.
          if (item.length && item[0].type === 'paragraph') {
            li.append(inlineNodes(item[0].children));
            li.append(blockNodes(item.slice(1)));
          } else {
            li.append(blockNodes(item));
          }
          list.append(li);
        }
        frag.append(list);
        break;
      }
      case 'table': {
        const wrap = el('div', 'md-table');
        const table = el('table');
        const thead = el('thead');
        const hr = el('tr');
        b.head.forEach((cell, k) => {
          const th = el('th');
          if (b.align[k]) th.style.textAlign = b.align[k];
          th.append(inlineNodes(cell));
          hr.append(th);
        });
        thead.append(hr);
        const tbody = el('tbody');
        for (const row of b.rows) {
          const tr = el('tr');
          row.forEach((cell, k) => {
            const td = el('td');
            if (b.align[k]) td.style.textAlign = b.align[k];
            td.append(inlineNodes(cell));
            tr.append(td);
          });
          tbody.append(tr);
        }
        table.append(thead, tbody);
        wrap.append(table);
        frag.append(wrap);
        break;
      }
      default:
        break;
    }
  }
  return frag;
}

/** Markdown text -> DocumentFragment, built without innerHTML. */
export function renderMarkdown(text) {
  return blockNodes(parseBlocks(text));
}
