# Third-party notices

- **Live2D Cubism Core** (`public/live2d/live2dcubismcore.min.js`) is © Live2D Inc., used under the
  Live2D Proprietary Software License Agreement. It may not be redistributed separately from this app.
- **Haru and Hiyori Momose sample models** (`public/models/haru/`, `public/models/hiyori/`) is © Live2D Inc., used under the
  Free Material License Agreement. Commercial release by organisations above the small-business
  threshold requires a Cubism SDK Release License.

## Open-source dependencies (audited 2026-12-06)

- **npm (app + proxy runtime):** all permissive: MIT, ISC, Apache-2.0, BSD-2/3-Clause, Unlicense.
  Includes Pixi.js (MIT) and pixi-live2d-display-lipsyncpatch (MIT).
- **Rust (desktop shell):** permissive (MIT / Apache-2.0 / BSD / Zlib / Unicode), except five crates under
  **MPL-2.0** pulled in by Tauri's HTML tooling: `cssparser`, `cssparser-macros`, `dtoa-short`,
  `option-ext`, `selectors`. MPL-2.0 is file-level copyleft: using them unmodified in a binary is fine;
  their source is available from crates.io. If you ever modify those files, publish the changed files.

No dependency is GPL/AGPL. The proprietary pieces are the Live2D Cubism Core and sample models above.
