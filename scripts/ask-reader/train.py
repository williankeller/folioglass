"""Fine-tunes the small encoder behind extension/data/reader.js and writes its weights.

  python -I scripts/ask-reader/train.py --data <prepare.mjs's folder> --base <bge-micro-v2 folder> --out reader.bin
         [--epochs 5] [--threads 3] [--check test/fixtures/reader-check.json] [--baseline]

--baseline trains only the second opinion, to see what the encoder adds.
"""
import argparse, json, math, os, random, struct, time
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from safetensors.torch import load_file

ap = argparse.ArgumentParser()
ap.add_argument('--data', required=True); ap.add_argument('--base', required=True); ap.add_argument('--out', default='reader.bin')
ap.add_argument('--epochs', type=int, default=8); ap.add_argument('--threads', type=int, default=3)
ap.add_argument('--batch', type=int, default=96); ap.add_argument('--lr', type=float, default=2e-4)
ap.add_argument('--seed', type=int, default=7); ap.add_argument('--smooth', type=float, default=0.05)
ap.add_argument('--minutes', type=float, default=14); ap.add_argument('--check'); ap.add_argument('--baseline', action='store_true')
a = ap.parse_args()
torch.set_num_threads(a.threads)
random.seed(a.seed); np.random.seed(a.seed); torch.manual_seed(a.seed)

data = json.load(open(os.path.join(a.data, 'data.json')))
vocab, classes, train, held = data['vocab'], data['classes'], data['train'], data['held']
WIDTH, HEADS, LAYERS, INNER, BAG = 384, 12, 3, 1536, 40
FAST = 'amx_bf16' in (open('/proc/cpuinfo').read() if os.path.exists('/proc/cpuinfo') else '')


class Layer(nn.Module):
    def __init__(self):
        super().__init__()
        self.q, self.k, self.v, self.o = (nn.Linear(WIDTH, WIDTH) for _ in range(4))
        self.up, self.down = nn.Linear(WIDTH, INNER), nn.Linear(INNER, WIDTH)
        self.n1, self.n2 = nn.LayerNorm(WIDTH, eps=1e-12), nn.LayerNorm(WIDTH, eps=1e-12)

    def forward(self, x, mask, drop):
        b, t, _ = x.shape
        q, k, v = (f(x).view(b, t, HEADS, -1).transpose(1, 2) for f in (self.q, self.k, self.v))
        y = F.scaled_dot_product_attention(q, k, v, attn_mask=mask[:, None, None, :], dropout_p=drop if self.training else 0.0)
        x = self.n1(x + F.dropout(self.o(y.transpose(1, 2).reshape(b, t, WIDTH)), drop, self.training))
        return self.n2(x + F.dropout(self.down(F.gelu(self.up(x), approximate='tanh')), drop, self.training))


class Net(nn.Module):
    def __init__(self, outputs):
        super().__init__()
        self.words, self.places, self.parts = nn.Embedding(len(vocab), WIDTH), nn.Embedding(60, WIDTH), nn.Embedding(2, WIDTH)
        self.norm = nn.LayerNorm(WIDTH, eps=1e-12)
        self.layers = nn.ModuleList(Layer() for _ in range(LAYERS))
        self.head = nn.Linear(WIDTH, outputs)

    def forward(self, ids, seconds, mask):
        at = torch.arange(ids.shape[1])
        x = self.words(ids) + self.places(at) + self.parts((at[None] >= seconds[:, None]).long())
        x = F.dropout(self.norm(x), 0.1, self.training)
        for layer in self.layers:
            x = layer(x, mask, 0.1)
        m = mask[..., None].to(x.dtype)
        return self.head(F.dropout((x * m).sum(1) / m.sum(1), 0.1, self.training))


def pretrained(net):
    w = {k: v.float() for k, v in load_file(os.path.join(a.base, 'model.safetensors')).items()}
    words = w['embeddings.word_embeddings.weight']
    bert = {t.strip(): i for i, t in enumerate(open(os.path.join(a.base, 'vocab.txt'), encoding='utf8'))}
    # A placeholder starts out meaning what it stands for.
    like = {'SYM': 'stock company apple', 'TIME': 'month week year', 'DAY': 'day date monday', 'USD': 'dollars money amount', 'PCT': 'percent percentage', 'N': 'number three', 'SHARES': 'shares number'}
    rows = []
    for t, i in zip(vocab, data['from']):
        if i >= 0: rows.append(words[i]); continue
        name = t.strip('{}'); second = name[-1] in '23'
        row = torch.stack([words[bert[x]] for x in like[name.rstrip('23')].split()]).mean(0)
        rows.append(row + (0.5 * words[bert['second' if name[-1] == '2' else 'third']] if second else 0))
    with torch.no_grad():
        net.words.weight.copy_(torch.stack(rows)); net.places.weight.copy_(w['embeddings.position_embeddings.weight'][:60]); net.parts.weight.copy_(w['embeddings.token_type_embeddings.weight'])
        net.norm.weight.copy_(w['embeddings.LayerNorm.weight']); net.norm.bias.copy_(w['embeddings.LayerNorm.bias'])
        for i, l in enumerate(net.layers):
            p = f'encoder.layer.{i}.'
            for mine, theirs in (('q', 'attention.self.query'), ('k', 'attention.self.key'), ('v', 'attention.self.value'), ('o', 'attention.output.dense'), ('up', 'intermediate.dense'), ('down', 'output.dense'), ('n1', 'attention.output.LayerNorm'), ('n2', 'output.LayerNorm')):
                m = getattr(l, mine); m.weight.copy_(w[p + theirs + '.weight']); m.bias.copy_(w[p + theirs + '.bias'])


