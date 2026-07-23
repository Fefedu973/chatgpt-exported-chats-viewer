# ChatGPT Exported Chats Viewer

A local-first web app for exploring a ChatGPT data export without uploading the archive to a server.

**Live app:** [fefedu973.github.io/chatgpt-exported-chats-viewer](https://fefedu973.github.io/chatgpt-exported-chats-viewer/)

## Features

- Import either a complete ChatGPT export ZIP or a standalone `conversations.json`.
- Keep conversations, indexes, and extracted assets in the browser with IndexedDB.
- Browse the active conversation as chat, a full branch tree, or raw JSON.
- Navigate branches with a compact Git-style message graph.
- Search across messages and filter conversations by model, date, metadata, and size.
- Inspect activity, model usage, message volume, and other aggregate analytics.
- Render Markdown, code, tables, math, citations, images, audio, and supported attachments.
- Optionally collapse intermediate reasoning, tool, and other agentic messages.
- Export an individual conversation to Markdown, HTML, or JSON.

## Privacy

The app has no backend and makes no network requests from application code. Imported content stays in the current browser profile. Clearing the site's storage removes its IndexedDB data and extracted assets.

Treat generated HTML or Markdown exports as sensitive if the original conversation contains private information.

## Run locally

Requirements:

- Bun 1.2+ or a current Node.js release
- A modern browser with IndexedDB and Web Worker support

```bash
bun install
bun run dev
```

The development server prints its local URL, usually `http://localhost:5173`.

Production validation:

```bash
bun run lint
bun run build
bun run preview
```

`npm install` and the equivalent `npm run ...` commands can also be used, although `bun.lock` is the committed lockfile.

## Importing data

Download an official ChatGPT data export, then drop the ZIP directly into the app. The complete ZIP is preferred because it can include images and audio assets. A standalone `conversations.json` works for text-only browsing.

Large JSON parsing runs in a Web Worker so the interface can report progress without blocking the main thread.

## Architecture

```text
src/
├── components/       UI, import flow, chat/tree/graph views, analytics
├── lib/
│   ├── database.ts   IndexedDB storage and search index
│   ├── assetStore.ts Imported ZIP assets
│   ├── treeBuilder.ts
│   └── exportUtils.ts
└── types/chatgpt.ts  Supported export schema
```

The project uses React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Dexie, React Flow, Recharts, and KaTeX.

## Project status

This is an early public release. Export formats evolve and some uncommon message or attachment types may still need dedicated rendering. See [ROADMAP.md](ROADMAP.md) for the current cleanup and compatibility priorities.

## License

[MIT](LICENSE)
