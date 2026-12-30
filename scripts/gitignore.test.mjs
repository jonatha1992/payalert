import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const junction = 'tmppa_verfrontendnode_modules';

function git(...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

test('Git ignora la junction rota por nombre sin recorrer su destino', () => {
  const match = git('check-ignore', '-v', '--no-index', '--', junction);
  assert.equal(match.status, 0, match.stderr);
  assert.match(match.stdout, /^\.gitignore:\d+:\/tmppa_verfrontendnode_modules\t/m);

  const status = git('status', '--porcelain', '--untracked-files=all');
  assert.equal(status.status, 0, status.stderr);
  assert.ok(!status.stderr.includes(junction), status.stderr);
});