def batch(rows):
    n = max(len(r['x']) for r in rows)
    ids = torch.zeros(len(rows), n, dtype=torch.long); mask = torch.zeros(len(rows), n, dtype=torch.bool)
    for i, r in enumerate(rows): ids[i, :len(r['x'])] = torch.tensor(r['x']); mask[i, :len(r['x'])] = True
    return ids, torch.tensor([r['s'] for r in rows]), mask, torch.tensor([r['y'] for r in rows])


intent_of = np.array([c[0] for c in classes])
def report(name, logits, rows):
    y = np.array([r['y'] for r in rows]); p = torch.softmax(logits, 1).numpy()
    top = p.argmax(1); ok = intent_of[top] == intent_of[y]; some = intent_of[y] >= 0
    top3 = np.array([intent_of[t] in intent_of[np.argsort(-q)[:3]] for q, t in zip(p, y)])
    line = f'{name}: top 1 {ok.mean():.3f}, top 3 {top3.mean():.3f}' + (f', of the answerable {ok[some].mean():.3f}, none kept {ok[~some].mean() if (~some).any() else 1:.3f}' if some.any() else '')
    print(line, flush=True); return ok.mean()


def predict(net, rows):
    net.eval(); out = []
    with torch.no_grad():
        for i in range(0, len(rows), 128): ids, s, m, _ = batch(rows[i:i + 128]); out.append(net(ids, s, m))
    return torch.cat(out)


def weights_for(rows):
    """Rare questions count for more, but not in full. "None" is many things, so it counts in full."""
    n = np.bincount([r['y'] for r in rows], minlength=len(classes)); w = 1 / np.sqrt(np.maximum(n, 1))
    w /= np.average(w[1:], weights=np.maximum(n[1:], 1)); w[0] = 1
    return torch.tensor(w, dtype=torch.float32)


class Bag(nn.Module):
    """Letter groups, words and pairs of words, averaged: the second opinion, and the baseline to beat."""
    def __init__(self):
        super().__init__(); self.grams = nn.EmbeddingBag(data['grams'], BAG, mode='mean'); self.out = nn.Linear(BAG, len(classes))
        nn.init.normal_(self.grams.weight, std=0.1)

    def forward(self, rows): g = [r['g'] or [0] for r in rows]; return self.out(self.grams(torch.tensor([x for r in g for x in r]), torch.tensor([0] + [len(r) for r in g[:-1]]).cumsum(0)))


def second_opinion(rounds=10):
    bag = Bag(); opt = torch.optim.Adam(bag.parameters(), lr=0.01); w = weights_for(train); n = rounds * math.ceil(len(train) / 256); k = 0
    for e in range(rounds):
        order = np.random.permutation(len(train))
        for i in range(0, len(order), 256):
            for g in opt.param_groups: g['lr'] = 0.01 * (1 - k / n)
            rows = [train[j] for j in order[i:i + 256]]; loss = F.cross_entropy(bag(rows), torch.tensor([r['y'] for r in rows]), weight=w, label_smoothing=0.02)
            opt.zero_grad(); loss.backward(); opt.step(); k += 1
    with torch.no_grad(): report('second opinion, held out' if held else 'second opinion, train', bag(held or train[:4000]), held or train[:4000])
    return bag


