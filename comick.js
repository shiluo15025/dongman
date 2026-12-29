const COMICK_BASE = "https://comick.art";
const COMICK_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const COMICK_JSON_HEADERS = {
  "User-Agent": COMICK_UA,
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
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
  pt: "Português",
  "pt-br": "Português (Brasil)",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  ru: "Русский",
  id: "Bahasa Indonesia",
  vi: "Tiếng Việt",
  th: "ไทย",
  tr: "Türkçe",
  ar: "العربية",
  pl: "Polski",
  uk: "Українська",
  nl: "Nederlands",
  hu: "Magyar",
  cs: "Čeština",
  ro: "Română",
  ms: "Bahasa Melayu",
};
const COMICK_STATUS = {
  1: "连载中",
  2: "已完结",
  3: "休刊",
  4: "暂停更新",
};
const COMICK_FEED_CACHE = new Map();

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
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .trim();
}

function comickCover(item) {
  return (
    item.default_thumbnail ||
    item.full_image_path ||
    COMICK_BASE + "/images/default-thumbnail.webp"
  );
}

function comickSearchComic(item) {
  const tags = [];
  if (item.country) tags.push("地区：" + String(item.country).toUpperCase());
  if (item.year && Number(item.year) > 0) tags.push("年份：" + item.year);
  if (item.content_rating) tags.push("分级：" + item.content_rating);
  if (item.lang) tags.push("语言：" + (COMICK_LANG[item.lang] || item.lang));
  return new Comic({
    id: String(item.slug || item.hid || item.id),
    title: comickPlain(item.title) || "未命名漫画",
    cover: comickCover(item),
    tags: tags,
    description: comickPlain(item.description || item.desc || ""),
    language: item.lang || undefined,
  });
}

async function comickFeed(extra, page) {
  const wanted = Math.max(1, parseInt(page, 10) || 1);
  if (wanted > 200) throw new Error("ComicK 最多翻到第 200 页");
  const cacheKey = JSON.stringify(extra);
  let state = COMICK_FEED_CACHE.get(cacheKey);
  if (!state) {
    state = {
      cursors: [null],
      signatures: [null],
      nextPage: 1,
      lastPage: 0,
      exhausted: false,
    };
    COMICK_FEED_CACHE.set(cacheKey, state);
    if (COMICK_FEED_CACHE.size > 50) {
      const oldest = COMICK_FEED_CACHE.keys().next().value;
      if (oldest !== undefined) COMICK_FEED_CACHE.delete(oldest);
    }
  }

  let payload = null;
  let fetchedPage = 0;
  while (state.nextPage <= wanted && !state.exhausted) {
    const cursor = state.cursors[state.nextPage - 1];
    const params = Object.assign({ type: "comic" }, extra);
    if (cursor) params.cursor = cursor;
    payload = await comickRequest("/api/search", params, false, "列表");
    const list = payload && Array.isArray(payload.data) ? payload.data : [];
    const signature = list.map((item) => String(item.id)).join(",");
    if (state.nextPage > 1 && state.signatures.includes(signature)) {
      state.exhausted = true;
      break;
    }
    fetchedPage = state.nextPage;
    state.signatures[state.nextPage] = signature;
    state.lastPage = state.nextPage;
    const nextCursor = payload && payload.next_cursor ? String(payload.next_cursor) : null;
    state.cursors[state.nextPage] = nextCursor;
    state.nextPage++;
    if (!nextCursor) state.exhausted = true;
  }

  if (fetchedPage !== wanted) {
    if (state.exhausted && wanted > state.lastPage) {
      return { comics: [], maxPage: Math.max(1, state.lastPage) };
    }
    const cursor = state.cursors[wanted - 1];
    if (wanted > 1 && cursor == null) {
      return { comics: [], maxPage: Math.max(1, wanted - 1) };
    }
    const params = Object.assign({ type: "comic" }, extra);
    if (cursor) params.cursor = cursor;
    payload = await comickRequest("/api/search", params, false, "列表");
  }

  const list = payload && Array.isArray(payload.data) ? payload.data : [];
  return {
    comics: list.map(comickSearchComic),
    maxPage: payload && payload.next_cursor ? wanted + 1 : wanted,
  };
}

function comickEmbeddedJson(html, id) {
  const pattern = new RegExp(
    '<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)<\\/script>',
    "i"
  );
  const match = String(html).match(pattern);
  if (!match) throw new Error("ComicK 页面缺少嵌入数据 #" + id);
  try {
    return JSON.parse(match[1]);
  } catch (error) {
    throw new Error("ComicK 页面嵌入数据已损坏");
  }
}

