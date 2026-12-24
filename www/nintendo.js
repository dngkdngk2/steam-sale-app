// 한국 닌텐도 할인 목록. 저장소의 nintendo/collect.mjs 가 하루 몇 번 모아 둔 파일을 받아 앱 안에서 정렬하고 찾습니다.
const Nintendo = (() => {
  const URL_SALE = 'https://raw.githubusercontent.com/dngkdngk2/steam-sale-app/nintendo/sale.json';
  const PAGE = 100;
  const art = (url, width) => (url ? `${url}?w=${width}&fm=webp` : '');
  const steamArt = (app) => (app ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${app}/header.jpg` : '');

  function read(g) {
    const tags = g.tags ?? [];
    return {
      id: `switch/${g.id}`,
      twin: g.app ? `app/${g.app}` : '', // 이름이 같은 스팀 게임
      title: g.title,
      discount: Math.round((1 - g.now / g.was) * 100),
      price: g.now,
      original: g.was,
      percent: g.percent ?? null,
      count: g.count ?? 0,
      review: [g.percent && `스팀 평가 ${g.percent}%`, g.two && '스위치 2용'].filter(Boolean).join(' · '),
      day: g.released,
      released: g.released.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1년 $2월 $3일'),
      end: g.end,
      tags: tags.slice(0, 7),
      deep: tags,
      image: art(g.image, 400) || steamArt(g.app),
      cover: art(g.image, 800) || steamArt(g.app),
      url: `https://store.nintendo.co.kr/${g.id}`,
    };
  }

  let games = [];
  let at = 0;
  let loading = null;
  function load() {
    if (games.length && Date.now() - at < 30 * 60 * 1000) return Promise.resolve(games);
    loading ??= fetch(URL_SALE).then((r) => {
      if (!r.ok) throw new Error();
      return r.json();
    }).then((data) => {
      games = data.games.map(read);
      at = Date.now();
      return games;
    }).catch(() => {
      if (games.length) return games;
      throw new Error('닌텐도 할인 목록을 받지 못했습니다. 인터넷 연결을 확인해 주세요.');
    }).finally(() => { loading = null; });
    return loading;
  }

  const SORT = {
    popular: (a, b) => b.count - a.count, // 닌텐도에는 인기 순위가 없어 스팀 평가 수로 대신합니다.
    newest: (a, b) => b.day.localeCompare(a.day),
    discount: (a, b) => b.discount - a.discount || b.count - a.count,
    price: (a, b) => a.price - b.price || b.count - a.count,
    review: (a, b) => (b.count >= 50) - (a.count >= 50) || (b.percent ?? 0) - (a.percent ?? 0) || b.count - a.count,
  };
  const flat = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const onSale = (g) => Date.parse(g.end) > Date.now();

  async function page({ sort = 'popular', term = '', tag = 0, start = 0 }) {
    const today = new Date().toISOString().slice(0, 10);
    const list = (await load()).filter((g) => onSale(g) && (!tag || g.tags.includes(tag)) && flat(g.title).includes(flat(term))
      && (sort !== 'newest' || g.day <= today)).sort(SORT[sort]);
    return { games: list.slice(start, start + PAGE), total: list.length, next: start + PAGE < list.length ? start + PAGE : null };
  }
  // 추천 후보: 스팀에서 장르와 평가를 확인한 게임만. 스위치용과 스위치 2용이 따로 있으면 하나만 넣습니다.
  function known() {
    const list = games.filter((g) => onSale(g) && g.deep.length && g.count >= 50).sort(SORT.popular);
    return list.filter((g, i) => list.findIndex((other) => other.twin === g.twin) === i);
  }

  return { load, page, known, is: (game) => game.id.startsWith('switch/') };
})();
