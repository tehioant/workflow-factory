import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import svelteConfig from './desktop/svelte.config.js';
import nativeBoundary from './scripts/native-boundary.mjs';

export default defineConfig(
  {
    files: ['runtime/**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.nodeBuiltin },
  },
  {
    files: ['runtime/**/*.cjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['desktop/src/**/*.{js,ts,svelte}'],
    extends: [js.configs.recommended, ts.configs.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['desktop/src/**/*.svelte'],
    extends: [svelte.configs.recommended],
    languageOptions: { parserOptions: { parser: ts.parser, svelteConfig } },
    plugins: { local: { rules: { 'native-boundary': nativeBoundary } } },
    // Keying by identity changes when Svelte reuses children. Choose keys per list.
    rules: { 'svelte/require-each-key': 'off', 'local/native-boundary': 'error' },
  },
);
