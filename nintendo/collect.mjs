// 한국 닌텐도 할인 목록을 모아 sale.json 을 만듭니다. GitHub Actions 가 하루 몇 번 실행합니다.
// 사용법: node collect.mjs 폴더   (지난번에 만든 catalog.json, steam.json 이 폴더에 있으면 이어서 씁니다)
//  - 게임 목록: 닌텐도 한국 홈페이지의 소프트웨어 목록
//  - 가격: 닌텐도 가격 조회 (한국)
//  - 장르 태그와 평가: 이름이 똑같은 스팀 게임에서 가져옵니다. 못 찾은 게임은 비워 둡니다.
import fs from 'node:fs';
import path from 'node:path';

const folder = process.argv[2] ?? '.';
const STEAM_LIMIT = Number(process.env.STEAM_LIMIT ?? 400); // 한 번에 스팀에서 새로 찾아볼 게임 수
const RETRY_DAYS = 30; // 스팀에서 못 찾은 게임을 다시 찾아볼 간격
fs.mkdirSync(folder, { recursive: true });
const file = (name) => path.join(folder, name);
const load = (name) => (fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : {});
const save = (name, data) => fs.writeFileSync(file(name), JSON.stringify(data));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const response = await fetch(url, { headers: { 'Accept-Language': 'ko-KR,ko;q=0.9' }, signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`${response.status}`);
      return await response.json();
    } catch (err) {
      if (i === tries) throw new Error(`${url.slice(0, 90)}: ${err.message}`);
      await wait(3000 * i);
    }
  }
}
async function each(list, workers, run) {
  const queue = [...list.entries()];
  await Promise.all(Array.from({ length: workers }, async () => {
    for (let next; (next = queue.shift());) await run(next[1], next[0]);
  }));
}

// 1. 게임 목록. 쪽 사이에서 순서가 흔들려 빠지는 게임이 있어, 전에 본 게임도 계속 기억합니다.
const catalog = load('catalog.json');
// 홈페이지 목록에 없는 게임은 known.json(번호와 이름)으로 채웁니다.
const known = JSON.parse(fs.readFileSync(new URL('known.json', import.meta.url), 'utf8'));
for (const [id, title] of Object.entries(known)) catalog[id] ??= { title, image: '', released: '', hardware: title };
const listPage = (tab, n) => get(`https://www.nintendo.com/kr/api/software?sftab=${tab}&spage=${n}`);
const remember = ({ items }) => {
  for (const item of items) {
    if (!/^70[01]\d{11}$/.test(item.nsuid ?? '')) continue;
    catalog[item.nsuid] = {
      title: item.title.trim(),
      image: item.imageHero?.url?.split('?')[0] ?? '',
      released: (item.releaseDateDownload ?? item.releaseDate ?? '').slice(0, 10),
      hardware: item.hardwareCategory ?? '',
    };
  }
};
for (const tab of ['all', 'download']) { // 두 목록의 순서가 달라 서로 빠진 게임을 채워 줍니다.
  const first = await listPage(tab, 1);
  if (!(first.total > 1000) || !first.items?.length) throw new Error('닌텐도 게임 목록 형식이 바뀌었습니다.');
  remember(first);
  await each(Array.from({ length: Math.ceil(first.total / 24) - 1 }, (_, i) => i + 2), 4, async (n) => remember(await listPage(tab, n)));
}

// 2. 가격
const ids = Object.keys(catalog);
const sales = [];
let priced = 0;
await each(Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, i * 50 + 50)), 3, async (part) => {
  const { prices } = await get(`https://api.ec.nintendo.com/v1/price?country=KR&lang=ko&ids=${part.join(',')}`);
  priced += prices.length;
  for (const p of prices) {
    const [was, now] = [Number(p.regular_price?.raw_value), Number(p.discount_price?.raw_value)];
    if (p.sales_status !== 'onsale' || !p.discount_price || !(was > now)) continue;
    if (Date.parse(p.discount_price.start_datetime) > Date.now()) continue;
    sales.push({ id: String(p.title_id), was, now, end: p.discount_price.end_datetime });
  }
});
if (priced < ids.length * 0.9) throw new Error('닌텐도 가격을 충분히 받지 못했습니다.');

// 3. 이름이 같은 스팀 게임의 태그와 평가
const steam = load('steam.json');
const plain = (s) => s.normalize('NFKC').toLowerCase()
  .replace(/nintendo switch\s*(2)?\s*edition|for nintendo switch|닌텐도 스위치/g, '').replace(/[^\p{L}\p{N}]/gu, '');
// "한글 이름 (English Name)" 을 둘로 나눕니다.
function names(title) {
  const text = title.normalize('NFKC').replace(/Nintendo Switch\s*(2)?\s*Edition|for Nintendo Switch/gi, '').replace(/[™®©]/g, '').trim();
  const inside = text.match(/\(([^()]{2,})\)\s*$/)?.[1];
  const outside = inside ? text.slice(0, text.lastIndexOf('(')).trim() : text;
  return [...new Set([outside, inside, text].filter((s) => s && plain(s).length > 1))];
}
async function findOnSteam(title) {
  const wanted = names(title);
  const same = new Set(wanted.map(plain));
  for (const term of wanted.slice(0, 2)) {
    const input = {
      query_name: 'suggest', search_term: term, max_results: 5,
      context: { language: /[가-힣]/.test(term) ? 'koreana' : 'english', country_code: 'KR' },
      data_request: { include_tag_count: 20, include_reviews: true },
    };
    const { response } = await get(`https://api.steampowered.com/IStoreQueryService/SearchSuggestions/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
    const hit = (response?.store_items ?? []).find((item) => item.appid && item.type === 0 && item.name && same.has(plain(item.name)));
    if (hit) {
      const reviews = hit.reviews?.summary_filtered;
      return { app: hit.appid, tags: (hit.tags ?? []).map((t) => t.tagid), percent: reviews?.review_count >= 10 ? reviews.percent_positive : null, count: reviews?.review_count ?? 0 };
    }
    await wait(250);
  }
  return {};
}
const today = Math.floor(Date.now() / 86400000);
const stale = (id) => !steam[id] || (!steam[id].app && today - steam[id].day >= RETRY_DAYS);
const todo = sales.filter((s) => stale(s.id)).slice(0, STEAM_LIMIT);
let misses = 0;
let looked = 0;
await each(todo, 2, async (s) => {
  if (misses >= 5) return; // 스팀이 막으면 이번에는 그만두고 다음 실행 때 이어서 합니다.
  try {
    steam[s.id] = { ...(await findOnSteam(catalog[s.id].title)), day: today };
    misses = 0;
  } catch { misses++; }
  if (++looked % 100 === 0) save('steam.json', steam);
  await wait(250);
});

// 4. 앱이 읽을 파일
const games = sales.map(({ id, was, now, end }) => {
  const { title, image, released, hardware } = catalog[id];
  const { app, tags = [], percent = null, count = 0 } = steam[id] ?? {};
  return { id, title, image, released, two: /switch 2/i.test(hardware) || undefined, was, now, end, ...(app && { app, tags, percent, count }) };
}).sort((a, b) => a.id.localeCompare(b.id));
save('catalog.json', catalog);
save('steam.json', steam);
save('sale.json', { at: new Date().toISOString(), games });
console.log(`게임 ${ids.length}개, 할인 ${games.length}개, 스팀 정보 ${games.filter((g) => g.app).length}개, 이번에 찾아본 게임 ${looked}개`);
