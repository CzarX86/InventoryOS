/** @jest-environment node */
import { syncRuntimeSecrets } from './sync-runtime-secrets';

function makeClient(existing: Record<string, string>) {
  return {
    list: jest.fn(() => new Set(Object.keys(existing))),
    access: jest.fn((name: string) => Buffer.from(existing[name])),
    set: jest.fn(),
  };
}

test('unchanged values never create versions, including exact whitespace', () => {
  const client = makeClient({ A: 'value\n' });
  expect(syncRuntimeSecrets({ A: 'value\n' }, client)).toEqual([{ name: 'A', action: 'unchanged' }]);
  expect(client.set).not.toHaveBeenCalled();
});

test('creates missing secrets and rotates changed values only', () => {
  const client = makeClient({ A: 'old', B: 'same' });
  expect(syncRuntimeSecrets({ A: 'new', B: 'same', C: 'first' }, client)).toEqual([
    { name: 'A', action: 'updated' },
    { name: 'B', action: 'unchanged' },
    { name: 'C', action: 'created' },
  ]);
  expect(client.set.mock.calls).toEqual([['A', 'new'], ['C', 'first']]);
});

test('fails before writing when a value is missing or a read fails', () => {
  const client = makeClient({ A: 'old', B: 'existing' });
  expect(() => syncRuntimeSecrets({ A: 'new', B: '' }, client)).toThrow();
  client.access.mockImplementationOnce(() => Buffer.from('old')).mockImplementationOnce(() => { throw new Error('denied'); });
  expect(() => syncRuntimeSecrets({ A: 'new', B: 'new' }, client)).toThrow();
  expect(client.set).not.toHaveBeenCalled();
});
