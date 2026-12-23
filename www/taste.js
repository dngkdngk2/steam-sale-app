// 취향 추천: 재밌게 한 게임과 스팀 태그가 많이 겹치는 할인 게임을 고릅니다.
const Taste = (() => {
  let data = { liked: [], hidden: [] };
  try {
    const saved = JSON.parse(localStorage.getItem('taste'));
    if (Array.isArray(saved?.liked) && Array.isArray(saved?.hidden)) data = saved;
  } catch { /* 저장된 취향 없음 */ }
  const save = () => { try { localStorage.setItem('taste', JSON.stringify(data)); } catch { /* 저장 실패는 무시 */ } };
  const slim = ({ id, title, tags, deep, image }) => ({ id, title, tags, deep, image });
  const tagsOf = (g) => (g.deep?.length ? g.deep : g.tags ?? []).slice(0, 14);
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

  function recommend(pool, limit) {
    const weight = rarity(pool);
    const known = new Set([...data.liked, ...data.hidden].map((g) => g.id));
    const scored = pool.filter((g) => !known.has(g.id)).map((game) => {
      const near = data.liked.map((liked) => ({ liked, ...similarity(game, liked, weight) })).sort((a, b) => b.score - a.score);
      const bad = Math.max(0, ...data.hidden.map((h) => similarity(game, h, weight).score));
      const fit = near[0].score + 0.25 * near.slice(1).reduce((total, n) => total + n.score, 0) - 0.5 * bad;
      const quality = 0.4 + 0.6 * ((game.percent ?? 65) / 100);
      return { game, because: near[0].liked, shared: near[0].shared, score: fit * quality * (1 + game.discount / 500) };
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

  // 후보를 더 가져올 때 쓸, 내 취향을 가장 잘 나타내는 태그
  function topTags(pool, limit) {
    const weight = rarity(pool);
    const score = new Map();
    for (const g of data.liked) for (const t of tagsOf(g)) score.set(t, (score.get(t) ?? 0) + weight(t));
    return [...score].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([tag]) => tag);
  }

  // 처음 고르기 화면에 보여줄, 종류가 다양한 유명 게임
  const STARTERS = [413150, 892970, 3527290, 1245620, 1868140, 1086940, 1145360, 289070, 1426210, 1091500, 2050650, 1551360, 578080, 1623730, 255710, 367520, 427520,
    264710, 620, 646570, 105600, 582010, 1599340, 1049590, 381210, 271590, 730, 294100, 550, 1794680, 1966720, 1172470].map((id) => `app/${id}`);

  return {
    recommend, topTags, STARTERS,
    get liked() { return data.liked; },
    get hidden() { return data.hidden; },
    setLiked(games) { data.liked = games.map(slim); save(); },
    refresh(details) {
      for (const list of [data.liked, data.hidden]) for (const g of list) if (details.get(g.id)?.deep.length) g.deep = details.get(g.id).deep;
      save();
    },
    like(game) { data.liked = [...without(data.liked, game.id), slim(game)]; save(); },
    unlike(game) { data.liked = without(data.liked, game.id); save(); },
    hide(game) { data.hidden = [...without(data.hidden, game.id), slim(game)]; save(); },
    unhide(game) { data.hidden = without(data.hidden, game.id); save(); },
    forgetHidden() { data.hidden = []; save(); },
  };
})();
