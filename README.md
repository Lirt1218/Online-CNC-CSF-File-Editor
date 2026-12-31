# Online C&C CSF File Editor / 在线 CSF 字符串编辑器

A browser-based editor for Command & Conquer string tables, with a focus on Red Alert 2 and Yuri's Revenge localization workflows.

## Features

- Import binary `.csf` files and JSON data; create new string tables.
- Browse strings in categorized or flat views.
- Search label names and values; filter modified strings and additional values.
- Edit label names, text and optional extra values; add or delete entries.
- Undo/redo, CSF and JSON export, and a Chinese/English interface.
- Read and write the string-table format with the TypeScript parser in `src/utils/csf.ts`.

Work on copies of game files and test exported files in your own game or mod. Compatibility with every C&C title or third-party CSF variant has not been established.

## Run locally

With Node.js and npm installed:

```sh
npm install
npm run dev
```

Open the URL displayed by Vite. Build with `npm run build`; type-check with `npm run lint`.

---

## 中文

面向《命令与征服》系列（尤其红色警戒 2 与尤里的复仇）的浏览器端 CSF 字符串表编辑工具，适用于本地化及 Mod 文本整理。

- 导入二进制 CSF、JSON 或新建字符串表。
- 分类/平铺浏览，按标签名、内容搜索，筛选已修改条目和附加值。
- 编辑文字、标签、附加值，新增或删除条目。
- 支持撤销重做、CSF/JSON 导出和中英双语界面。
- TypeScript 解析与编译逻辑位于 `src/utils/csf.ts`。

请保留原文件备份，并在自己的游戏或 Mod 中验证导出结果。尚未保证所有游戏版本和 CSF 变体均兼容。

本地运行方法见上方。原有说明保留在 [DONTREADME.md](DONTREADME.md)。项目目前尚无单独的开源许可证。
