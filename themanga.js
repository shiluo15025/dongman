const THEMANGA_BASE = "https://themanga.net";
const THEMANGA_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const THEMANGA_JSON_HEADERS = {
  "User-Agent": THEMANGA_UA,
  "Accept": "application/json, text/plain, */*",
  "Referer": THEMANGA_BASE + "/",
};
const THEMANGA_IMAGE_HEADERS = {
  "User-Agent": THEMANGA_UA,
  "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
  "Referer": THEMANGA_BASE + "/",
};

function themangaQuery(params) {
  const parts = [];
  for (const key of Object.keys(params)) {
    const value = params[key];
    if (value === undefined || value === null || value === "") continue;
    parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
  }
  return parts.join("&");
}

async function themangaJson(path, params, label) {
  const query = params && Object.keys(params).length ? "?" + themangaQuery(params) : "";
  const response = await fetch(THEMANGA_BASE + path + query, {
    headers: THEMANGA_JSON_HEADERS,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("TheManga " + (label || "请求") + "失败：HTTP " + response.status);
  }
  const payload = await response.json();
  if (payload && payload.status && payload.status !== "success") {
    throw new Error("TheManga 返回错误：" + payload.status);
  }
  return payload;
}

function themangaTitle(value) {
  return String(value == null ? "" : value)
    .replace(/^\s*\[\s*[AHah]\s*\]\s*/, "")
    .trim();
}

function themangaComic(item) {
  const tags = [];
  if (item.status) tags.push("状态：" + item.status);
  if (item.type) tags.push("类型：" + item.type);
  if (Array.isArray(item.tags)) {
    for (const tag of item.tags) {
      const text = themangaTitle(tag);
      if (text && !tags.includes(text)) tags.push(text);
    }
  }
  return new Comic({
    id: String(item.slug || item.id || ""),
    title: themangaTitle(item.title) || "未命名漫画",
    cover: item.cover || "",
    tags: tags,
    description: item.description || "",
    language: item.originalLanguage || undefined,
  });
}

async function themangaBrowse(extra, page) {
  const current = Math.max(1, parseInt(page, 10) || 1);
  const payload = await themangaJson(
    "/api/titles/browse",
    Object.assign({ page: current, limit: 24 }, extra),
    "列表"
  );
  const pagination = (payload && payload.pagination) || {};
  const totalPages = parseInt(pagination.totalPages, 10);
  return {
    comics: (Array.isArray(payload.data) ? payload.data : []).map(themangaComic),
    maxPage: Number.isFinite(totalPages) && totalPages > 0 ? totalPages : current,
  };
}

async function themangaSearch(keyword, page) {
  const current = Math.max(1, parseInt(page, 10) || 1);
  // 关键字搜索时站点的 total/totalPages 返回的是全站总数，不能拿来当搜索页数。
  // 每页最多 60 条，取满则允许下一页，不满则说明是最后一页。
  const payload = await themangaJson(
    "/api/titles/browse",
    { q: keyword, page: current, limit: 60 },
    "搜索"
  );
  const list = Array.isArray(payload.data) ? payload.data : [];
  return {
    comics: list.map(themangaComic),
    maxPage: list.length >= 60 ? current + 1 : current,
  };
}

class TheMangaSource extends ComicSource {
  name = "TheManga（themanga.net）";
  key = "themanga_net";
  version = "1.1.0";
  minAppVersion = "1.16.0";
  url = "https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/themanga.js";

  explore = [
    {
      title: "最新更新",
      type: "multiPageComicList",
      load: async (page) => await themangaBrowse({ sort: "latest" }, page),
    },
    {
      title: "最高评分",
      type: "multiPageComicList",
      load: async (page) => await themangaBrowse({ sort: "rating" }, page),
    },
    {
      title: "标题 A–Z",
      type: "multiPageComicList",
      load: async (page) => await themangaBrowse({ sort: "alpha" }, page),
    },
  ];

  search = {
    optionList: [],
    load: async (keyword, options, page) => {
      const query = String(keyword || "").trim();
      if (!query) return { comics: [], maxPage: 1 };
      return await themangaSearch(query, page);
    },
  };

  comic = {
    loadInfo: async (id) => {
      const slug = String(id || "").trim();
      if (!slug) throw new Error("TheManga：漫画 ID 为空");
      const payload = await themangaJson(
        "/api/titles/" + encodeURIComponent(slug),
        null,
        "详情"
      );
      const meta = payload && payload.data;
      if (!meta) throw new Error("TheManga：未找到该漫画");

      const raw = Array.isArray(meta.chapters) ? meta.chapters.slice() : [];
      raw.sort((a, b) => {
        const left = parseFloat(a.chapterNumber);
        const right = parseFloat(b.chapterNumber);
        if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return left - right;
        return String(a.id || "").localeCompare(String(b.id || ""));
      });
      const totals = new Map();
      for (const chapter of raw) {
        const base = themangaTitle(chapter.title) || "Chapter " + chapter.chapterNumber;
        totals.set(base, (totals.get(base) || 0) + 1);
      }
      const used = new Map();
      const chapters = new Map();
      for (const chapter of raw) {
        if (!chapter || !chapter.id) continue;
        const base = themangaTitle(chapter.title) || "Chapter " + chapter.chapterNumber;
        let label = base;
        if ((totals.get(base) || 1) > 1) {
          const index = (used.get(base) || 0) + 1;
          used.set(base, index);
          label += "（同话 " + index + "/" + totals.get(base) + "）";
        }
        chapters.set(String(chapter.id), label);
      }

      const tags = {};
      const add = (name, value) => {
        const text = themangaTitle(value);
        if (!text) return;
        if (!tags[name]) tags[name] = [];
        if (!tags[name].includes(text)) tags[name].push(text);
      };
      add("作者", meta.author);
      add("状态", meta.status);
      add("类型", meta.type);
      for (const tag of meta.tags || []) add("分类", tag);

      return new ComicDetails({
        title: themangaTitle(meta.title) || "未命名漫画",
        cover: meta.cover || "",
        description: meta.description || "",
        tags: tags,
        chapters: chapters.size ? new Map([["章节", chapters]]) : new Map(),
        url: THEMANGA_BASE + "/title-detail/" + encodeURIComponent(meta.slug || slug),
      });
    },

    loadEp: async (comicId, epId) => {
      const chapterId = String(epId || "").trim();
      if (!chapterId) throw new Error("TheManga：章节 ID 为空");
      const payload = await themangaJson(
        "/api/chapters/" + encodeURIComponent(chapterId),
        null,
        "章节"
      );
      const pages = payload && payload.data && Array.isArray(payload.data.pages)
        ? payload.data.pages
        : [];
      const images = pages
        .map((page) => (typeof page === "string" ? page : page && page.url))
        .filter((url) => typeof url === "string" && url.length > 0)
        .map((url) => {
          if (/^https?:\/\//i.test(url)) return url;
          if (url.startsWith("//")) return "https:" + url;
          return THEMANGA_BASE + (url.startsWith("/") ? url : "/" + url);
        });
      if (!images.length) throw new Error("TheManga：本章没有图片");
      return { images: images };
    },

    onImageLoad: (url) => ({
      url: url,
      method: "GET",
      headers: THEMANGA_IMAGE_HEADERS,
    }),
  };
}
