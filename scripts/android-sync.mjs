import { rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

execSync('npx cap sync android', { stdio: 'inherit' });

const publicDir = join(process.cwd(), 'android', 'app', 'src', 'main', 'assets', 'public');
try {
  for (const name of readdirSync(publicDir)) {
    if (name === 'sw.js' || name.startsWith('workbox-')) {
      rmSync(join(publicDir, name), { force: true });
    }
  }
  // Keep public/models/ (PP-OCRv5 Arabic ONNX + ORT WASM) bundled inside the APK
  // so automatic handwriting checking works offline from first launch with no download.
} catch {
  // Ignore if directory does not exist.
}
