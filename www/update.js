// 앱을 다시 설치하거나 닫지 않아도 새 버전으로 바뀌게 합니다.
// 폰에 저장하는 일은 안드로이드 쪽이 하고(다음에 열 때 적용), 여기서는 지금 켜진 화면만 새 버전으로 바꿉니다.
(() => {
  const RAW = 'https://raw.githubusercontent.com/dngkdngk2/steam-sale-app';
  const NEWEST = 'https://api.github.com/repos/dngkdngk2/steam-sale-app/commits/main';
  const CHECK_EVERY_MS = 60 * 1000;
  const current = Number(document.getElementById('version').textContent.replace(/\D/g, ''));
  if (window.Native?.applyUpdate) return; // 새 APK는 안드로이드 쪽에서 바로 바꿉니다.

  async function get(url, options) {
    const response = await fetch(url, { cache: 'no-store', ...options });
    if (!response.ok) throw new Error(`${response.status}`);
    return response.arrayBuffer();
  }
  const text = (bytes) => new TextDecoder().decode(bytes);
  async function sha256(bytes) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // 브랜치 이름으로 받으면 몇 분 전 파일이 섞일 수 있어, 가장 새로운 커밋의 파일을 받습니다.
  async function newer() {
    const commit = await get(NEWEST, { headers: { Accept: 'application/vnd.github.sha' } }).then((b) => text(b).trim()).catch(() => 'main');
    const from = `${RAW}/${commit}/www/`;
    const [version, ...lines] = text(await get(`${from}manifest.txt`)).trim().split(/\s*\n\s*/);
    if (!(Number(version) > current)) return null;
    const files = {};
    await Promise.all(lines.map((line) => line.split(/\s+/)).filter(([, name]) => /\.(html|js|css)$/.test(name)).map(async ([hash, name]) => {
      const bytes = await get(from + name);
      if (await sha256(bytes) !== hash) throw new Error(`${name} 파일이 목록과 다릅니다`);
      files[name] = text(bytes);
    }));
    return files;
  }

  // 새 화면을 한 문서로 합쳐 지금 문서와 바꿉니다. 이전 코드와 이름이 겹치지 않게 함수로 감쌉니다.
  function swap(files) {
    const code = [];
    const page = files['index.html']
      .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, name) => `<style>${files[name]}</style>`)
      .replace(/<script src="([^"]+)"><\/script>\s*/g, (_, name) => { code.push(files[name]); return ''; })
      .replace('</body>', () => `<script>(() => {\n${code.join('\n').replace(/<\/script/gi, '<\\/script')}\n})();</script>\n</body>`);
    document.open();
    document.write(page);
    document.close();
  }

  let last = 0;
  async function check() {
    if (document.hidden || Date.now() - last < CHECK_EVERY_MS) return;
    last = Date.now();
    const files = await newer().catch(() => null); // 인터넷이 안 되면 지금 버전을 그대로 씁니다.
    if (!files) return;
    window.applyFresh = () => swap(files);
    if (!window.offerUpdate()) swap(files);
  }
  document.addEventListener('visibilitychange', check);
  check();
})();
