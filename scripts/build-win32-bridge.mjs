import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcFile = path.join(rootDir, 'src', 'desktop', 'win32-bridge.cs');
const outDir = path.join(rootDir, 'dist-desktop');
const outFile = path.join(outDir, 'win32-bridge.exe');

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
];
const csc = cscCandidates.find((p) => fs.existsSync(p));
if (!csc) {
  console.error('Could not find Windows C# compiler (csc.exe).');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
execFileSync(
  csc,
  ['/nologo', '/optimize', '/target:exe', '/platform:anycpu', `/out:${outFile}`, srcFile],
  { stdio: 'inherit' },
);
console.log(`Built Win32 bridge: ${outFile}`);
