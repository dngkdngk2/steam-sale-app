// 장르는 스팀 태그 번호로 찾습니다. 게임별로 바꾼 장르는 이 폰에만 저장합니다.
const GENRES = [
  ['액션', 19], ['RPG', 122], ['어드벤처', 21], ['전략', 9], ['시뮬레이션', 599], ['캐주얼', 597], ['공포', 1667],
  ['퍼즐', 1664], ['슈팅', 1774], ['생존', 1662], ['레이싱', 699], ['스포츠', 701],
].map(([name, tag]) => ({ name, tag }));

const Genre = (() => {
  let changed = {};
  try { changed = JSON.parse(localStorage.getItem('genres')) ?? {}; } catch { /* 바꾼 장르 없음 */ }
  const save = () => { try { localStorage.setItem('genres', JSON.stringify(changed)); } catch { /* 저장 실패는 무시 */ } };
  return {
    of: (game) => changed[game.id]?.names ?? GENRES.filter((g) => (game.tags ?? []).includes(g.tag)).map((g) => g.name),
    isChanged: (game) => Boolean(changed[game.id]),
    set(game, names) { changed[game.id] = { names, game }; save(); },
    reset(game) { delete changed[game.id]; save(); },
    // 내가 이 장르로 옮긴 게임은 넣고, 다른 장르로 옮긴 게임은 뺍니다.
    added: (name, belongs) => Object.values(changed).filter((c) => c.names.includes(name) && belongs(c.game)).map((c) => c.game),
    keeps: (game, name) => !changed[game.id] || changed[game.id].names.includes(name),
  };
})();
