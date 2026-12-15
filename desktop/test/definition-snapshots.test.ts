import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommands } from '../src/lib/commands.ts';
import { editGraph, saveEditor } from '../src/lib/editor.ts';
import { capturedOrder } from '../src/lib/run-presentation.ts';
import type { Definition, RunDetail } from '../src/lib/transport.ts';

const first = {
  id: 'a',
  name: 'Research',
  prompt: 'Find examples',
  position: { x: 0, y: 0 },
  configurationId: null,
};
const second = {
  ...first,
  id: 'b',
  name: 'Summary',
  prompt: 'Summarize',
  position: { x: 200, y: 0 },
};
const definition: Definition = {
  schemaVersion: 1,
  id: 'workflow',
  name: 'Research',
  isolation: 'perRun',
  blocks: [second, first],
  connections: [{ source: 'a', target: 'b' }],
  inputs: [],
};

test('editing a prompt changes only the selected block and preserves the saved revision', () => {
  const state = {
    working: structuredClone(definition),
    revision: 7,
    dirty: false,
    error: 'Prior error',
  };
  const edited = editGraph(state, { type: 'update', id: 'b', patch: { prompt: 'Compare' } });
  assert.deepEqual(edited, {
    working: { ...definition, blocks: [{ ...second, prompt: 'Compare' }, first] },
    revision: 7,
    dirty: true,
    error: '',
  });
  assert.deepEqual(state.working, definition);
});

test('save adopts the definition returned by the host rather than the submitted draft', async () => {
  const draft = { ...definition, name: '  Research  ' };
  const commands = createCommands(async <T>(command: string, args?: Record<string, unknown>) => {
    assert.equal(command, 'save_definition');
    assert.deepEqual(args, { request: { definition: draft, expectedRevision: 7 } });
    return { definition, revision: 8 } as T;
  });
  const saved = await saveEditor(
    { working: draft, revision: 7, dirty: true, error: 'Prior error' },
    commands,
  );
  assert.deepEqual(saved, { working: definition, revision: 8, dirty: false, error: '' });
});

test('retained Run order follows captured connections without reordering the snapshot', () => {
  const run: RunDetail = {
    id: 'retained',
    definitionId: definition.id,
    definition: { definition: structuredClone(definition), revision: 4 },
    executionKind: 'codex',
    state: 'succeeded',
    cleanupPending: false,
    inputs: { values: {}, prompts: {} },
    imageId: 'image',
    diagnostic: '',
    finalResponse: 'Complete',
    legacy: false,
    legacyConfiguration: null,
    blocks: [],
  };
  assert.deepEqual(capturedOrder(run), { blocks: [first, second], sequential: true });
  assert.deepEqual(run.definition.definition, definition);
  const disconnected = { ...definition, connections: [] };
  assert.deepEqual(
    capturedOrder({ ...run, definition: { definition: disconnected, revision: 4 } }),
    {
      blocks: [second, first],
      sequential: false,
    },
  );
});
