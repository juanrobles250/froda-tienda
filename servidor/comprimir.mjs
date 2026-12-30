// Deja comprimidos los archivos fijos, una sola vez y con la mejor compresión.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
for (const f of readdirSync('build/client', { recursive: true, withFileTypes: true })) {
  if (!f.isFile() || !/\.(js|css|svg|webmanifest)$/.test(f.name)) continue;
  const ruta = join(f.parentPath, f.name); const crudo = readFileSync(ruta);
  writeFileSync(`${ruta}.br`, brotliCompressSync(crudo, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })); writeFileSync(`${ruta}.gz`, gzipSync(crudo, { level: 9 }));
}
