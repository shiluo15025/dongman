/*
 * 新漫画源模板（不会被 index.json 加载）
 *
 * 使用方法：
 * 1. 复制本文件并改名为 mysite.js（文件名用英文小写）。
 * 2. 搜索替换 NewSite / newsite_comic / 示例站，改成自己的类名、唯一 key、名称。
 * 3. 把三个 API 地址和字段映射改成目标网站的真实接口。
 * 4. 把 url 里的文件名改成 mysite.js，并在 index.json 追加条目。
 * 5. 在 VeneraX 的漫画源页刷新来源库，再点「添加」。
 *
 * key 一旦发布就不要改，否则用户升级后会变成另一个源。
 */

const TEMPLATE_API = "https://example.com/api";

function templateJson(path, params) {
  let url = TEMPLATE_API + path;
  const parts = [];
  for (const key of Object.keys(params || {})) {
    if (params[key] !== undefined && params[key] !== null && params[key] !== "") {
      parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(params[key]));
    }
  }
  if (parts.length) url += "?" + parts.join("&");
  return fetch(url, { headers: { Accept: "application/json" } }).then((response) => {
    if (response.status < 200 || response.status >= 300) {
      throw new Error("示例站请求失败：HTTP " + response.status);
    }
    return response.json();
  });
}

class NewSiteSource extends ComicSource {
  name = "示例站";
  key = "newsite_comic";
  version = "1.0.0";
  minAppVersion = "1.16.0";
  url = "https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/mysite.js";

  // 可选：探索页。没有公开列表时可以删掉整个 explore 字段。
  explore = [
    {
      title: "最新",
      type: "multiPageComicList",
      load: async (page) => {
        const data = await templateJson("/comics", { page: page });
        return {
          comics: (data.items || []).map(
            (item) =>
              new Comic({
                id: String(item.id),
                title: item.title || "",
                cover: item.cover || "",
                description: item.description || "",
              })
          ),
          maxPage: data.maxPage || page,
        };
      },
    },
  ];

  search = {
    optionList: [],
    load: async (keyword, options, page) => {
      if (!String(keyword || "").trim()) return { comics: [], maxPage: 1 };
      const data = await templateJson("/search", { q: keyword, page: page });
      return {
        comics: (data.items || []).map(
          (item) =>
            new Comic({
              id: String(item.id),
              title: item.title || "",
              cover: item.cover || "",
              tags: item.tags || [],
              description: item.description || "",
            })
        ),
        maxPage: data.maxPage || page,
      };
    },
  };

  comic = {
    loadInfo: async (id) => {
      const data = await templateJson("/comic/" + encodeURIComponent(id), {});
      const chapters = new Map();
      for (const chapter of data.chapters || []) {
        chapters.set(String(chapter.id), chapter.title || "第 " + chapter.id + " 话");
      }
      return new ComicDetails({
        title: data.title || "",
        subtitle: data.subtitle || "",
        cover: data.cover || "",
        description: data.description || "",
        tags: { 作者: data.authors || [] },
        chapters: chapters.size ? new Map([["章节", chapters]]) : new Map(),
        url: data.url || "",
      });
    },

    loadEp: async (comicId, epId) => {
      const data = await templateJson(
        "/comic/" + encodeURIComponent(comicId) + "/chapter/" + encodeURIComponent(epId),
        {}
      );
      const images = (data.images || [])
        .map((image) => (typeof image === "string" ? image : image.url))
        .filter(Boolean);
      if (!images.length) throw new Error("本章没有可用图片");
      return { images: images };
    },
  };
}