function comickChapterOrder(a, b) {
  const left = parseFloat(a && a.chap);
  const right = parseFloat(b && b.chap);
  if (Number.isFinite(left) && Number.isFinite(right) && left !== right) {
    return left - right;
  }
  const leftTime = Date.parse((a && (a.created_at || a.updated_at)) || "");
  const rightTime = Date.parse((b && (b.created_at || b.updated_at)) || "");
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
    return leftTime - rightTime;
  }
  return String((a && a.id) || "").localeCompare(String((b && b.id) || ""));
}

function comickChapterGroupName(language, item) {
  const languageName = COMICK_LANG[language] || language || "未知语言";
  let groupName = item && item.group_name;
  if (Array.isArray(groupName)) groupName = groupName.join(" / ");
  if (!groupName && item && item.translation_group) {
    groupName = item.translation_group.title;
  }
  groupName = comickPlain(groupName || "");
  return groupName ? languageName + " · " + groupName : languageName + " · 未分组";
}

function comickChapterLabel(item) {
  const chapter = item && item.chap != null ? String(item.chap) : "";
  const volume = item && item.vol != null ? String(item.vol) : "";
  let label = "";
  if (chapter !== "") label = "Ch. " + chapter;
  else if (volume !== "") label = "Vol. " + volume;
  else label = comickPlain(item && item.title) || "第 " + String((item && item.hid) || "?") + " 话";
  if (chapter !== "" && volume !== "") label = "Vol. " + volume + " · Ch. " + chapter;
  const title = comickPlain(item && item.title);
  if (title) label += " · " + title;
  return label;
}

async function comickLoadChapters(slug, language) {
  const fetchPage = async (pageNumber) => {
    const params = { page: pageNumber };
    if (language && language !== "all") params.lang = language;
    const payload = await comickRequest(
      "/api/comics/" + encodeURIComponent(slug) + "/chapter-list",
      params,
      false,
      "章节列表"
    );
    if (!payload || !Array.isArray(payload.data)) {
      throw new Error("ComicK 章节列表响应格式异常");
    }
    return payload;
  };

  const first = await fetchPage(1);
  const allItems = first.data.slice();
  const lastPageRaw = first.pagination ? parseInt(first.pagination.last_page, 10) : 1;
  const lastPage = Number.isFinite(lastPageRaw) && lastPageRaw > 0 ? lastPageRaw : 1;
  if (lastPage > 200) {
    throw new Error(
      "ComicK 该作品有 " + lastPage + " 页目录，超过 200 页上限；请在源设置里只选择一种章节语言"
    );
  }
  for (let start = 2; start <= lastPage; start += 4) {
    const batch = [];
    for (let pageNumber = start; pageNumber < start + 4 && pageNumber <= lastPage; pageNumber++) {
      batch.push(fetchPage(pageNumber));
    }
    const responses = await Promise.all(batch);
    for (const payload of responses) {
      for (const item of payload.data) allItems.push(item);
    }
  }
  return { items: allItems, complete: true };
}

function comickBuildChapters(items) {
  const groups = new Map();
  const ordered = items.slice().sort(comickChapterOrder);
  const updateIds = [];
  for (const item of ordered) {
    if (!item || !item.hid) continue;
    const language = String(item.lang || "unknown").toLowerCase();
    const chapter = item.chap != null ? String(item.chap) : "";
    const epId = JSON.stringify([String(item.hid), chapter, language]);
    const groupName = comickChapterGroupName(language, item);
    if (!groups.has(groupName)) groups.set(groupName, new Map());
    groups.get(groupName).set(epId, comickChapterLabel(item));
    updateIds.push(String(item.id || epId));
  }
  return { chapters: groups, chapterUpdateIds: updateIds };
}

function comickMetadata(meta, slug) {
  const tags = {};
  const add = (name, value) => {
    const text = comickPlain(value);
    if (!text) return;
    if (!tags[name]) tags[name] = [];
    if (!tags[name].includes(text)) tags[name].push(text);
  };
  for (const author of meta.authors || []) add("作者", author && author.name);
  for (const artist of meta.artists || []) add("画师", artist && artist.name);
  if (meta.status != null) add("状态", COMICK_STATUS[String(meta.status)] || meta.status);
  if (meta.origination) add("类型", meta.origination);
  if (meta.year && Number(meta.year) > 0) add("年份", meta.year);
  if (meta.demographic_name) add("受众", meta.demographic_name);
  if (meta.content_rating) add("分级", meta.content_rating);
  for (const entry of meta.md_comic_md_genres || []) {
    const genre = entry && entry.md_genres;
    if (genre) add("题材", genre.name || genre.slug);
  }
  let subtitle = "";
  const original = String(meta.title || "").trim().toLowerCase();
  const titles = [];
  for (const entry of meta.md_titles || []) {
    const title = comickPlain(entry && entry.title);
    if (title && title.toLowerCase() !== original && !titles.includes(title)) titles.push(title);
  }
  subtitle = titles.slice(0, 2).join(" · ");
  return {
    tags: tags,
    subtitle: subtitle,
    cover: comickCover(meta),
    description: comickPlain(meta.desc || meta.description || meta.parsed || ""),
    title: comickPlain(meta.title) || "未命名漫画",
    url: COMICK_BASE + "/comic/" + encodeURIComponent(slug),
  };
}

