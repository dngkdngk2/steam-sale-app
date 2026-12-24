// 스팀 상점의 할인 검색 결과를 읽습니다. 화면 코드와 분리해 PC 버전에서도 그대로 씁니다.
const Steam = (() => {
  const PAGE = 100;
  const SORT = {
    popular: { filter: 'topsellers' },
    discount: { filter: 'topsellers' }, // 스팀에는 할인율 정렬이 없어 앱에서 정렬합니다.
    newest: { sort_by: 'Released_DESC' },
    price: { sort_by: 'Price_ASC' },
    review: { sort_by: 'Reviews_DESC' },
  };

  // 안드로이드 쪽 Native.get이 받은 응답을 onNative로 돌려줍니다.
  const waiting = new Map();
  let nextId = 1 + Math.floor(Math.random() * 1e9); // 화면을 새 버전으로 바꾼 뒤 이전 화면의 응답과 섞이지 않게 합니다.
  window.onNative = (id, status, body) => {
    const done = waiting.get(id);
    waiting.delete(id);
    done?.(status, body);
  };
  function get(url) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, (status, body) => {
        if (status === 200) resolve(body);
        else if (status === 0) reject(new Error('인터넷에 연결하지 못했습니다.'));
        else if (status === 429 || status === 403) reject(new Error('스팀이 요청을 잠시 막았습니다. 몇 분 뒤에 다시 시도해 주세요.'));
        else reject(new Error(`스팀이 응답하지 않습니다. (${status})`));
      });
      window.Native.get(url, id);
    });
  }

  // 스팀은 짧은 시간에 많이 물으면 막습니다. 같은 요청은 10분 동안 다시 보내지 않고, 막히면 한 번 쉬었다가 다시 묻습니다.
  const recent = new Map();
  async function getOnce(url) {
    const hit = recent.get(url);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.body;
    let body;
    try {
      body = await get(url);
    } catch (err) {
      if (!err.message.includes('잠시 막았습니다')) throw err;
      await new Promise((done) => setTimeout(done, 4000));
      body = await get(url);
    }
    recent.set(url, { body, at: Date.now() });
    if (recent.size > 30) recent.delete(recent.keys().next().value);
    return body;
  }

  function parseRow(row) {
    const link = (row.getAttribute('href') ?? '').match(/^https:\/\/store\.steampowered\.com\/(app|sub|bundle)\/(\d+)/);
    const title = row.querySelector('.title')?.textContent.trim();
    const block = row.querySelector('[data-discount]');
    const discount = Number(block?.dataset.discount) || 0;
    const final = block?.dataset.priceFinal ?? row.querySelector('[data-price-final]')?.dataset.priceFinal;
    if (!link || !title) return null;
    const original = row.querySelector('.discount_original_price')?.textContent.replace(/\D/g, '');
    const tooltip = row.querySelector('.search_review_summary')?.dataset.tooltipHtml ?? '';
    const image = row.querySelector('img')?.getAttribute('src') ?? '';
    return {
      id: `${link[1]}/${link[2]}`,
      title,
      discount,
      price: final ? Number(final) / 100 : null, // 스팀은 원화도 100배 값으로 보냅니다.
      original: original ? Number(original) : null,
      review: tooltip.split(/<br/i)[0].trim(),
      percent: Number(tooltip.match(/(\d+)\s*%/)?.[1]) || null,
      released: row.querySelector('.search_released')?.textContent.trim() ?? '',
      tags: (row.dataset.dsTagids ?? '').match(/\d+/g)?.map(Number) ?? [],
      image: image.startsWith('https://') ? image : '',
      url: `https://store.steampowered.com/${link[1]}/${link[2]}/?l=koreana`,
    };
  }

  function parse(text) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('스팀 응답을 읽지 못했습니다.'); }
    if (typeof data.results_html !== 'string') throw new Error('스팀 응답 형식이 바뀌었습니다.');
    const rows = [...new DOMParser().parseFromString(data.results_html, 'text/html').querySelectorAll('a.search_result_row')];
    return { rows: rows.length, total: Number(data.total_count) || 0, games: rows.map(parseRow).filter(Boolean) };
  }

  async function page({ sort = 'popular', term = '', tag = 0, start = 0 }) {
    const params = { query: '', start, count: PAGE, specials: 1, category1: 998, infinite: 1, cc: 'kr', l: 'koreana', ...SORT[sort] };
    if (tag) params.tags = tag;
    if (term) {
      params.term = term;
      delete params.filter; // 검색할 때는 잘 팔리는 게임으로 좁히지 않습니다.
    }
    const result = parse(await getOnce(`https://store.steampowered.com/search/results/?${new URLSearchParams(params)}`));
    result.games = result.games.filter((g) => g.discount && g.price !== null);
    // 할인이 있다는데 한 줄도 못 읽었으면 "할인 없음"이 아니라 오류입니다.
    if (start < result.total && (!result.rows || (start === 0 && !result.games.length))) {
      throw new Error('스팀 페이지 구조가 바뀌어 목록을 읽지 못했습니다.');
    }
    return { ...result, next: start + PAGE < result.total ? start + PAGE : null };
  }

  // 큰 그림, 소개 글, 자세한 태그(최대 20개)를 한 번에 100개씩 읽습니다.
  async function items(ids, { full = true } = {}) {
    const apps = ids.filter((id) => id.startsWith('app/')).map((id) => ({ appid: Number(id.slice(4)) }));
    const found = new Map();
    for (let i = 0; i < apps.length; i += PAGE) {
      const input = {
        ids: apps.slice(i, i + PAGE),
        context: { language: 'koreana', country_code: 'KR' },
        data_request: { include_tag_count: 20, include_assets: full, include_basic_info: full },
      };
      const text = await getOnce(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
      for (const item of JSON.parse(text).response?.store_items ?? []) {
        if (item.success !== 1 || !item.name) continue;
        const { assets = {} } = item;
        const art = (name) => (assets[name] && assets.asset_url_format
          ? `https://shared.fastly.steamstatic.com/store_item_assets/${assets.asset_url_format.replace('${FILENAME}', assets[name])}` : '');
        found.set(`app/${item.appid}`, {
          id: `app/${item.appid}`,
          title: item.name,
          deep: (item.tags ?? []).map((t) => t.tagid),
          ...(full && { image: art('small_capsule'), cover: art('main_capsule') || art('header'), about: (item.basic_info?.short_description ?? '').trim() }),
        });
      }
    }
    return found;
  }

  return { page, parse, items };
})();
