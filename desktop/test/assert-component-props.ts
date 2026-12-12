import assert from 'node:assert/strict';
import { parse, type AST } from 'svelte/compiler';

function* markupNodes(node: unknown): Generator<AST.Component | AST.IfBlock> {
  if (!node || typeof node !== 'object') return;
  if ('type' in node && (node.type === 'Component' || node.type === 'IfBlock')) {
    yield node as AST.Component | AST.IfBlock;
  }
  for (const child of Object.values(node)) yield* markupNodes(child);
}

export function assertComponentProps(
  source: string,
  name: string,
  expected: Record<string, string>,
  within?: (condition: AST.IfBlock['test']) => boolean,
) {
  let fragment = parse(source, { modern: true }).fragment;
  if (within) {
    const branch = [...markupNodes(fragment)].find(
      (node): node is AST.IfBlock => node.type === 'IfBlock' && within(node.test),
    );
    if (!branch) assert.fail(`Expected an enclosing branch for ${name}`);
    fragment = branch.consequent;
  }
  const components = [...markupNodes(fragment)].filter(
    (node): node is AST.Component => node.type === 'Component' && node.name === name,
  );
  assert.equal(components.length, 1, `Expected one ${name} component`);
  for (const [prop, binding] of Object.entries(expected)) {
    const attribute = components[0].attributes.find(
      (entry) => entry.type === 'Attribute' && entry.name === prop,
    );
    const value = attribute?.type === 'Attribute' ? attribute.value : undefined;
    const tag = Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (!tag || Array.isArray(tag) || tag === true || tag.type !== 'ExpressionTag') {
      assert.fail(`${name}.${prop} needs an expression`);
    }
    const text = source.slice(tag.start, tag.end);
    const actual = text.startsWith('{') ? text.slice(1, -1).trim() : text;
    assert.equal(actual, binding, `${name}.${prop}`);
  }
}
