# Frontend size check

After the locked installs, run `npm run build` at the root, then `node scripts/bundle-budget.mjs`. The required Ubuntu job uses the assets already built by source verification. There is no second build for this check, no desktop launch and no change to the development startup path.

At `5dee7af` with Node 24.22.3 and npm 11.19.1, the Vite production output was 319,247 JavaScript bytes plus 50,354 CSS bytes (369,601 total). Count all `.js`, `.mjs`, `.cjs` and `.css` files recursively in `desktop/dist`, uncompressed, including split chunks. The HTML entry is required but excluded, as are fonts, maps, images and native files. This is not a measure of installed size, memory or startup speed.

[Ubuntu #64](https://github.com/tehioant/workflow-factory/actions/runs/49109394035), [#71](https://github.com/tehioant/workflow-factory/actions/runs/49393815761) and [main](https://github.com/tehioant/workflow-factory/actions/runs/49403336243) emitted the same asset hashes. The preceding [#62](https://github.com/tehioant/workflow-factory/actions/runs/48969582865) reported 318.91 rather than 319.24 decimal kB of JS. Rounding the baseline up to the next decimal kB leaves 399 bytes, enough for a change of that observed size. This is a review threshold, not a performance target.

For intentional growth, include before/after bytes from matching pinned builds and explain the change in the PR. Review changes to the limit or baseline in `scripts/bundle-budget.mjs` alongside this note. Never regenerate them during a build.
