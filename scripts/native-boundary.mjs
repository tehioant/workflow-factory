import { resolve } from 'node:path';

const api = '@tauri-apps/api';
const core = '@tauri-apps/api/core';
const modules = new Set([api, `${api}/index`, core]);
const wiring = new Map([
  [
    resolve(import.meta.dirname, '../desktop/src/App.svelte'),
    ['./lib/commands.ts', 'createCommands'],
  ],
  [
    resolve(import.meta.dirname, '../desktop/src/lib/SignIn.svelte'),
    ['./signin.ts', 'signInCommands'],
  ],
]);

export default {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const [adapter, factory] = wiring.get(context.filename) ?? [];
    const callees = new Set();
    const invokes = [];
    const message = 'Use the command adapter instead of accessing Tauri invoke in a view.';

    return {
      ImportExpression(node) {
        if (modules.has(node.source.value)) context.report({ node, message });
      },
      ImportDeclaration(node) {
        const source = node.source.value;
        if (source !== adapter && !modules.has(source)) return;
        for (const spec of node.specifiers) {
          const name = spec.imported?.name ?? spec.imported?.value;
          const [binding] = context.sourceCode.getDeclaredVariables(spec);
          for (const { identifier } of binding.references) {
            if (source === adapter && name === factory) callees.add(identifier);
            else if (source === core && name === 'invoke') invokes.push(identifier);
            else if (source !== adapter && (!name || name === 'core')) {
              context.report({ node: identifier, message });
            }
          }
        }
      },
      // Match resolved references after both imports, regardless of order or local aliases.
      'Program:exit'() {
        for (const node of invokes) {
          const call = node.parent;
          if (
            call.type === 'CallExpression' &&
            callees.has(call.callee) &&
            call.arguments.length === 1 &&
            call.arguments[0] === node
          )
            continue;
          context.report({ node, message });
        }
      },
    };
  },
};
