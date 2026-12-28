const COMICK_BASE = "https://comick.art";
const COMICK_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const COMICK_JSON_HEADERS = {
  "User-Agent": COMICK_UA,
  "Accept": "application/json, text/plain, */*",
  "Referer": COMICK_BASE + "/",
};
const COMICK_IMAGE_HEADERS = {
  "User-Agent": COMICK_UA,
  "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
  "Referer": COMICK_BASE + "/",
};
const COMICK_LANG = {
  en: "English",
  zh: "中文",
  "zh-hk": "中文（香港）",
  "zh-tw": "中文（台灣）",
  "zh-cn": "中文（简体）",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
  "es-419": "Español (Latinoamérica)",
  "pt-br": "Português",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  ru: "Русский",
  id: "Bahasa Indonesia",
  vi: "Tiếng Việt",
};

function comickQuery(params) {
  const parts = [];
  for (const key of Object.keys(params)) {
    const value = params[key];
    if (value === undefined || value === null || value === "") continue;
    parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
  }
  return parts.join("&");
}

async function comickRequest(path, params, textOnly, label) {
  const query = params && Object.keys(params).length ? "?" + comickQuery(params) : "";
  const response = await fetch(COMICK_BASE + path + query, {
    headers: textOnly
      ? Object.assign({}, COMICK_JSON_HEADERS, { Accept: "text/html,application/xhtml+xml" })
      : COMICK_JSON_HEADERS,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("ComicK " + (label || "请求") + "失败：HTTP " + response.status);
  }
  return textOnly ? await response.text() : await response.json();
}

function comickPlain(value) {
  return String(value == null ? "" : value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .trim();
}

function comickComic(item) {
  const tags = [];
  if (item.country) tags.push("地区：" + String(item.country).toUpperCase());
  if (item.year && Number(item.year) > 0) tags.push("年份：" + item.year);
  if (item.lang) tags.push("语言：" + (COMICK_LANG[item.lang] || item.lang));
  if (item.content_rating) tags.push("分级：" + item.content_rating);
  return new Comic({
    id: String(item.slug || item.hid || item.id),
    title: comickPlain(item.title) || "未命名漫画",
    cover: item.default_thumbnail || COMICK_BASE + "/images/default-thumbnail.webp",
    tags: tags,
    description: comickPlain(item.description || item.desc || ""),
    language: item.lang || undefined,
  });
}

async function comickList(params) {
  const data = await comickRequest("/api/search", Object.assign({ type: "comic" }, params), false, "列表");
  return {
    comics: (Array.isArray(data.data) ? data.data : []).map(comickComic),
    maxPage: 1,
  };
}

function comickEmbeddedJson(html, id) {
  const pattern = new RegExp(
    '<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)<\\/script>',
    "i"
  );
  const match = String(html).match(pattern);
  if (!match) throw new Error("ComicK 页面缺少嵌入数据");
  return JSON.parse(match[1]);
}

function comickChapters(items) {
  const groups = new Map();
  const sorted = items.slice().sort((a, b) => {
    const left = parseFloat(a.chap);
    const right = parseFloat(b.chap);
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return left - right;
    return String(a.id || "").localeCompare(String(b.id || ""));
  });
  for (const item of sorted) {
    if (!item || !item.hid) continue;
    const lang = String(item.lang || "unknown").toLowerCase();
    let group = item.group_name;
    if (Array.isArray(group)) group = group.join(" / ");
    if (!group && item.translation_group) group = item.translation_group.title;
    const groupName = (COMICK_LANG[lang] || lang) + " · " + (comickPlain(group) || "未分组");
    if (!groups.has(groupName)) groups.set(groupName, new Map());
    const key = JSON.stringify([String(item.hid), String(item.chap == null ? "" : item.chap), lang]);
    let label = item.chap != null ? "Ch. " + item.chap : "第 " + item.hid + " 话";
    if (item.vol != null) label = "Vol. " + item.vol + " · " + label;
    const title = comickPlain(item.title);
    if (title) label += " · " + title;
    groups.get(groupName).set(key, label);
  }
  return groups;
}

class ComicKArtSource extends ComicSource {
  name = "ComicK（comick.art）";
  key = "comick_art";
  version = "1.0.0";
  minAppVersion = "1.16.0";
  url = "https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/comick.js";

  explore = [
    {
      title: "热门",
      type: "multiPageComicList",
      load: async () =>
        await comickList({ order_by: "user_follow_count", order_direction: "desc" }),
    },
    {
      title: "最新更新",
      type: "multiPageComicList",
      load: async () => await comickList({ order_by: "uploaded", order_direction: "desc" }),
    },
  ];

  search = {
    optionList: [],
    load: async (keyword) => {
      const query = String(keyword || "").trim();
      if (!query) return { comics: [], maxPage: 1 };
      return await comickList({ q: query, order_by: "created_at", order_direction: "desc" });
    },
  };

  comic = {
    loadInfo: async (id) => {
      const slug = String(id || "").trim();
      if (!slug) throw new Error("ComicK：漫画 ID 为空");
      const html = await comickRequest(
        "/comic/" + encodeURIComponent(slug),
        null,
        true,
        "详情页"
      );
      const meta = comickEmbeddedJson(html, "comic-data");
      const payload = await comickRequest(
        "/api/comics/" + encodeURIComponent(slug) + "/chapter-list",
        { page: 1 },
        false,
        "章节列表"
      );
      const items = Array.isArray(payload.data) ? payload.data : [];
      const tags = {};
      const add = (name, value) => {
        const text = comickPlain(value);
        if (!text) return;
        if (!tags[name]) tags[name] = [];
        if (!tags[name].includes(text)) tags[name].push(text);
      };
      for (const author of meta.authors || []) add("作者", author && author.name);
      for (const genre of meta.md_comic_md_genres || []) {
        if (genre && genre.md_genres) add("题材", genre.md_genres.name || genre.md_genres.slug);
      }
      const status = { 1: "连载中", 2: "已完结", 3: "休刊", 4: "暂停更新" };
      add("状态", status[meta.status] || meta.status);
      return new ComicDetails({
        title: comickPlain(meta.title) || "未命名漫画",
        cover: meta.default_thumbnail || COMICK_BASE + "/images/default-thumbnail.webp",
        description: comickPlain(meta.desc || meta.description || ""),
        tags: tags,
        chapters: comickChapters(items),
        url: COMICK_BASE + "/comic/" + encodeURIComponent(slug),
      });
    },

    loadEp: async (comicId, epId) => {
      const slug = String(comicId || "").trim();
      let parts;
      try {
        parts = JSON.parse(epId);
      } catch (error) {
        throw new Error("ComicK：章节 ID 格式无效");
      }
      if (!Array.isArray(parts) || !parts[0]) throw new Error("ComicK：章节 ID 格式无效");
      const chapter = String(parts[1] == null ? "" : parts[1]);
      const tail = parts[0] + (chapter !== "" ? "-chapter-" + chapter + "-" + parts[2] : "");
      const payload = await comickRequest(
        "/api/comics/" + encodeURIComponent(slug) + "/" + encodeURIComponent(tail),
        null,
        false,
        "章节图片"
      );
      const images = payload && payload.chapter && payload.chapter.images;
      const urls = (Array.isArray(images) ? images : [])
        .map((image) => (typeof image === "string" ? image : image && image.url))
        .filter(Boolean);
      if (!urls.length) throw new Error("ComicK：本章没有图片");
      return { images: urls };
    },

    onImageLoad: (url) => ({
      url: url,
      method: "GET",
      headers: COMICK_IMAGE_HEADERS,
    }),
  };
}
