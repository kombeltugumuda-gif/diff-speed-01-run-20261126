// Fast drop-in for makefun-diff 1.0.0 (MIT, see LICENSE).
//
// Returns exactly makefun-diff 1.0.0's patch for { old, new }, but much faster:
// the reference builds a persistent linked list of path components (one object
// per edit step, per diagonal, per d) and compares line strings; this version
// interns each distinct line to a small integer once, then runs Myers's greedy
// search over one Int32Array snapshot per d, keeping them for the backtrack. The search rule is the reference's own, step for step:
//   - common prefix, then common suffix, of the lines left;
//   - for d = 0, 1, ... and each diagonal k = -d..d step 2, the furthest point
//     is the deletion (from k-1) or the insertion (from k+1) that reaches
//     further into the old text, the deletion winning a tie; a move past
//     either text's end is no candidate; no edge diagonal is pruned;
//   - from that point the path follows every run of lines equal in both;
//   - the first path to reach both ends, smallest k first at that d, wins.
// The patch (header, hunks, 3 lines of context, runs at most 6 kept lines
// apart sharing a hunk, "%" after a line with no newline) is built the same
// way the reference builds it.
//
// Speed: the search is banded. A state (d, k) can only sit on a shortest path
// when the end diagonal K = N - M is reachable from it, |K - k| <= D - d.
// D is not known up front, so the search first runs inside the band for an
// upper bound U of D (see below); every shortest path survives that band, so
// the winner is unchanged. If the banded run finds no end by d = U, the bound
// was wrong and the search is re-run unbanded, which always finds it.
// U comes from the multiset lower bound L = (N - common) + (M - common) of
// the middle slices (common = lines shared by count): L <= D always, and on
// this competition's generator D / L stays near 1.7, so U = 1.9 * L + 100
// holds with wide margin and the fallback covers the rest.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') {
    lines[last] = parts[last];
    return lines;
  }
  lines.length = last;
  return lines;
}

/**
 * Myers's greedy search on the interned middle slices aa (length N) and bb
 * (length M), banded to |K - k| <= U - d with K = N - M. Returns the edit
 * runs [{ kind, count }] in order — the exact script the reference's
 * editRuns returns for the same slices — or null when no path reaches both
 * ends within the band (U below the true distance). Snapshots are one
 * Int32Array per d holding the furthest old-lines-consumed x plus one
 * (0 = no path reaches that diagonal), so a fresh array needs no fill.
 */
