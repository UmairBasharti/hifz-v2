// Serves the built juz packs (packages/quran-data/packs/) to a tester phone over the USB cable, read-only:
//   pnpm --filter @hifzai/quran-data serve-packs     then, once per connection: adb reverse tcp:8085 tcp:8085
// The phone's localhost:8085 then reaches this laptop. The app checks every file against the SHA-256 it carries, so
// this server is only a transport (MUSHAF_DATA §8.2). Release builds download from our https server instead.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { PACKS_DIR } from './build-app-data.ts';

const PORT = 8085;
const CONTENT_TYPES: Record<string, string> = { '.json': 'application/json', '.ttf': 'font/ttf' };

// Starts the server and prints what to run on the phone side
function main(): void {
  if (!fs.existsSync(PACKS_DIR)) throw new Error(`No packs in ${PACKS_DIR}. Run: pnpm --filter @hifzai/quran-data build-app-data`);
  const server = http.createServer((request, response) => serveFile(request.url ?? '/', response));
  server.listen(PORT, () => {
    console.log(`Serving ${path.relative(process.cwd(), PACKS_DIR)} on http://localhost:${PORT}`);
    console.log(`On the phone side, once per USB connection: adb reverse tcp:${PORT} tcp:${PORT}`);
  });
}

// Sends one file from the packs folder, or 404 for anything outside it or missing
function serveFile(url: string, response: http.ServerResponse): void {
  const relative = decodeURIComponent(url.split('?')[0] ?? '/').replace(/^\/+/, '');
  const filePath = path.resolve(PACKS_DIR, relative);
  const inside = filePath.startsWith(PACKS_DIR + path.sep);
  if (!inside || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    response.writeHead(404, { 'content-type': 'text/plain' }).end(`Not found: /${relative}`);
    console.log(`404 /${relative}`);
    return;
  }
  response.writeHead(200, { 'content-type': CONTENT_TYPES[path.extname(filePath)] ?? 'application/octet-stream', 'content-length': fs.statSync(filePath).size });
  fs.createReadStream(filePath).pipe(response);
  console.log(`200 /${relative}`);
}

try {
  main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