function comickLatestTime(items) {
  let latest = 0;
  for (const item of items) {
    const raw = item && (item.updated_at || item.created_at || item.publish_at);
    const value = Date.parse(raw || "");
    if (Number.isFinite(value) && value > latest) latest = value;
  }
  return latest > 0 ? new Date(latest).toISOString() : undefined;
}

class ComicKArtSource extends ComicSource {
  name = "ComicK（comick.art）";
  key = "comick_art";
  version = "1.1.0";
  minAppVersion = "1.16.0";
  url = "https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/comick.js";

  settings = {
    chaptersLang: {
      title: "章节语言（全部语言首次载入较慢）",
      type: "select",
      options: [
        { value: "all", label: "全部语言" },
        { value: "zh", label: "中文" },
        { value: "zh-hk", label: "中文（香港）" },
        { value: "zh-tw", label: "中文（台灣）" },
        { value: "zh-cn", label: "中文（简体）" },
        { value: "en", label: "English" },
        { value: "ja", label: "日本語" },
        { value: "ko", label: "한국어" },
        { value: "es", label: "Español" },
        { value: "pt-br", label: "Português (Brasil)" },
        { value: "fr", label: "Français" },
        { value: "de", label: "Deutsch" },
        { value: "ru", label: "Русский" },
        { value: "id", label: "Bahasa Indonesia" },
        { value: "vi", label: "Tiếng Việt" },
        { value: "th", label: "ไทย" },
      ],
      default: "all",
    },
  };

  explore = [
    {
      title: "热门关注",
      type: "multiPageComicList",
      load: async (page) =>
        await comickFeed({ order_by: "user_follow_count", order_direction: "desc" }, page),
    },
    {
      title: "最新更新",
      type: "multiPageComicList",
      load: async (page) => await comickFeed({ order_by: "uploaded", order_direction: "desc" }, page),
    },
    {
      title: "最新收录",
      type: "multiPageComicList",
      load: async (page) => await comickFeed({ order_by: "created_at", order_direction: "desc" }, page),
    },
    {
      title: "评分最高",
      type: "multiPageComicList",
      load: async (page) => await comickFeed({ order_by: "rating", order_direction: "desc" }, page),
    },
  ];

  search = {
    optionList: [],
    load: async (keyword, options, page) => {
      const query = String(keyword || "").trim();
      if (!query) return { comics: [], maxPage: 1 };
      const result = await comickFeed(
        { q: query, order_by: "created_at", order_direction: "desc" },
        page
      );
      // ComicK 的关键字搜索在第 3 页会重复第 2 页，前两页（最多 100 条）有效。
      return { comics: result.comics, maxPage: Math.min(result.maxPage, 2) };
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
      const info = comickMetadata(meta, slug);
      const chosenLanguage = this.loadSetting("chaptersLang") || "all";
      const catalog = await comickLoadChapters(slug, chosenLanguage);
      const built = comickBuildChapters(catalog.items);
      return new ComicDetails({
        title: info.title,
        subtitle: info.subtitle,
        cover: info.cover,
        description: info.description,
        tags: info.tags,
        chapters: built.chapters,
        chaptersComplete: catalog.complete,
        chapterUpdateIds: built.chapterUpdateIds,
        updateTime: comickLatestTime(catalog.items),
        url: info.url,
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
      const tail = chapter !== "" ? parts[0] + "-chapter-" + chapter + "-" + parts[2] : parts[0];
      const payload = await comickRequest(
        "/api/comics/" + encodeURIComponent(slug) + "/" + encodeURIComponent(tail),
        null,
        false,
        "章节图片"
      );
      const images = payload && payload.chapter && payload.chapter.images;
      const urls = (Array.isArray(images) ? images : [])
        .map((image) => (typeof image === "string" ? image : image && image.url))
        .filter((url) => typeof url === "string" && url.length > 0);
      if (!urls.length) throw new Error("ComicK：本章没有图片");
      return { images: urls };
    },

    onImageLoad: (url) => {
      const config = {
        url: url,
        method: "GET",
        headers: COMICK_IMAGE_HEADERS,
      };
      config.onLoadFailed = () => ({
        url: url,
        method: "GET",
        headers: COMICK_IMAGE_HEADERS,
      });
      return config;
    },
  };
}
