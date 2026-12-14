
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.next',
  'coverage',
]);

const INCLUDED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.css',
  '.html',
  '.json',
]);

const IGNORED_FILES = new Set([
  'package-lock.json',
  'bun.lock',
]);

const PATTERNS = [
  { label: 'Indian Rupee symbol', regex: /₹/ },
  { label: 'INR currency code', regex: /\bINR\b/i },
  { label: 'Indian locale', regex: /\ben-IN\b/i },
  { label: 'Old currency formatter', regex: /\bformatINR\b/i },
  { label: 'UPI payment reference', regex: /\bUPI\b/i },
  { label: 'Paytm reference', regex: /\bPaytm\b/i },
  { label: 'IMPS payment reference', regex: /\bIMPS\b/i },
  { label: 'NEFT payment reference', regex: /\bNEFT\b/i },
  { label: 'PhonePe reference', regex: /\bPhonePe\b/i },
  { label: 'GPay reference', regex: /\bGPay\b/i },
  { label: 'India-specific wording', regex: /\bIndian\b|\bIndia\b/i },
];

function scanDirectory(directory, results = []) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        scanDirectory(fullPath, results);
      }

      continue;
    }

    if (!entry.isFile()) continue;
    if (IGNORED_FILES.has(entry.name)) continue;
    if (path.relative(ROOT, fullPath) === path.join('scripts', 'audit-localization.js')) continue;

    const extension = path.extname(entry.name).toLowerCase();

    if (!INCLUDED_EXTENSIONS.has(extension)) continue;

    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, index) => {
      const matches = PATTERNS
        .filter(pattern => pattern.regex.test(line))
        .map(pattern => pattern.label);

      if (matches.length > 0) {
        results.push({
          file: path.relative(ROOT, fullPath),
          line: index + 1,
          matches,
          content: line.trim(),
        });
      }
    });
  }

  return results;
}

console.log('\n=== KES LOCALIZATION AUDIT ===\n');

const results = scanDirectory(ROOT);

if (results.length === 0) {
  console.log('No matching localization references found.');
} else {
  for (const result of results) {
    console.log(`${result.file}:${result.line}`);
    console.log(`  Match: ${result.matches.join(', ')}`);
    console.log(`  Text:  ${result.content}\n`);
  }
}

console.log('--------------------------------');
console.log(`Total matching lines: ${results.length}`);
console.log('Audit completed. No files were modified.\n');
