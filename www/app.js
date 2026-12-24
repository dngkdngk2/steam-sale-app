const topInset = Number(new URLSearchParams(location.search).get('top'));
if (topInset) document.documentElement.style.setProperty('--top', `${topInset}px`);

const $ = (id) => document.getElementById(id);
const num = (n) => Math.round(n).toLocaleString('ko-KR');
const won = (n) => (n === 0 ? '무료' : `${num(n)}원`);
const HOME_COUNT = 5; // 상점마다 추천하는 게임 수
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

// APK 1.2까지는 스팀 주소만 열 수 있어, 닌텐도 게임은 이름을 복사해 스토어에서 찾게 합니다.
const canOpenAnyStore = () => !window.Native || Boolean(window.Native.opensAnyStore);
function copyName(game) {
  const button = el('button', { className: 'go', textContent: '게임 이름 복사' });
  button.onclick = () => {
    const field = el('textarea', { value: game.title });
    button.after(field);
    field.select();
    button.textContent = document.execCommand('copy') ? '복사했습니다' : '복사하지 못했습니다';
    field.remove();
    Taste.like(game);
  };
  return [button, el('p', { className: 'note', textContent: '닌텐도 스토어를 바로 열려면 새 APK가 필요합니다.' })];
}

// 게임을 누르면 바로 상점으로 나가지 않고 아래에서 요약을 보여줍니다.
function opener(game, link, reason = '') {
  link.href = game.url;
  link.onclick = (e) => {
    e.preventDefault();
    Taste.see(game);
    const sum = el('p', { className: 'sum' }, el('b', { textContent: `-${game.discount}%` }), el('strong', { textContent: won(game.price) }));
    if (game.original) sum.append(el('s', { textContent: won(game.original) }));
    const art = el('div', {}, picture(game.cover, game.image));
    const about = el('p', { className: 'about', textContent: game.about ?? '' });
    const card = el('div', { className: 'card' }, art, el('h2', { textContent: game.title }));
    if (reason) card.append(el('span', { className: 'why', textContent: reason }));
    const nintendo = Nintendo.is(game);
    if (game.review) card.append(el('span', { className: 'rv', textContent: nintendo ? game.review : `유저 평가 ${game.review}${game.percent ? ` · ${game.percent}% 추천` : ''}` }));
    if (game.end) card.append(el('span', { className: 'rv', textContent: `${new Date(game.end).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' })}까지 할인` }));
    card.append(about, el('div', { className: 'kinds' }, el('span', { textContent: Genre.of(game).join(', ') || '장르 없음' }),
      el('button', { textContent: '장르 바꾸기', onclick: () => editGenres(game) })));
    card.append(sum, ...(nintendo && !canOpenAnyStore() ? copyName(game) : [el('a', { className: 'go', href: game.url, textContent: nintendo ? '닌텐도 스토어에서 보기' : '스팀에서 보기', onclick: () => Taste.like(game) })]), el('div', { className: 'taste' },
      el('button', { textContent: '비슷한 게임 더', onclick: () => { $('sheet').close(); like(game); } }),
      el('button', { textContent: '관심 없음', onclick: () => { $('sheet').close(); hide(game); } })));
    openSheet(game.title, card);
    if (nintendo) $('sheet').className = 'red';
    if (game.about === undefined) {
      Steam.items([Taste.key(game)]).then((found) => {
        const detail = pickDetail(found.get(Taste.key(game)));
        if (nintendo) delete detail.cover;
        Object.assign(game, nintendo ? { about: '' } : { cover: '', about: '' }, detail);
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
  if (Nintendo.is(game)) link.className = 'tall';
  return el('li', {}, link);
}

function fillSheet(label, ...content) {
  $('sheet').setAttribute('aria-label', label);
  $('sheet').replaceChildren(...content);
  $('sheet').scrollTop = 0;
}
function openSheet(label, ...content) {
  $('sheet').className = '';
  $('sheet').replaceChildren();
  $('sheet').showModal();
  fillSheet(label, ...content);
}
$('sheet').onclick = (e) => { if (e.target === $('sheet') && e.offsetY < 0) $('sheet').close(); };

// ---- 화면 이동 ----
let screen = 'home';
const scrolls = {};
function show(name) {
  clearTimeout(typing);
  if (name === screen) return;
  scrolls[screen] = scrollY;
  screen = name;
  for (const id of ['home', 'browse']) $(id).hidden = id !== name;
  for (const id of ['home', 'browse']) $(`tab-${id}`).setAttribute('aria-pressed', String(id === name));
  paint();
  scrollTo(0, scrolls[name] ?? 0);
  if (name === 'browse' && !feed) openFeed();
}
// 휴대폰의 뒤로 가기: 열린 창을 먼저 닫고, 다른 화면이면 추천으로 돌아가고, 추천 화면이면 앱을 닫습니다.
window.goBack = () => {
  if ($('sheet').open) $('sheet').close();
  else if (screen === 'home') return false;
  else show('home');
  return true;
};
let typing;
function onType(input, run) {
  input.oninput = () => { clearTimeout(typing); typing = setTimeout(run, 600); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { input.blur(); clearTimeout(typing); run(); } };
}
let toastTimer;
function toast(text, run, label = '되돌리기') {
  $('toast').firstElementChild.textContent = text;
  $('toast').lastElementChild.onclick = () => { $('toast').hidden = true; run(); };
  $('toast').lastElementChild.textContent = label;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

// 새 버전을 받으면 update.js 나 안드로이드 쪽이 부릅니다. 아직 아무것도 누르지 않았으면 false 를 돌려줘 바로 바꾸게 합니다.
let touched = false;
addEventListener('pointerdown', () => { touched = true; }, { once: true, capture: true });
window.offerUpdate = () => {
  if (touched) toast('새 버전이 있습니다', () => (window.applyFresh ?? (() => window.Native.applyUpdate()))(), '바꾸기');
  return touched;
};

// ---- 상점 ----
// 스팀과 닌텐도는 섞지 않습니다. 추천은 구역을 나눠 둘 다 보여주고, 둘러보기는 고른 상점만 보여줍니다.
const STORES = { steam: Steam, nintendo: Nintendo };
let store = 'steam';
try { if (localStorage.getItem('store') === 'nintendo') store = 'nintendo'; } catch { /* 저장된 상점 없음 */ }
function drawStores() {
  for (const name of Object.keys(STORES)) $(`store-${name}`).setAttribute('aria-pressed', String(name === store));
}
// 닌텐도를 둘러볼 때는 화면 전체를 닌텐도 색으로 바꿉니다.
const paint = () => document.body.classList.toggle('red', screen === 'browse' && store === 'nintendo');
function chooseStore(name) {
  if (name === store) return;
  store = name;
  try { localStorage.setItem('store', name); } catch { /* 저장 실패는 무시 */ }
  clearTimeout(typing);
  drawStores();
  paint();
  scrolls.browse = 0;
  feed = null;
  if (screen === 'browse') { scrollTo(0, 0); openFeed(); }
}
for (const name of Object.keys(STORES)) $(`store-${name}`).onclick = () => chooseStore(name);

// ---- 추천 ----
const home = { pool: [], at: 0 };
const state = { steam: { shown: [], ready: false, error: '' }, nintendo: { shown: [], ready: false, error: '' } };
let homeRequest = 0;
try {
  const saved = JSON.parse(localStorage.getItem('pool'));
  if (Array.isArray(saved?.pool)) { Object.assign(home, saved); state.steam.ready = true; }
} catch { /* 저장된 후보 없음 */ }

function reason({ because, shared }) {
  if (!because) return '평가 좋은 인기 할인';
  const names = shared.map((t) => TAG_NAMES[t]).filter(Boolean).slice(0, 2);
  return names.length ? `${because.title}처럼 ${names.join(', ')}` : `${because.title} 취향`;
}
const skipped = new Set(); // "다른 추천"으로 넘긴 게임
// 비슷한 게임을 먼저 고르고, 한 자리는 새로운 게임을 위해 남겨 둡니다.
function choose5(name) {
  const pool = name === 'nintendo' ? Nintendo.known() : home.pool;
  const similar = Taste.recommend(pool, HOME_COUNT - 1, skipped);
  const taken = new Set([...skipped, ...similar.map((r) => Taste.key(r.game))]);
  return [...similar, ...Taste.wellRated(pool, HOME_COUNT - similar.length, taken)];
}
function drawHome() {
  for (const name of Object.keys(STORES)) drawSection(name);
}
function drawSection(name) {
  const part = (selector) => $(name).querySelector(selector);
  const { ready, error } = state[name];
  let results = choose5(name);
  if (!results.length && skipped.size) { skipped.clear(); results = choose5(name); }
  state[name].shown = results;
  part('.next').hidden = !results.length;
  const [first, ...rest] = results;
  part('.hero').hidden = !first;
  if (first) {
    const why = reason(first);
    opener(first.game, part('.hero'), why).replaceChildren(picture(first.game.cover, first.game.image),
      el('div', {}, el('span', {}, el('small', { textContent: why }), el('span', { className: 'nm', textContent: first.game.title })), price(first.game)));
  }
  part('.picks').replaceChildren(...rest.map((r) => {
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
  part('.status').textContent = error || (results.length ? '' : ready ? '지금은 추천할 할인 게임이 없습니다.' : '할인 게임을 찾는 중입니다.');
  part('.retry').hidden = !error;
  part('.more').hidden = !results.length;
  if (name === 'steam') fillCovers();
}
// 큰 그림이 없는 스팀 추천 게임은 그림을 받아 다시 그립니다.
async function fillCovers() {
  const thin = state.steam.shown.map((r) => r.game).filter((g) => g.about === undefined);
  if (!thin.length) return;
  for (const g of thin) g.about = ''; // 같은 게임을 거듭 묻지 않습니다.
  const details = await Steam.items(thin.map((g) => g.id)).catch(() => null);
  if (!details) { for (const g of thin) delete g.about; return; }
  for (const g of thin) Object.assign(g, pickDetail(details.get(g.id)));
  if (state.steam.shown.some((r) => thin.includes(r.game))) drawSection('steam');
}
async function loadNintendo() {
  state.nintendo.error = '';
  drawSection('nintendo');
  try {
    await Nintendo.load();
    state.nintendo.ready = true;
  } catch (err) {
    state.nintendo.error = err.message;
  }
  drawSection('nintendo');
}
async function loadSteam() {
  const id = ++homeRequest;
  state.steam.error = '';
  drawSection('steam');
  try {
    const popular = await Steam.page({ sort: 'popular' });
    // 취향에 넣은 게임의 자세한 태그가 없으면 먼저 채웁니다.
    const thin = [...Taste.liked, ...Taste.hidden, ...Taste.seen].filter((g) => !g.deep?.length && !Nintendo.is(g)).map((g) => g.id);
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
    const best = [...Taste.recommend(pool, 24), ...Taste.wellRated(pool, 24)].map((r) => r.game);
    const details = await Steam.items(best.map((g) => g.id)).catch(() => new Map());
    for (const g of best) Object.assign(g, pickDetail(details.get(g.id)));
    if (id !== homeRequest) return;
    Object.assign(home, { pool, at: Date.now() });
    state.steam.ready = true;
    try { localStorage.setItem('pool', JSON.stringify({ pool: home.pool, at: home.at })); } catch { /* 저장 실패는 무시 */ }
  } catch (err) {
    if (id !== homeRequest) return;
    state.steam.error = err.message;
  }
  drawSection('steam');
}
function loadHome() {
  loadSteam();
  loadNintendo();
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
  drawHome();
  loadSteam();
  toast('취향에 넣었습니다', () => { Taste.unlike(game); drawHome(); });
}
const LOADERS = { steam: loadSteam, nintendo: loadNintendo };
for (const name of Object.keys(STORES)) {
  const part = (selector) => $(name).querySelector(selector);
  part('.retry').onclick = LOADERS[name];
  part('.next').onclick = () => {
    for (const r of state[name].shown) skipped.add(Taste.key(r.game));
    drawSection(name);
    $(name).scrollIntoView();
  };
  part('.more').onclick = () => { chooseStore(name); show('browse'); };
}

// 앱이 익힌 취향을 보여주고, 하나씩 또는 전부 지울 수 있게 합니다.
$('my-taste').onclick = () => {
  const line = (game, remove) => {
    const button = el('button', { textContent: '지우기' });
    const li = el('li', {}, el('span', { textContent: game.title }), button);
    button.setAttribute('aria-label', `${game.title} 지우기`);
    button.onclick = () => { remove(game); li.remove(); drawHome(); };
    return li;
  };
  const group = (title, games, remove) => (games.length ? [el('h3', { textContent: title }), el('ul', { className: 'mine' }, ...games.map((g) => line(g, remove)))] : []);
  const seen = Taste.seen.filter((s) => !Taste.liked.some((l) => l.id === s.id) && !Taste.hidden.some((h) => h.id === s.id));
  const body = [...group('좋아한 게임', Taste.liked, Taste.unlike), ...group('눌러 본 게임', seen, Taste.unlike), ...group('관심 없는 게임', Taste.hidden, Taste.unhide)];
  openSheet('내 취향', el('h2', { textContent: '내 취향' }),
    el('p', { className: 'about', textContent: body.length ? '이 폰에만 저장됩니다.' : '게임을 눌러 보면 취향을 익혀 비슷한 할인을 보여줍니다. 이 폰에만 저장됩니다.' }), ...body,
    ...(body.length ? [el('button', { className: 'plain', textContent: '모두 지우기', onclick: () => { Taste.clear(); $('sheet').close(); drawHome(); } })] : []));
};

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
  else if (feed.sortHere) text = `인기 할인 ${num(feed.games.length)}개 안에서 정렬${filtered() ? ` · ${num(shown)}개` : ''}`;
  else if (filtered()) text = `조건에 맞는 게임 ${num(shown)}개${done ? '' : ' 이상'}`;
  else text = `할인 중인 ${feed.genre ? `${feed.genre.name} ` : ''}게임 ${num(done ? shown : feed.total)}개`;
  $('browse-status').textContent = text;
  $('browse-retry').hidden = !feed.error;
  $('more').hidden = !feed.paused || feed.busy || Boolean(feed.error);
}
function drawList() {
  let games = feed.games.filter(matches);
  if (feed.sortHere) games = games.sort((a, b) => b.discount - a.discount);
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
      const result = await STORES[f.store].page({ sort: f.sort, term: f.term, tag: f.genre?.tag, start: f.next });
      if (f !== feed) return;
      const found = f.genre ? [...(f.next === 0 ? Genre.added(f.genre.name, (g) => Nintendo.is(g) === (f.store === 'nintendo')) : []), ...result.games.filter((g) => Genre.keeps(g, f.genre.name))] : result.games;
      const fresh = found.filter((g) => !f.seen.has(g.id) && f.seen.add(g.id));
      f.games.push(...fresh);
      f.next = result.next;
      f.total = result.total;
      if (f.sortHere) drawList();
      else $('list').append(...fresh.filter(matches).map((g) => row(g, f.sort === 'newest')));
      browseStatus();
      if (!f.sortHere && !nearEnd()) break;
    }
    if (f.sortHere) f.next = null;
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
    store, sort: pick.sort, sortHere: store === 'steam' && pick.sort === 'discount', // 스팀에는 할인율 정렬이 없어 받은 것 안에서 정렬합니다.
    term: $('q').value.trim(), genre: GENRES.find((g) => g.name === pick.genre) ?? null };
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
    content.push(el('button', { className: 'plain', textContent: '원래 장르로 되돌리기', onclick: () => { Genre.reset(game); finish(); } }));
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
  if (!document.hidden && Date.now() - home.at > FRESH_MS) loadHome();
});
drawChips();
drawStores();
$('tab-home').setAttribute('aria-pressed', 'true');
if (home.pool.length && Date.now() - home.at < FRESH_MS) { drawHome(); loadNintendo(); }
else loadHome();
window.Native?.ready?.(); // 화면이 정상으로 떴다고 앱에 알립니다. 이 신호가 없으면 다음에 이전 버전으로 엽니다.
