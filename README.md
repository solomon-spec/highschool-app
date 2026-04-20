# highschool-app

This repository is now shaped as one shared studio app with tool modules inside it.

## Structure

```text
highschool-app/
├── app/
│   ├── api/tools/exam-editor/
│   ├── tools/exam-editor/
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   └── studio-shell.tsx
├── lib/
│   ├── storage/
│   └── tools/
├── modules/
│   └── exam-editor/
│       ├── components/
│       ├── lib/
│       └── index.ts
├── scripts/
│   ├── ethiobookreview/
│   └── kehulum/
└── storage/
    ├── assets/
    ├── books/
    ├── exam-editor/
    │   ├── config/
    │   └── exams/
    └── raw-exams/
```

## How it works

- `app/` is the shared Next.js shell and routing layer.
- `modules/` holds each tool as a self-contained feature module.
- `lib/tools/registry.ts` is where tools register themselves for the launcher UI.
- `scripts/` contains headless importers and scrapers.
- `storage/` keeps local runtime data, imported files, assets, and raw source material.

## Current tool

- `Exam Editor`: import, edit, view, and export entrance exam JSON from `/tools/exam-editor`.

## Run locally

```bash
npm install
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).
