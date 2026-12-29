const NAISHO_BASE = "https://naisho.moe";
const NAISHO_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const NAISHO_HEADERS = {
  "User-Agent": NAISHO_UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};
const NAISHO_IMAGE_HEADERS = {
  "User-Agent": NAISHO_UA,
  "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
  "Referer": NAISHO_BASE + "/",
};

function naishoDecode(value) {
  return String(value == null ? "" : value)
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/gi, "&");
}

function naishoPlain(value) {
  return naishoDecode(
    String(value == null ? "" : value)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
  ).trim();
}

// 找到包含某个标记的开始标签，允许属性值里出现 ">"。
function naishoTag(html, marker) {
  const at = html.indexOf(marker);
  if (at < 0) throw new Error("Naisho 页面缺少 " + marker);
  const start = html.lastIndexOf("<", at);
  let quote = "";
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return html.slice(start, i + 1);
    }
  }
  throw new Error("Naisho 页面标签不完整");
}

function naishoAttr(tag, name) {
  const pattern = new RegExp('(?:^|\\s)' + name + '="([^"]*)"');
  const match = tag.match(pattern);
  return match ? match[1] : "";
}

async function naishoText(url) {
  const response = await fetch(url, { headers: NAISHO_HEADERS });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("Naisho 页面请求失败：HTTP " + response.status);
  }
  return await response.text();
}

function naishoState(html) {
  const script = naishoTag(html, "data-update-uri=");
  const update = naishoAttr(script, "data-update-uri");
  const token = naishoAttr(script, "data-csrf");
  const grid = naishoTag(html, 'wire:name="post-grid"');
  return {
    update: update,
    token: token,
    snapshot: naishoDecode(naishoAttr(grid, "wire:snapshot")),
    xinit: naishoDecode(naishoAttr(grid, "x-init")),
  };
}

const NAISHO_GRID_CACHE = new Map();

