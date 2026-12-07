// -----------------------------------------------------------------------------
// What survives a restart of the container, in /data (the only writable place
// of the sandbox): per car slot, the last values received, the last data point
// ABRP accepted and the outcome of the last send. No secret is stored here.
// -----------------------------------------------------------------------------

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const FILE = 'cars.json';

/**
 * @param {string|null} dir the data directory; null keeps everything in memory
 */
export function createStore(dir) {
  return {
    async load() {
      if (!dir) {
        return {};
      }
      try {
        const data = JSON.parse(await readFile(join(dir, FILE), 'utf8'));
        return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
      } catch {
        return {};
      }
    },
    async save(data) {
      if (!dir) {
        return;
      }
      await mkdir(dir, { recursive: true });
      const tmp = join(dir, `${FILE}.tmp`);
      await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
      await rename(tmp, join(dir, FILE));
    },
  };
}
