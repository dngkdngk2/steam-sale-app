const topInset = Number(new URLSearchParams(location.search).get('top'));
if (topInset) document.documentElement.style.setProperty('--top', `${topInset}px`);

const $ = (id) => document.getElementById(id);
const num = (n) => Math.round(n).toLocaleString('ko-KR');
const won = (n) => (n === 0 ? '무료' : `${num(n)}원`);
const HOME_COUNT = 8;
const FRESH_MS = 30 * 60 * 1000;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function picture(...sources) {
  const list = sources.filter(Boolean);
  const img = el('img', { alt: '', loading: 'lazy' });
  img.onerror = () => { if (list.length) img.src = list.shift(); else img.removeAttribute('src'); };
  if (list.length) img.src = list.shift();
  return img;
}

function price(game) {
  const sub = el('span', { className: 'sub' }, el('b', { textContent: `-${game.discount}%` }));
  if (game.original) sub.append(el('s', { textContent: num(game.original) }));
  return el('span', { className: 'pr' }, el('strong', { textContent: won(game.price) }), sub);
}

const pickDetail = (d) => (d ? { cover: d.cover, about: d.about } : {});

// 게임을 누르면 바로 상점으로 나가지 않고 아래에서 요약을 보여줍니다.
function opener(game, link, reason = '') {
  link.href = game.url;
  link.onclick = (e) => {
    e.preventDefault();
    const sum = el('p', { className: 'sum' }, el('b', { textContent: `-${game.discount}%` }), el('strong', { textContent: won(game.price) }));
    if (game.original) sum.append(el('s', { textContent: won(game.original) }));
    const art = el('div', {}, picture(game.cover, game.image));
    const about = el('p', { className: 'about', textContent: game.about ?? '' });
    const card = el('div', { className: 'card' }, art, el('h2', { textContent: game.title }));
    if (reason) card.append(el('span', { className: 'why', textContent: reason }));
    if (game.review) card.append(el('span', { className: 'rv', textContent: `유저 평가 ${game.review}${game.percent ? ` · ${game.percent}% 추천` : ''}` }));
    card.append(about, el('div', { className: 'kinds' }, el('span', { textContent: Genre.of(game).join(', ') || '장르 없음' }),
      el('button', { textContent: '장르 바꾸기', onclick: () => editGenres(game) })));
    card.append(sum, el('a', { className: 'go', href: game.url, textContent: '스팀에서 보기' }), el('div', { className: 'taste' },
      el('button', { textContent: '비슷한 게임 더', onclick: () => { $('sheet').close(); like(game); } }),
      el('button', { textContent: '관심 없음', onclick: () => { $('sheet').close(); hide(game); } })));
    openSheet(game.title, card);
    if (game.about === undefined) {
      Steam.items([game.id]).then((found) => {
        Object.assign(game, { cover: '', about: '' }, pickDetail(found.get(game.id)));
        about.textContent = game.about;
        if (game.cover) art.replaceChildren(picture(game.cover, game.image));
      }).catch(() => { /* 소개를 못 받아도 나머지는 볼 수 있습니다 */ });
    }
  };
  return link;
}

// 줄이 길어지지 않게 두 개까지만 보여줍니다.
const shortGenres = (game) => Genre.of(game).slice(0, 2).join(', ');

function row(game, showDate) {
  const info = el('span', {}, el('span', { className: 'nm', textContent: game.title }));
  const note = showDate && game.released ? `${game.released} 출시` : game.review; // 신작순에서는 평가 대신 출시일
  if (note) info.append(el('span', { className: 'rv', textContent: note }));
  const kinds = shortGenres(game);
  if (kinds) info.append(el('span', { className: 'gn', textContent: kinds }));
  const link = opener(game, el('a', {}, picture(game.image), info, price(game)));
  return el('li', {}, link);
}

function fillSheet(label, ...content) {
  $('sheet').setAttribute('aria-label', label);
  $('sheet').replaceChildren(...content);
  $('sheet').scrollTop = 0;
}
function openSheet(label, ...content) {
  $('sheet').replaceChildren();
  $('sheet').showModal();
  fillSheet(label, ...content);
}
$('sheet').onclick = (e) => { if (e.target === $('sheet') && e.offsetY < 0) $('sheet').close(); };