async function naishoLivewire(state, url, method, params) {
  const response = await fetch(state.update, {
    method: "POST",
    headers: {
      "User-Agent": NAISHO_UA,
      "Accept": "application/json",
      "Content-Type": "application/json",
      "X-Livewire": "1",
      "Referer": url,
      "Origin": NAISHO_BASE,
    },
    body: JSON.stringify({
      _token: state.token,
      components: [
        {
          snapshot: state.snapshot,
          updates: {},
          calls: [
            {
              method: method,
              params: params,
              metadata: { island: null },
            },
          ],
        },
      ],
    }),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("Naisho 列表请求失败：HTTP " + response.status);
  }
  const result = await response.json();
  const effects = result.components && result.components[0] && result.components[0].effects;
  const dispatches = (effects && effects.dispatches) || [];
  const loaded = dispatches.find((item) => item.name === "posts-loaded");
  if (!loaded) {
    const toast = dispatches.find((item) => item.name === "toast");
    throw new Error(
      "Naisho 列表加载失败" + (toast && toast.params && toast.params.message ? "：" + toast.params.message : "")
    );
  }
  const detail = typeof loaded.params === "string" ? JSON.parse(loaded.params) : loaded.params;
  const items = detail && Array.isArray(detail.items) ? detail.items : [];
  let hasMore = false;
  try {
    const snapshot = JSON.parse(result.components[0].snapshot);
    hasMore = !!(snapshot.data && snapshot.data.hasMore);
  } catch (error) {
    hasMore = false;
  }
  return {
    snapshot: result.components[0].snapshot,
    items: items,
    hasMore: hasMore,
  };
}

function naishoComics(items, keyword) {
  return items
    .filter((item) => item && item.slug)
    .map((item) => {
      const tags = [];
      if (item.category && item.category.name) tags.push("分类：" + item.category.name);
      if (item.language && item.language.code) tags.push("语言：" + item.language.code);
      if (item.page_count) tags.push("页数：" + item.page_count);
      return new Comic({
        id: String(item.slug),
        title: item.name || "未命名画廊",
        cover: item.cover || "",
        tags: tags,
        description: keyword ? "搜索：" + keyword : "",
      });
    });
}

async function naishoOpenGrid(url, keyword) {
  const html = await naishoText(url);
  const pageState = naishoState(html);
  const lazy = pageState.xinit.match(/__lazyLoad\('([^']+)'\)/);
  if (!lazy) throw new Error("Naisho 列表初始化参数缺失");
  const result = await naishoLivewire(pageState, url, "__lazyLoad", [lazy[1]]);
  const state = {
    url: url,
    keyword: keyword,
    update: pageState.update,
    token: pageState.token,
    snapshot: result.snapshot,
    page: 1,
    hasMore: result.hasMore,
    pages: new Map([[1, naishoComics(result.items, keyword)]]),
  };
  NAISHO_GRID_CACHE.set(url, state);
  if (NAISHO_GRID_CACHE.size > 20) {
    const oldest = NAISHO_GRID_CACHE.keys().next().value;
    if (oldest !== undefined && oldest !== url) NAISHO_GRID_CACHE.delete(oldest);
  }
  return state;
}

async function naishoLoadMore(state) {
  const result = await naishoLivewire(state, state.url, "loadMore", []);
  state.snapshot = result.snapshot;
  state.hasMore = result.hasMore;
  state.page += 1;
  state.pages.set(state.page, naishoComics(result.items, state.keyword));
}

async function naishoGrid(url, keyword, page) {
  const wanted = Math.max(1, parseInt(page, 10) || 1);
  if (wanted > 100) throw new Error("Naisho 最多翻到第 100 页");
  let state = NAISHO_GRID_CACHE.get(url);
  if (!state) state = await naishoOpenGrid(url, keyword);
  while (state.page < wanted && state.hasMore) await naishoLoadMore(state);
  if (!state.pages.has(wanted)) {
    return { comics: [], maxPage: Math.max(1, state.page) };
  }
  return {
    comics: state.pages.get(wanted),
    maxPage: state.hasMore || state.page > wanted ? wanted + 1 : wanted,
  };
}

class NaishoSource extends ComicSource {
  name = "Naisho（naisho.moe）";
  key = "naisho_moe";
  version = "1.1.0";
  minAppVersion = "1.16.0";
  url = "https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/naisho.js";

  explore = [
    {
      title: "最新画廊",
      type: "multiPageComicList",
      load: async (page) => await naishoGrid(NAISHO_BASE + "/g", "", page),
    },
  ];

  search = {
    optionList: [],
    load: async (keyword, options, page) => {
      const query = String(keyword || "").trim();
      if (!query) return { comics: [], maxPage: 1 };
      return await naishoGrid(
        NAISHO_BASE + "/g?search=" + encodeURIComponent(query),
        query,
        page
      );
    },
  };

  comic = {
    loadInfo: async (id) => {
      const slug = String(id || "").trim();
      if (!slug) throw new Error("Naisho：画廊 ID 为空");
      const url = NAISHO_BASE + "/g/" + encodeURIComponent(slug);
      const html = await naishoText(url);
      const start = html.indexOf("<article");
      const end = html.indexOf("</article>", start);
      if (start < 0 || end < 0) throw new Error("Naisho：页面里没有画廊信息");
      const article = html.slice(start, end);
      const titleMatch = article.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      const coverMatch = article.match(/<img[^>]*\bsrc="([^"]+)"/i);
      const pageMatch = article.match(/Pages[\s\S]{0,160}?<span[^>]*>\s*(\d+)\s*<\/span>/i);
      const details = new Map();
      details.set("1", "Gallery");
      const tags = { "图库": ["Naisho"] };
      if (pageMatch) tags["图库"].push(pageMatch[1] + " 页");
      return new ComicDetails({
        title: naishoPlain(titleMatch ? titleMatch[1] : "") || "画廊 " + slug,
        cover: coverMatch ? naishoDecode(coverMatch[1]) : "",
        description: "整本画廊作为一话阅读。",
        tags: tags,
        chapters: new Map([["画廊", details]]),
        url: url,
      });
    },

    loadEp: async (comicId, epId) => {
      const slug = String(comicId || "").trim();
      const page = String(epId || "1").trim() || "1";
      const url = NAISHO_BASE + "/g/" + encodeURIComponent(slug) + "/" + encodeURIComponent(page);
      const html = await naishoText(url);
      const reader = naishoTag(html, 'wire:name="pages::post-reader"');
      const xdata = naishoDecode(naishoAttr(reader, "x-data"));
      const match = xdata.match(/pages:\s*JSON\.parse\('([^']*)'\)/);
      if (!match) throw new Error("Naisho：没有找到图片列表");
      const escaped = JSON.parse('"' + match[1] + '"');
      const pages = JSON.parse(escaped);
      const images = (Array.isArray(pages) ? pages : [])
        .map((item) => item && item.src)
        .filter((src) => typeof src === "string" && src.length > 0);
      if (!images.length) throw new Error("Naisho：画廊没有图片");
      return { images: images };
    },

    onImageLoad: (url) => ({
      url: url,
      method: "GET",
      headers: NAISHO_IMAGE_HEADERS,
    }),
  };
}
