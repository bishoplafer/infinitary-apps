# Trains the "hey first mate" classifier on the embeddings features.py wrote, and scores it as the app would.
import sys, numpy as np, torch
from torch import nn
T = sys.argv[1] + "/work/"
torch.manual_seed(1); rng = np.random.default_rng(1); torch.set_num_threads(8)
load = lambda n: np.load(T + n + ".npy")
def long(name):
    frames, lengths = load(name), load(name + ".len")
    ends = np.cumsum(lengths)
    starts = np.concatenate([np.arange(e - n, e - 15) for e, n in zip(ends, lengths) if n >= 16])
    return frames, starts
def joined(parts):
    frames, starts, at = [], [], 0
    for f, s in parts:
        frames.append(f); starts.append(s + at); at += len(f)
    return np.concatenate(frames), np.concatenate(starts)
fans = load("fans")
per = 370  # frames in one 30 s quiet clip
quiet = (fans, np.concatenate([np.arange(i, i + per - 15) for i in range(0, len(fans) - per + 1, per)]))
frames, starts = joined([long("libri"), long("musan_train"), quiet])
pos, neg = torch.from_numpy(load("pos_train")), torch.from_numpy(load("neg_train"))
background = torch.from_numpy(frames)
span = torch.arange(16)
def windows(at):
    return background[torch.from_numpy(at)[:, None] + span].float()
class Phrase(nn.Module):
    def __init__(self):
        super().__init__()
        self.norm = nn.LayerNorm(96)
        self.body = nn.Sequential(nn.Flatten(), nn.Linear(1536, 128), nn.LayerNorm(128), nn.ReLU(), nn.Dropout(0.2),
                                  nn.Linear(128, 128), nn.LayerNorm(128), nn.ReLU(), nn.Linear(128, 1))
    def forward(self, x):
        return self.body(self.norm(x))
model = Phrase()
STEPS = 40000
optim = torch.optim.AdamW(model.parameters(), 1e-3, weight_decay=0.01)
plan = torch.optim.lr_scheduler.OneCycleLR(optim, 1e-3, total_steps=STEPS, pct_start=0.1)
hard = None
def pick(x, n):
    return x[torch.from_numpy(rng.integers(0, len(x), n))].float()
@torch.no_grad()
def scores(frames, starts, batch=8192):
    model.eval()
    b = torch.from_numpy(frames)
    out = [torch.sigmoid(model(b[torch.from_numpy(starts[i : i + batch])[:, None] + span].float()))[:, 0] for i in range(0, len(starts), batch)]
    model.train()
    return torch.cat(out).numpy()
for step in range(STEPS):
    weight = 1 + 30 * min(step / (0.8 * STEPS), 1)
    at = rng.choice(starts, 1024)
    if hard is not None:
        at = np.concatenate([at, rng.choice(hard, 512)])
    x = torch.cat([pick(pos, 384), pick(neg, 256), windows(at)])
    x = x + torch.randn_like(x) * 0.05
    y = torch.zeros(len(x), 1); y[:384] = 1
    loss = nn.functional.binary_cross_entropy_with_logits(model(x), y, weight=torch.where(y > 0, 1.0, float(weight) / 5), reduction="mean")
    optim.zero_grad(); loss.backward(); optim.step(); plan.step()
    if step % 5000 == 4999:
        s = scores(frames, starts)
        hard = starts[np.argsort(s)[-20000:]]
        print(step + 1, "loss", float(loss), "train background over 0.5:", int((s > 0.5).sum()), flush=True)
model.eval()
torch.save(model.state_dict(), T + "phrase.pt")
class Scored(nn.Module):
    def __init__(self, m): super().__init__(); self.m = m
    def forward(self, frames): return torch.sigmoid(self.m(frames))
torch.onnx.export(Scored(model).eval(), torch.zeros(1, 16, 96), T + "hey_first_mate.onnx", input_names=["frames"],
                  output_names=["score"], opset_version=17, dynamo=False)
def events(s, threshold, row):
    """Times the app would have opened Talk; it is not listening for about 5 s after each."""
    over, n, free = 0, 0, 0
    for i, v in enumerate(s):
        over = over + 1 if v >= threshold else 0
        if over >= row and i >= free:
            n, free, over = n + 1, i + 62, 0
    return n
stream = load("pos_stream")
heard = np.stack([scores(c, np.arange(len(c) - 15)) for c in stream])
tests = {}
for name in ["dev", "musan_test"]:
    f, st = long(name)
    tests[name] = (scores(f, st), len(st) * 0.08 / 3600)
test_neg = scores(load("neg_test").reshape(-1, 96), np.arange(len(load("neg_test"))) * 16)
for row in (1, 2, 3, 4):
    for threshold in (0.3, 0.5, 0.7, 0.8, 0.9, 0.95, 0.98):
        recall = np.mean([events(s, threshold, row) > 0 for s in heard])
        false = {n: round(events(s, threshold, row) / h, 3) for n, (s, h) in tests.items()}
        print(f"row {row} threshold {threshold}: heard {recall:.3f}, false per hour {false}, near phrases over {np.mean(test_neg >= threshold):.3f}")
print("hours", {n: round(h, 1) for n, (_, h) in tests.items()})
