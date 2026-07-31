#!/usr/bin/env node
/**
 * Lint for Result-style error handling patterns
 * 
 * attempt() is banned in critical paths. Use try/catch instead.
 * 
 * Allowed: cache/network degradation, optional dependencies, partial retrieval,
 *          non-critical enrichment, user-input validation
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Script is in scripts/lint/, so go up 2 levels to get to project root
const __filename = fileURLToPath(import.meta.url);
const root = join(__filename, '../../..');

// Files where attempt() is banned
const BANNED_PATTERNS = [
  { pattern: /src[\\/]app\.ts/, reason: 'boot path' },
  { pattern: /src[\\/]auth[\\/]/, reason: 'auth internals' },
  { pattern: /src[\\/]db[\\/]/, reason: 'migrations/infra' },
  { pattern: /src[\\/]observability[\\/]event-buffer\.ts/, reason: 'infra internals' },
  { pattern: /src[\\/]review[\\/]orchestrator\.ts/, reason: 'transactional orchestration' },
  { pattern: /src[\\/]review[\\/]pipeline\.ts/, reason: 'transactional orchestration' },
  { pattern: /src[\\/]utils[\\/]circuit-breaker\.ts/, reason: 'concurrency primitive' },
  { pattern: /src[\\/]utils[\\/]semaphore\.ts/, reason: 'concurrency primitive' },
  { pattern: /src[\\/]queue[\\/]workers\.ts/, reason: 'job orchestration' },
];

// Allowed patterns - files that can use attempt() for Result-style handling
const ALLOWED_PATTERNS = [
  /src[\\/]memory[\\/]/,
  /src[\\/]review[\\/]reviewer\.ts/,
  /src[\\/]cli[\\/]rules.*\.ts/,
  /src[\\/]review[\\/]prompts[\\/]/,
];

function isBanned(filePath) {
  const rel = relative(root, filePath).replace(/\\/g, '/');
  return BANNED_PATTERNS.some(({ pattern }) => pattern.test(rel));
}

function isAllowed(filePath) {
  const rel = relative(root, filePath).replace(/\\/g, '/');
  return ALLOWED_PATTERNS.some(pattern => pattern.test(rel));
}

function findAttemptInFile(filePath, content) {
  const lines = content.split('\n');
  const violations = [];

  // Match: [error, data] = await attempt(...) or [error] = await attempt(...)
  const attemptPattern = /\[\s*(?:error|\w+Error|\w+)\s*(?:,\s*(?:\w+|null|undefined))?\s*\]\s*=\s*(?:await\s+)?attempt\s*\(/;

  lines.forEach((line, idx) => {
    if (line.match(attemptPattern)) {
      violations.push({ line: idx + 1, code: line.trim() });
    }
  });

  return violations;
}

function lintDir(dir) {
  const violations = [];
  
  function walk(dir) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules' && entry.name !== 'dist') {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        const content = readFileSync(fullPath, 'utf-8');
        
        // Skip if allowed
        if (isAllowed(fullPath)) continue;
        
        // Flag if banned and contains attempt
        const found = findAttemptInFile(fullPath, content);
        if (found.length > 0 && isBanned(fullPath)) {
          violations.push({ file: fullPath, violations: found });
        }
      }
    }
  }
  
  walk(dir);
  return violations;
}

const srcDir = join(root, 'src');
const violations = lintDir(srcDir);

if (violations.length > 0) {
  console.log('\n❌ attempt() is banned in critical paths:\n');
  
  for (const { file, violations: v } of violations) {
    console.log(`📁 ${file}`);
    for (const { line, code } of v) {
      console.log(`   Line ${line}: ${code.slice(0, 80)}${code.length > 80 ? '...' : ''}`);
    }
    console.log('');
  }
  
  console.log('Use try/catch with throw in critical paths.');
  console.log('attempt() is only allowed for: cache/network, optional deps, partial retrieval, non-critical enrichment, user input validation.');
  process.exit(1);
} else {
  console.log('✅ No attempt() violations in critical paths');
  process.exit(0);
}