// ---- 화면 이동 ----
let screen = '';
const scrolls = {};
function show(name) {
  clearTimeout(typing);
  if (name === screen) return;
  scrolls[screen] = scrollY;
  screen = name;
  for (const id of ['pick', 'home', 'browse']) $(id).hidden = id !== name;
  document.querySelector('nav').hidden = name === 'pick';
  for (const id of ['home', 'browse']) $(`tab-${id}`).setAttribute('aria-pressed', String(id === name));
  scrollTo(0, name === 'pick' ? 0 : scrolls[name] ?? 0);
  if (name === 'browse' && !feed) openFeed();
}
// 휴대폰의 뒤로 가기: 열린 창을 먼저 닫고, 다른 화면이면 추천으로 돌아가고, 추천 화면이면 앱을 닫습니다.
window.goBack = () => {
  if ($('sheet').open) $('sheet').close();
  else if (screen === 'home' || !Taste.liked.length) return false;
  else show('home');
  return true;
};
let typing;
function onType(input, run) {
  input.oninput = () => { clearTimeout(typing); typing = setTimeout(run, 600); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { input.blur(); clearTimeout(typing); run(); } };
}
let toastTimer;
function toast(text, undo) {
  $('toast').firstElementChild.textContent = text;
  $('toast').lastElementChild.onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

// ---- 취향 고르기 ----
let chosen = new Map();
let pickRequest = 0;
async function loadPick() {
  const id = ++pickRequest;
  const term = $('pick-q').value.trim();
  $('pick-status').textContent = '불러오는 중입니다.';
  try {
    const games = term ? (await Steam.page({ sale: false, term })).games
      : [...(await Steam.items(Taste.STARTERS)).values()].map((g) => ({ ...g, tags: g.deep.slice(0, 7) }));
    if (id !== pickRequest) return;
    const picked = term ? [] : [...chosen.values()];
    const list = [...picked, ...games.filter((g) => (g.tags.length || g.deep) && !picked.some((p) => p.id === g.id))].slice(0, 40);
    $('pick-list').replaceChildren(...list.map(pickTile));
    $('pick-status').textContent = list.length ? '' : '찾는 게임이 없습니다. 다른 이름으로 찾아 보세요.';
  } catch (err) {
    if (id === pickRequest) $('pick-status').textContent = err.message;
  }
}
function pickTile(game) {
  const tile = el('button', {}, el('span', { className: 'nm', textContent: game.title }), el('span', { className: 'gn', textContent: shortGenres(game) }));
  if (game.image) tile.prepend(picture(game.image));
  tile.setAttribute('aria-pressed', String(chosen.has(game.id)));
  tile.onclick = () => {
    if (!chosen.delete(game.id)) chosen.set(game.id, game);
    tile.setAttribute('aria-pressed', String(chosen.has(game.id)));
    drawPickButton();
  };
  return tile;
}
function drawPickButton() {
  $('pick-done').disabled = !chosen.size;
  $('pick-done').textContent = chosen.size ? `${chosen.size}개로 추천 받기` : '추천 받기';
  $('forget').hidden = !Taste.hidden.length;
  $('forget').textContent = `관심 없음으로 숨긴 게임 ${Taste.hidden.length}개 다시 보기`;
}
function openPick() {
  chosen = new Map(Taste.liked.map((g) => [g.id, g]));
  $('pick-q').value = '';
  drawPickButton();
  show('pick');
  loadPick();
}
$('pick-done').onclick = () => { Taste.setLiked([...chosen.values()]); scrolls.home = 0; show('home'); loadHome(); };
$('forget').onclick = () => { Taste.forgetHidden(); drawPickButton(); };
$('edit-taste').onclick = openPick;
onType($('pick-q'), loadPick);

// ---- 추천 ----
const home = { pool: [], at: 0, error: '' };
let homeRequest = 0;
try {
  const saved = JSON.parse(localStorage.getItem('pool'));
  if (Array.isArray(saved?.pool)) Object.assign(home, saved);
} catch { /* 저장된 후보 없음 */ }

function reason({ because, shared }) {
  const names = shared.map((t) => TAG_NAMES[t]).filter(Boolean).slice(0, 2);
  return names.length ? `${because.title}처럼 ${names.join(', ')}` : `${because.title} 취향`;
}
function drawHome() {
  const results = home.pool.length && Taste.liked.length ? Taste.recommend(home.pool, HOME_COUNT) : [];
  const [first, ...rest] = results;
  $('hero').hidden = !first;
  if (first) {
    const why = reason(first);
    opener(first.game, $('hero'), why).replaceChildren(picture(first.game.cover, first.game.image),
      el('div', {}, el('span', {}, el('small', { textContent: why }), el('span', { className: 'nm', textContent: first.game.title })), price(first.game)));
  }
  $('picks').replaceChildren(...rest.map((r) => {
    const { game } = r;
    const why = reason(r);
    const cost = el('span', { className: 'cost' }, el('b', { textContent: `-${game.discount}%` }), el('strong', { textContent: won(game.price) }));
    if (game.percent) cost.append(el('span', { className: 'rv', textContent: `평가 ${game.percent}%` }));
    const no = el('button', { onclick: () => hide(game) });
    no.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg>';
    no.setAttribute('aria-label', `${game.title} 관심 없음`);
    return el('li', {}, opener(game, el('a', {}, picture(game.cover, game.image),
      el('span', {}, el('span', { className: 'nm', textContent: game.title }), el('span', { className: 'why', textContent: why }), cost)), why), no);
  }));
  $('home-status').textContent = home.error || (!home.pool.length ? '취향에 맞는 할인 게임을 찾는 중입니다.'
    : results.length ? '' : '지금은 취향에 맞는 할인 게임이 없습니다. 좋아하는 게임을 더 골라 보세요.');
  $('home-status').hidden = !$('home-status').textContent;
  $('home-retry').hidden = !home.error;
  $('home-more').hidden = !home.pool.length;
}
async function loadHome() {
  const id = ++homeRequest;
  home.error = '';
  drawHome();
  try {
    const popular = await Steam.page({ sort: 'popular' });
    // 고른 게임의 자세한 태그가 없으면 먼저 채웁니다.
    const thin = [...Taste.liked, ...Taste.hidden].filter((g) => !g.deep?.length).map((g) => g.id);
    if (thin.length) Taste.refresh(await Steam.items(thin, { full: false }).catch(() => new Map()));
    // 스팀이 막지 않도록 하나씩 차례로 받습니다. 중간에 막히면 받은 것까지만 씁니다.
    const all = [...popular.games];
    for (const tag of Taste.topTags(popular.games, 4)) {
      try { all.push(...(await Steam.page({ sort: 'popular', tag })).games); } catch { break; }
      if (id !== homeRequest) return;
    }
    const pool = [...new Map(all.map((g) => [g.id, g])).values()];
    const deep = await Steam.items(pool.map((g) => g.id), { full: false }).catch(() => new Map());
    for (const g of pool) g.deep = deep.get(g.id)?.deep;
    const best = Taste.recommend(pool, HOME_COUNT + 4).map((r) => r.game);
    const details = await Steam.items(best.map((g) => g.id)).catch(() => new Map());
    for (const g of best) Object.assign(g, pickDetail(details.get(g.id)));
    if (id !== homeRequest) return;
    Object.assign(home, { pool, at: Date.now() });
    try { localStorage.setItem('pool', JSON.stringify({ pool: home.pool, at: home.at })); } catch { /* 저장 실패는 무시 */ }
  } catch (err) {
    if (id !== homeRequest) return;
    home.error = err.message;
  }
  drawHome();
}
function hide(game) {
  const liked = Taste.liked.some((g) => g.id === game.id);
  Taste.unlike(game);
  Taste.hide(game);
  drawHome();
  if (feed) drawList();
  toast('이제 추천하지 않습니다', () => { Taste.unhide(game); if (liked) Taste.like(game); drawHome(); if (feed) drawList(); });
}
function like(game) {
  Taste.like(game);
  loadHome();
  toast('취향에 넣었습니다', () => { Taste.unlike(game); drawHome(); });
}
$('home-retry').onclick = loadHome;
$('home-more').onclick = () => show('browse');

// ---- 둘러보기 ----
const CHOICES = {
  sort: { title: '정렬', options: [['popular', '인기순'], ['newest', '신작순'], ['discount', '할인율 높은 순'], ['price', '가격 낮은 순'], ['review', '평가 좋은 순']] },
  genre: { title: '장르', options: [['', '전체'], ...GENRES.map((g) => [g.name, g.name])] },
  off: { title: '할인율', options: [[0, '전체'], [30, '30% 이상'], [50, '50% 이상'], [75, '75% 이상'], [90, '90% 이상']] },
  max: { title: '가격', options: [[0, '전체'], [5000, '5천원 이하'], [10000, '1만원 이하'], [20000, '2만원 이하'], [30000, '3만원 이하']] },
};
const pick = { sort: 'popular', genre: '', off: 0, max: 0 };
const AUTO_PAGES = 5; // 필터에 맞는 게임이 적을 때 한 번에 이어서 살펴볼 최대 페이지 수
let feed = null;
const matches = (g) => !Taste.hidden.some((h) => h.id === g.id) && g.discount >= pick.off && (!pick.max || g.price <= pick.max);
const filtered = () => pick.off > 0 || pick.max > 0;

function browseStatus() {
  const shown = $('list').childElementCount;
  const done = feed.next === null;
  let text;
  if (feed.error) text = feed.error;
  else if (!feed.games.length && !done) text = '불러오는 중입니다.';
  else if (done && !shown) text = feed.term && !filtered() ? '할인 중인 게임을 찾지 못했습니다.' : '조건에 맞는 할인 게임이 없습니다.';
  else if (feed.sort === 'discount') text = `인기 할인 ${num(feed.games.length)}개 안에서 정렬${filtered() ? ` · ${num(shown)}개` : ''}`;
  else if (filtered()) text = `조건에 맞는 게임 ${num(shown)}개${done ? '' : ' 이상'}`;
  else text = `할인 중인 ${feed.genre ? `${feed.genre.name} ` : ''}게임 ${num(done ? shown : feed.total)}개`;
  $('browse-status').textContent = text;
  $('browse-retry').hidden = !feed.error;
  $('more').hidden = !feed.paused || feed.busy || Boolean(feed.error);
}
function drawList() {
  let games = feed.games.filter(matches);
  if (feed.sort === 'discount') games = games.sort((a, b) => b.discount - a.discount);
  $('list').replaceChildren(...games.map((g) => row(g, feed.sort === 'newest')));
}
const nearEnd = () => !$('browse').hidden && $('end').getBoundingClientRect().top < innerHeight + 600;

async function loadMore() {
  const f = feed;
  if (f.busy || f.next === null) return;
  Object.assign(f, { busy: true, error: '', paused: false });
  browseStatus();
  try {
    for (let i = 0; i < AUTO_PAGES && f.next !== null; i++) {
      const result = await Steam.page({ sort: f.sort, term: f.term, tag: f.genre?.tag, start: f.next });
      if (f !== feed) return;
      const found = f.genre ? [...(f.next === 0 ? Genre.added(f.genre.name) : []), ...result.games.filter((g) => Genre.keeps(g, f.genre.name))] : result.games;
      const fresh = found.filter((g) => !f.seen.has(g.id) && f.seen.add(g.id));
      f.games.push(...fresh);
      f.next = result.next;
      f.total = result.total;
      if (f.sort === 'discount') drawList();
      else $('list').append(...fresh.filter(matches).map((g) => row(g, f.sort === 'newest')));
      browseStatus();
      if (f.sort !== 'discount' && !nearEnd()) break;
    }
    if (f.sort === 'discount') f.next = null;
    f.paused = f.next !== null && nearEnd();
  } catch (err) {
    if (f !== feed) return;
    f.error = err.message;
  }
  f.busy = false;
  browseStatus();
}
function openFeed() {
  feed = { games: [], seen: new Set(), next: 0, total: 0, busy: false, error: '', paused: false,
    sort: pick.sort, term: $('q').value.trim(), genre: GENRES.find((g) => g.name === pick.genre) ?? null };
  $('list').replaceChildren();
  loadMore();
}
new IntersectionObserver(([entry]) => {
  if (entry.isIntersecting && feed && !feed.paused && !feed.error) loadMore();
}, { rootMargin: '600px' }).observe($('end'));

function genreGrid(isOn, onPick) {
  return el('div', { className: 'grid' }, ...GENRES.map(({ name }) => {
    const button = el('button', { textContent: name });
    button.setAttribute('aria-pressed', String(isOn(name)));
    button.onclick = () => { onPick(name); button.setAttribute('aria-pressed', String(isOn(name))); };
    return button;
  }));
}
// 게임의 장르를 내 기준으로 바꿉니다.
function editGenres(game) {
  const names = new Set(Genre.of(game));
  const finish = () => { $('sheet').close(); if (feed?.genre) openFeed(); else if (feed) drawList(); };
  const save = el('button', { className: 'go', textContent: '저장', onclick: () => { Genre.set(game, [...names]); finish(); } });
  const content = [el('h2', { textContent: `${game.title} 장르` }),
    genreGrid((name) => names.has(name), (name) => { if (!names.delete(name)) names.add(name); }), save];
  if (Genre.isChanged(game)) {
    content.push(el('button', { className: 'plain', textContent: '스팀 장르로 되돌리기', onclick: () => { Genre.reset(game); finish(); } }));
  }
  fillSheet(`${game.title} 장르 바꾸기`, ...content);
}

onType($('q'), () => { if ($('q').value.trim() !== feed.term) { scrollTo(0, 0); openFeed(); } });
$('tab-home').onclick = () => show('home');
$('tab-browse').onclick = () => show('browse');

function drawChips() {
  for (const [id, { title, options }] of Object.entries(CHOICES)) {
    const chosen = pick[id] !== options[0][0];
    $(id).textContent = chosen || id === 'sort' ? options.find(([value]) => value === pick[id])[1] : title;
    $(id).classList.toggle('on', chosen);
  }
}
function choose(id, value) {
  $('sheet').close();
  if (pick[id] === value) return;
  pick[id] = value;
  drawChips();
  scrollTo(0, 0);
  if (id === 'sort' || id === 'genre') { openFeed(); return; }
  drawList();
  feed.paused = false;
  browseStatus();
  if (nearEnd()) loadMore();
}
for (const [id, { title, options }] of Object.entries(CHOICES)) {
  $(id).onclick = () => {
    if (id === 'genre') {
      const all = el('button', { className: 'plain', textContent: '모든 장르 보기', onclick: () => choose('genre', '') });
      openSheet(title, el('h2', { textContent: title }), genreGrid((name) => name === pick.genre, (name) => choose('genre', name)), all);
      return;
    }
    const list = el('div', {}, ...options.map(([value, text]) => {
      const button = el('button', { className: 'opt', textContent: text, onclick: () => choose(id, value) });
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(pick[id] === value));
      return button;
    }));
    list.setAttribute('role', 'radiogroup');
    openSheet(title, el('h2', { textContent: title }), list);
  };
}
$('more').onclick = $('browse-retry').onclick = loadMore;

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Taste.liked.length && Date.now() - home.at > FRESH_MS) loadHome();
});
drawChips();
if (Taste.liked.length) {
  show('home');
  if (home.pool.length && Date.now() - home.at < FRESH_MS) drawHome();
  else loadHome();
} else openPick();
window.Native?.ready?.(); // 화면이 정상으로 떴다고 앱에 알립니다. 이 신호가 없으면 다음에 이전 버전으로 엽니다.
