# dongman：VeneraX 漫画源

## 文件

| 文件 | 说明 |
| --- | --- |
| `themanga.js` | themanga.net：搜索、探索、详情、看图 |
| `comick.js` | comick.art：搜索、探索、详情、看图 |
| `mangadot.js` | 原有 MangaDot 源，未改动 |
| `index.json` | 来源库清单，控制启用哪些源 |
| `_template.js` | 以后加新站用的简单模板，不会被加载 |

**koz.moe 暂时没有做成可读的源。** 它的卷/话和图片都要求登录，在线阅读器 KOOBONE 实际是把 EPUB 下载到浏览器后在前端解包，没有公开的逐页图片网址；VeneraX 的 JS 源只能给图片加载器传网址，没法直接显示 JS 从 EPUB 里解出的图片。硬写一个只会变成能打开但不能看的空壳，所以没有放进 `index.json`。在 VeneraX 里看这个站，请用登录后的 KOOBONE。

## 安装

1. 把本目录文件上传到 `https://github.com/shiluo15025/dongman` 的根目录（`main` 分支）。
2. VeneraX：**设置 → 浏览与过滤 → 漫画源 → 添加漫画源**。
3. 粘贴：`https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/index.json`
4. 点勾，打开来源库，给 **TheManga**、**ComicK** 点「添加」。

也可以直接粘贴单个 JS：

- `https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/themanga.js`
- `https://cdn.jsdelivr.net/gh/shiluo15025/dongman@main/comick.js`

刚上传看不到时，用 GitHub 原始地址：

- `https://raw.githubusercontent.com/shiluo15025/dongman/main/index.json`

或打开 `https://purge.jsdelivr.net/gh/shiluo15025/dongman@main/index.json` 清一下 jsDelivr 缓存。

## 增 / 删站点

**只改 `index.json`，不用构建。**

减少：删掉对应的一整段 `{ ... }`，提交。已经装进 VeneraX 的源，还要在应用的漫画源列表里单独删掉。

增加：把新 JS 放到仓库根目录，在 `index.json` 追加一段，例如：

```json
{
  "name": "Example",
  "fileName": "example.js",
  "key": "example_site",
  "version": "1.0.0",
  "description": "说明文字"
}
```

`name`、`fileName`、`key`、`version` 要和 JS 里写的一致；`key` 只能用英文字母、数字、下划线，不能和别的源重复。

### 用 GitHub 网页加新站

1. 打开仓库里的 `_template.js`，复制全部内容。
2. 仓库首页点 **Add file → Create new file**，文件名写 `example.js`，粘贴。
3. 改类名、`name`、`key`、`version`、`url`（文件名改成 `example.js`），再改接口地址和字段。
4. **Commit changes**。
5. 编辑 `index.json`，按上面的例子追加一段，再 Commit。
6. 回 VeneraX 刷新来源库，点新源的「添加」。

修改已有源时，把 JS 里的 `version` 和 `index.json` 里的 `version` 一起加一，例如 `1.0.0` → `1.0.1`。不要改已经发布的 `key`。

## 说明

- 为了保持简单，两个源都只取第一页列表/目录，不做全量翻页。ComicK 详情最多取第一页目录（60 条，按最新更新排序），搜索和探索各取第一页（最多 50 条）。TheManga 详情会一次返回站点给的全部章节。
- TheManga 的图片 CDN 在验证环境对本机 IP 弹了 Cloudflare 验证，所以图片网址能生成、但没有在命令行里真正下载到图片；应用里若出现验证提示，按提示完成或换网络重试。
- ComicK 已验证搜索、详情和图片地址，抽测图片可直接下载（WebP）。
- 遇到站点改版，需要改对应 JS 里的接口地址或字段映射。
