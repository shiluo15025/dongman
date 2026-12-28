class MangaDot extends ComicSource {
  name = "MangaDot";
  key = "mangadot_en";
  version = "1.0.0";
  minAppVersion = "1.16.0";
  // 把下面这一行改成这个 .js 文件实际部署后的 HTTPS 地址
  url = "https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/mangadot.js";

  // 探索页占位：mangadot 无公开的最新/热门列表 API
  explore = [
    {
      title: "Search",
      type: "default",
      load: async (page) => ({ comics: [], maxPage: 1 }),
    },
  ];

  // 搜索
  search = {
    optionList: [],
    load: async (keyword, options, page) => {
      const resp = await fetch(
        `https://mangadot.net/api/search?search=${encodeURIComponent(keyword)}`,
        { headers: { "Sec-Fetch-Site": "same-origin" } }
      );
      const data = await resp.json();
      // mangadot 返回 manga_list 数组，取第一个作为最佳匹配
      const list = data.manga_list || [];
      const comics = list.map(
        (item) =>
          new Comic({
            id: String(item.id),
            title: item.title || "",
            cover: item.cover_url || item.cover || "",
            description: item.description || "",
          })
      );
      return { comics, maxPage: 1 };
    },
  };

  // 漫画详情 + 章节列表
  comic = {
    loadInfo: async (id) => {
      const [infoResp, chapResp] = await Promise.all([
        fetch(`https://mangadot.net/api/manga/${id}`, {
          headers: { "Sec-Fetch-Site": "same-origin" },
        }),
        fetch(`https://mangadot.net/api/manga/${id}/chapters/list`, {
          headers: { "Sec-Fetch-Site": "same-origin" },
        }),
      ]);

      const info = await infoResp.json();
      const chaptersRaw = await chapResp.json();
      // chapters/list 返回的是顶层 JSON 数组
      const chaptersArr = Array.isArray(chaptersRaw) ? chaptersRaw : [];

      // 只保留 source === "user" 的章节（免令牌，可直接取图）
      const userChapters = chaptersArr.filter((ch) => ch.source === "user");

      const groupMap = new Map();
      userChapters.forEach((ch) => {
        const epId = `${ch.id}?source=user`;
        const label = `Ch.${ch.chapter_number}${
          ch.group_name ? " (" + ch.group_name + ")" : ""
        }`;
        groupMap.set(epId, label);
      });

      const chapters = new Map();
      if (groupMap.size > 0) {
        chapters.set("User Uploads", groupMap);
      }

      return new ComicDetails({
        id: String(id),
        title: info.title || "",
        subtitle: info.alt_title || "",
        cover: info.cover_url || info.cover || "",
        description: info.description || "",
        tags: info.tags || {},
        chapters,
        url: `https://mangadot.net/manga/${id}`,
      });
    },

    // 获取章节图片
    loadEp: async (comicId, epId) => {
      const [chapterId, sourceParam] = epId.split("?");
      const source =
        new URLSearchParams(sourceParam || "").get("source") || "official";

      // 官方章节需要 /api/token/generate 的 HMAC 签名流程，这里暂返回空
      if (source !== "user") {
        return { images: [] };
      }

      const resp = await fetch(
        `https://mangadot.net/api/uploads/${chapterId}/images`,
        { headers: { "Sec-Fetch-Site": "same-origin" } }
      );
      const data = await resp.json();
      const rawImages = data.images || [];

      // 图片路径是相对路径，需要拼接 https://mangadot.net
      const images = rawImages.map((img) =>
        img.startsWith("http") ? img : `https://mangadot.net${img}`
      );

      return { images };
    },
  };
}
