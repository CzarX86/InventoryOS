import { spawnSync } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';

type SecretClient = {
  list: () => Set<string>;
  access: (name: string) => Buffer;
  set: (name: string, value: string) => void;
};

export function syncRuntimeSecrets(values: Record<string, string>, client: SecretClient) {
  const entries = Object.entries(values);
  if (entries.some(([, value]) => !value)) throw new Error('A required runtime secret is empty.');

  const existing = client.list();
  // Read every existing value before writing anything. Failed reads must never trigger rotation.
  const changes = entries.map(([name, value]) => {
    if (!existing.has(name)) return { name, value, action: 'created' as const };
    const current = client.access(name);
    const desired = Buffer.from(value);
    const equal = current.length === desired.length && timingSafeEqual(current, desired);
    return { name, value, action: equal ? 'unchanged' as const : 'updated' as const };
  });

  for (const change of changes) {
    if (change.action !== 'unchanged') client.set(change.name, change.value);
  }
  return changes.map(({ name, action }) => ({ name, action }));
}

function command(program: string, args: string[], input?: string): Buffer {
  const result = spawnSync(program, args, {
    input,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  // Never print subprocess output, which can contain secret values.
  if (result.error || result.status !== 0) throw new Error('Runtime secret operation failed: ' + program);
  return result.stdout;
}

if (require.main === module) {
  try {
    const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    if (!project || !/^[a-z][a-z0-9-]+[a-z0-9]$/.test(project)) {
      throw new Error('A valid Firebase project ID is required.');
    }
    const names = ['PLATFORM_OWNER_EMAIL', 'PLATFORM_ADMIN_EMAIL', 'PLATFORM_WORKSPACE_ID', 'GEMINI_API_KEY'];
    const values = Object.fromEntries(names.map(name => [
      name, process.env[name === 'GEMINI_API_KEY' ? 'NEXT_PUBLIC_GEMINI_API_KEY' : name] || '',
    ]));
    const results = syncRuntimeSecrets(values, {
      list: () => {
        const data = JSON.parse(command('gcloud', ['secrets', 'list', '--project', project, '--format=json', '--quiet']).toString());
        return new Set<string>(data.map((secret: { name: string }) => secret.name.split('/').pop()!));
      },
      access: name => command('gcloud', ['secrets', 'versions', 'access', 'latest', '--secret', name, '--project', project, '--quiet']),
      set: (name, value) => {
        command('firebase', ['functions:secrets:set', name, '--project', project, '--data-file', '-', '--non-interactive'], value);
      },
    });
    for (const result of results) console.log(result.name + ': ' + result.action);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Runtime secret synchronization failed.');
    process.exitCode = 1;
  }
}