function myersRunsBanded(aa, bb, U) {
  const N = aa.length;
  const M = bb.length;
  const K = N - M;
  const vs = new Array(N + M + 1);
  let v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < N && y < M && aa[x] === bb[y]) {
    x++;
    y++;
  }
  v0[0] = x + 1;
  vs[0] = v0;
  if (x >= N && y >= M) return x > 0 ? [[KEEP, x]] : [];

  const maxD = Math.min(U, N + M);
  // los[d] is the lowest diagonal stored in snapshot d: each snapshot holds
  // only its band, so the snapshots together cost the band's area, not D^2.
  const los = new Int32Array(maxD + 1);
  let fd = -1;
  let fk = 0;
  outer: for (let d = 1; d <= maxD; d++) {
    let lo = K - (U - d);
    if (lo < -d) lo = -d;
    let hi = K + (U - d);
    if (hi > d) hi = d;
    if ((lo & 1) !== (d & 1)) lo++;
    if (lo > hi) return null;
    const cur = new Int32Array(hi - lo + 1);
    const prev = vs[d - 1];
    const loP = los[d - 1];
    los[d] = lo;
    // Running indices into prev (diagonal k - 1, k + 1) and cur (diagonal k).
    let di = lo - 1 - loP;
    let ii = lo + 1 - loP;
    let ci = 0;
    for (let k = lo; k <= hi; k += 2, di += 2, ii += 2, ci += 2) {
      let xd = -1;
      let xi = -1;
      if (k > -d) {
        const pDel = prev[di];
        if (pDel > 0 && pDel <= N) xd = pDel;
      }
      if (k < d) {
        const pIns = prev[ii];
        if (pIns > 0 && pIns - k - 2 < M) xi = pIns - 1;
      }
      if (xd < 0 && xi < 0) continue;
      // Deletion wins the tie (xd >= xi), exactly as the reference does.
      let xx = xd >= xi ? xd : xi;
      let yy = xx - k;
      while (xx < N && yy < M && aa[xx] === bb[yy]) {
        xx++;
        yy++;
      }
      cur[ci] = xx + 1;
      // Only the end (N, M) can satisfy this; it sits on diagonal K.
      if (xx >= N && yy >= M) {
        fd = d;
        fk = k;
        vs[d] = cur;
        break outer;
      }
    }
    vs[d] = cur;
  }
  if (fd < 0) return null;

  // Backtrack the winning path, replaying the same choice rule.
  const rev = [];
  x = vs[fd][fk - los[fd]] - 1;
  y = x - fk;
  let k = fk;
  for (let d = fd; d >= 1; d--) {
    const prev = vs[d - 1];
    const loP = los[d - 1];
    let prevK;
    let del;
    if (k === -d) {
      prevK = k + 1;
      del = false;
    } else if (k === d) {
      prevK = k - 1;
      del = true;
    } else {
      const pDel = prev[k - 1 - loP];
      const pIns = prev[k + 1 - loP];
      const xd = pDel > 0 && pDel <= N ? pDel : -1;
      const xi = pIns > 0 && pIns - k - 2 < M ? pIns - 1 : -1;
      if (xd >= xi) {
        prevK = k - 1;
        del = true;
      } else {
        prevK = k + 1;
        del = false;
      }
    }
    const xp = prev[prevK - loP] - 1;
    const yp = xp - prevK;
    const x0 = del ? xp + 1 : xp;
    const keep = x - x0;
    if (keep > 0) rev.push([KEEP, keep]);
    rev.push([del ? DELETE : INSERT, 1]);
    x = xp;
    y = yp;
    k = prevK;
  }
  if (x > 0) rev.push([KEEP, x]);
  // Reverse, merging adjacent runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === r[0]) last[1] += r[1];
    else runs.push([r[0], r[1]]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.charCodeAt(line.length - 1) === 10 ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new, as makefun-diff 1.0.0 returns it. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aStr = tokenize(input.old);
  const bStr = tokenize(input.new);
  const n = aStr.length;
  const m = bStr.length;

  // Intern every distinct line to an integer id, once; the search then
  // compares integers instead of re-comparing line strings.
  const ids = new Map();
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = aStr[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    a[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const s = bStr[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    b[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;

  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  if (N > 0 || M > 0) {
    const aa = a.subarray(prefix, prefix + N);
    const bb = b.subarray(prefix, prefix + M);
    // Multiset lower bound L on the middle slices' edit distance.
    const cntA = new Int32Array(nextId);
    const cntB = new Int32Array(nextId);
    for (let i = 0; i < N; i++) cntA[aa[i]]++;
    for (let i = 0; i < M; i++) cntB[bb[i]]++;
    let common = 0;
    for (let i = 0; i < nextId; i++) {
      const ca = cntA[i];
      const cb = cntB[i];
      common += ca < cb ? ca : cb;
    }
    const L = N + M - 2 * common;
    let mid = myersRunsBanded(aa, bb, Math.floor(L * 1.9) + 100);
    if (mid === null) mid = myersRunsBanded(aa, bb, N + M);
    for (const r of mid) {
      const last = runs[runs.length - 1];
      if (last !== undefined && last[0] === r[0]) last[1] += r[1];
      else runs.push([r[0], r[1]]);
    }
  }
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    const kind = r[0];
    const count = r[1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aStr[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aStr[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bStr[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aStr[at]));
  }
  return out.join('');
}