def save(net, bag, path):
    """int8 with one scale per row for the matrices, float32 for the rest. Puts the rounded weights back in the network."""
    tensors, blob = [], bytearray()
    def put(x):
        at = len(blob); blob.extend(x.tobytes()); return at
    named = [('words', net.words.weight), ('places', net.places.weight), ('parts', net.parts.weight), ('norm.w', net.norm.weight), ('norm.b', net.norm.bias), ('head.w', net.head.weight), ('head.b', net.head.bias), ('grams', bag.grams.weight), ('bag.w', bag.out.weight), ('bag.b', bag.out.bias)]
    for i, l in enumerate(net.layers):
        for m in ('q', 'k', 'v', 'o', 'up', 'down', 'n1', 'n2'): named += [(f'{i}.{m}.w', getattr(l, m).weight), (f'{i}.{m}.b', getattr(l, m).bias)]
    with torch.no_grad():
        for name, p in named:
            x = p.detach().numpy()
            if x.ndim == 1 or name == 'parts': tensors.append({'name': name, 'shape': list(x.shape), 'at': put(x.astype('<f4')), 'scales': None}); continue
            scale = np.maximum(np.abs(x).max(1), 1e-8).astype('<f4') / np.float32(127)
            q = np.clip(np.rint(x / scale[:, None]), -127, 127).astype(np.int8)
            tensors.append({'name': name, 'shape': list(x.shape), 'at': put(q), 'scales': put(scale)})
            p.copy_(torch.from_numpy(q.astype(np.float32) * scale[:, None]))
    head = json.dumps({'width': WIDTH, 'heads': HEADS, 'layers': LAYERS, 'inner': INNER, 'outputs': len(classes), 'classes': classes, 'intents': data['intents'], 'bag': {'size': data['grams'], 'width': BAG}, 'sure': 0.99, 'maybe': 0.2, 'vocab': vocab, 'tensors': tensors}, ensure_ascii=False, separators=(',', ':')).encode()
    with open(path, 'wb') as f: f.write(b'FGR1' + struct.pack('<I', len(head)) + head + blob)
    print(f'{path}: {os.path.getsize(path) / 1e6:.2f} MB')


bag = second_opinion()
if a.baseline: raise SystemExit

net = Net(len(classes)); pretrained(net)
# Word vectors barely move, so words that aren't in the training data keep their place among those that are.
groups = [{'params': [net.words.weight, net.places.weight, net.parts.weight], 'lr': a.lr * 0.15}, {'params': net.head.parameters(), 'lr': a.lr * 8}, {'params': [p for n, p in net.named_parameters() if n.split('.')[0] not in ('words', 'places', 'parts', 'head')], 'lr': a.lr}]
nn.init.normal_(net.head.weight, std=0.02); nn.init.zeros_(net.head.bias)
opt = torch.optim.AdamW(groups, weight_decay=0.01, fused=True); base = [g['lr'] for g in groups]
w = weights_for(train); steps = a.epochs * math.ceil(len(train) / a.batch); step = 0; start = time.time()
mean = {n: p.detach().clone() for n, p in net.named_parameters()}  # a running average of the weights: steadier than the last ones
for e in range(a.epochs):
    # Alike lengths together, in a random order.
    order = sorted(np.random.permutation(len(train)), key=lambda k: len(train[k]['x']) // 4)
    batches = [order[i:i + a.batch] for i in range(0, len(order), a.batch)]; random.shuffle(batches)
    net.train(); total = 0
    for at in batches:
        rate = min(1, (step + 1) / (0.06 * steps)) * max(0.02, 1 - step / steps)
        for g, lr in zip(opt.param_groups, base): g['lr'] = lr * rate
        ids, s, m, y = batch([train[k] for k in at])
        with torch.autocast('cpu', dtype=torch.bfloat16, enabled=FAST): scores = net(ids, s, m)
        loss = F.cross_entropy(scores.float(), y, weight=w, label_smoothing=a.smooth)
        opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step(); total += loss.item(); step += 1
        with torch.no_grad():
            k = min(0.997, step / (step + 20))
            for n, p in net.named_parameters(): mean[n].lerp_(p, 1 - k)
    print(f'round {e + 1}: loss {total / len(batches):.3f}, {time.time() - start:.0f}s', flush=True)
    if held: report('  held out', predict(net, held), held)
    if (time.time() - start) / 60 * (e + 2) / (e + 1) > a.minutes: print('Out of time'); break
with torch.no_grad():
    for n, p in net.named_parameters(): p.copy_(mean[n])
if held: report('averaged weights, held out', predict(net, held), held)
report('train', predict(net, train[:4000]), train[:4000])
save(net, bag, a.out)
if held: report('held out, rounded to int8', predict(net, held), held)
if a.check:
    rows = (held or train)[:: max(1, len(held or train) // 24)][:24]
    with torch.no_grad(): other = bag(rows)
    json.dump([{'text': r['t'], 'about': r.get('b', ''), 'ids': r['x'], 'second': r['s'], 'scores': [round(v, 3) for v in s.tolist()], 'other': [round(v, 3) for v in o.tolist()]} for r, s, o in zip(rows, predict(net, rows), other)], open(a.check, 'w'))
