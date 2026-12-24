// 취향 추천: 눌러 본 게임, 좋아한 게임과 스팀 태그가 많이 겹치는 할인 게임을 고릅니다.
// 취향은 이 폰에만 저장합니다.
const Taste = (() => {
  let data = { liked: [], hidden: [], seen: [] };
  try {
    const saved = JSON.parse(localStorage.getItem('taste'));
    if (Array.isArray(saved?.liked) && Array.isArray(saved?.hidden)) data = { seen: [], ...saved };
  } catch { /* 저장된 취향 없음 */ }
  const save = () => { try { localStorage.setItem('taste', JSON.stringify(data)); } catch { /* 저장 실패는 무시 */ } };
  const slim = ({ id, twin, title, tags, deep, image }) => ({ id, twin, title, tags, deep, image });
  // 스팀판과 닌텐도판은 같은 게임으로 봅니다.
  const key = (g) => g.twin || g.id;
  // 폭력, 노출 같은 경고용 태그는 취향으로 보지 않습니다.
  const WARNINGS = new Set([4667, 12095, 6650, 4345, 5608, 9130]);
  const tagsOf = (g) => (g.deep?.length ? g.deep : g.tags ?? []).filter((t) => !WARNINGS.has(t)).slice(0, 14);
  const without = (list, id) => list.filter((g) => g.id !== id);

  // 흔한 태그(액션, 싱글 플레이 등)는 약하게, 드문 태그는 강하게 봅니다.
  function rarity(pool) {
    const count = new Map();
    for (const g of pool) for (const t of tagsOf(g)) count.set(t, (count.get(t) ?? 0) + 1);
    return (tag) => Math.log(1 + pool.length / (1 + (count.get(tag) ?? 0)));
  }
  function similarity(a, b, weight) {
    const [ta, tb] = [tagsOf(a), tagsOf(b)];
    const shared = ta.filter((t) => tb.includes(t)).sort((x, y) => weight(y) - weight(x));
    const sum = (tags) => tags.reduce((total, t) => total + weight(t), 0);
    return { shared, score: shared.length ? sum(shared) / Math.sqrt(sum(ta) * sum(tb)) : 0 };
  }

  // 좋아한 게임은 강하게, 눌러 보기만 한 게임은 약하게 봅니다.
  const sources = () => [...data.liked.map((game) => ({ game, power: 1 })),
    ...data.seen.filter((s) => !data.liked.some((l) => l.id === s.id)).map((game) => ({ game, power: 0.6 }))];

  function recommend(pool, limit, skip = new Set()) {
    const from = sources();
    if (!from.length) return [];
    const weight = rarity(pool);
    const known = new Set([...data.liked, ...data.hidden].map(key));
    const scored = pool.filter((g) => !known.has(key(g)) && !skip.has(key(g))).flatMap((game) => {
      const near = from.filter((s) => key(s.game) !== key(game)).map((s) => {
        const { shared, score } = similarity(game, s.game, weight);
        return { liked: s.game, shared, raw: score, score: score * s.power };
      }).sort((a, b) => b.score - a.score);
      if (!near.length) return [];
      const bad = Math.max(0, ...data.hidden.map((h) => similarity(game, h, weight).score));
      const fit = near[0].score + 0.25 * near.slice(1).reduce((total, n) => total + n.score, 0) - 0.5 * Math.max(0, bad - near[0].raw); // 싫어한 쪽에 더 가까울 때만 깎습니다.
      const quality = 0.4 + 0.6 * ((game.percent ?? 65) / 100);
      return [{ game, because: near[0].liked, shared: near[0].shared, score: fit * quality * (1 + game.discount / 500) }];
    }).filter((r) => r.shared.length >= 2 && r.score > 0.1);

    // 한 게임하고만 비슷한 추천이 몰리지 않게 번갈아 고릅니다.
    const used = new Map();
    const result = [];
    while (result.length < limit && scored.length) {
      const value = (r) => r.score * 0.85 ** (used.get(r.because.id) ?? 0);
      const best = scored.reduce((a, b) => (value(b) > value(a) ? b : a));
      scored.splice(scored.indexOf(best), 1);
      used.set(best.because.id, (used.get(best.because.id) ?? 0) + 1);
      result.push(best);
    }
    return result;
  }

  // 취향을 아직 모를 때: 많이 팔리고 평가가 좋은 할인 게임. 관심 없다고 한 게임과 비슷하면 뒤로 보냅니다.
  function wellRated(pool, limit, skip = new Set()) {
    const weight = rarity(pool);
    const known = new Set([...data.liked, ...data.hidden].map(key));
    return pool.map((game, rank) => ({ game, rank })).filter(({ game }) => game.percent >= 85 && !known.has(key(game)) && !skip.has(key(game)))
      .map(({ game, rank }) => {
        const bad = Math.max(0, ...data.hidden.map((h) => similarity(game, h, weight).score));
        return { game, score: (game.percent / 100) * (1 + game.discount / 200) * (1 - 0.7 * bad) / (1 + rank / 80) };
      }).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  // 후보를 더 가져올 때 쓸, 내 취향을 가장 잘 나타내는 태그
  function topTags(pool, limit) {
    const weight = rarity(pool);
    const score = new Map();
    for (const { game, power } of sources()) for (const t of tagsOf(game)) score.set(t, (score.get(t) ?? 0) + weight(t) * power);
    return [...score].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([tag]) => tag);
  }

  return {
    recommend, wellRated, topTags, key,
    get liked() { return data.liked; },
    get hidden() { return data.hidden; },
    get seen() { return data.seen; },
    see(game) { data.seen = [slim(game), ...without(data.seen, game.id)].slice(0, 30); save(); },
    refresh(details) {
      for (const list of [data.liked, data.hidden, data.seen]) for (const g of list) if (details.get(g.id)?.deep.length) g.deep = details.get(g.id).deep;
      save();
    },
    like(game) { data.liked = [...without(data.liked, game.id), slim(game)]; save(); },
    unlike(game) { data.liked = without(data.liked, game.id); data.seen = without(data.seen, game.id); save(); },
    hide(game) { data.hidden = [...without(data.hidden, game.id), slim(game)]; save(); },
    unhide(game) { data.hidden = without(data.hidden, game.id); save(); },
    clear() { data = { liked: [], hidden: [], seen: [] }; save(); },
  };
})();
