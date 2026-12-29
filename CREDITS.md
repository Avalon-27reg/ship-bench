# Credits & Third-Party Notices

`ShipBench` (`ship-bench`, `https://github.com/Avalon-27reg/ship-bench`) is released under the **MIT License** (Copyright (c) 2026 Avalon).

ShipBench uses and distributes permissive open-source components and font assets under their respective licenses (`MIT`, `Apache-2.0`, `SIL OFL 1.1`), listed below.

---

## 1. Core Benchmark & Evaluation Harness (MIT)

- **ShipBench Core (`Avalon-27reg/ship-bench`)** - `MIT`, Copyright (c) 2026 Avalon.
  - Two-tier TypeScript coding agent benchmark (Level 1 CRM lead normalization/deduplication/pagination and Level 2 monthly call-center report aggregation, XSS-safe offline HTML rendering, and contradiction resolution), unbiased `pass@k` evaluator, anti-cheat workspace isolator, and visual Before vs After scorecard generator.
- **ShipSense Mechanical Guards (`Avalon-27reg/shipsense`)** - `MIT`, Copyright (c) 2026 Avalon.
  - `scripts/oss-hygiene-check.mjs` staged and full-history secret, path, and license scanner.
- **`addyosmani/agent-skills` (v0.6.13)** - `MIT`, Copyright (c) 2025 Addy Osmani (`https://github.com/addyosmani/agent-skills`).
  - Reference design for `scripts/floor-guard.mjs`, extended in ShipSense with `--self-check`, rename-safe git diffing, multi-language stub/config checks, and token masking.

---

## 2. Runtime Browser Dependency (Apache-2.0)

- **Microsoft Playwright (`playwright@1.65.2`)** - `Apache License, Version 2.0`, Copyright Microsoft Corporation (`https://github.com/microsoft/playwright`).
  - Used for offline Chromium verification (`viewport: 1280x800`, `offline: true`) of Level 2 HTML reports and rendering visual `compare.png` scorecards.

---

## 3. Bundled Fonts (SIL Open Font License 1.1)

- **Montserrat Variable Font (`assets/fonts/montserrat-latin-wght.woff2`, `assets/fonts/montserrat-cyrillic-wght.woff2`)** - `SIL Open Font License, Version 1.1`, Copyright 2024 The Montserrat Project Authors (`https://github.com/JulietaUla/Montserrat`).
  - Embedded offline as `data:font/woff2;base64,...` inside generated `compare.html` scorecards so English and Russian typography renders identically on headless machines without internet access.
  - The full license text is preserved in [`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt).
