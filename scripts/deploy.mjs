import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pluginSrc = path.join(rootDir, 'plugin');
const distSrc = path.join(rootDir, 'dist');
const targetDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'prompt-lens');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const serverFile = path.join(distSrc, 'server.cjs');
const appFile = path.join(distSrc, 'app.html');
if (!fs.existsSync(serverFile) || !fs.existsSync(appFile)) {
  console.error('Missing build artifacts in dist/. Run `npm run build` first.');
  process.exit(1);
}

copyDir(pluginSrc, targetDir);
fs.mkdirSync(path.join(targetDir, 'dist'), { recursive: true });
fs.copyFileSync(serverFile, path.join(targetDir, 'dist', 'server.cjs'));
fs.copyFileSync(appFile, path.join(targetDir, 'dist', 'app.html'));

console.log(`Deployed prompt-lens plugin to: ${targetDir}`);
