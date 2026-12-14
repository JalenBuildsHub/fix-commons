#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { diagnose } from '../diagnose.mjs';
import { recipes } from '../recipes.mjs';

const limit = 64 * 1024;
let input = '';
try {
  if (process.argv.length > 3) throw new Error('Pass one file path, or provide text on standard input.');
  if (process.argv[2]) {
    const { stat } = await import('node:fs/promises');
    const info = await stat(process.argv[2]);
    if (!info.isFile() || info.size > limit) throw new Error('Input must be a regular file of at most 64 KiB.');
    input = await readFile(process.argv[2], 'utf8');
  } else {
    let bytes = 0;
    const chunks = [];
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > limit) throw new Error('Input exceeds 64 KiB.');
      chunks.push(chunk);
    }
    input = Buffer.concat(chunks).toString('utf8');
  }
  if (Buffer.byteLength(input) > limit) throw new Error('Input exceeds 64 KiB.');
  if (!input.trim()) throw new Error('Provide a non-empty error message.');
  const results = diagnose(input).map(match => ({
    ...match,
    title: recipes.find(recipe => recipe.id === match.recipeId)?.title,
    url: `https://fixes.nymrel.com/fixes/${match.recipeId}/`
  }));
  process.stdout.write(JSON.stringify({ version: '0.1.0', matched: results.length > 0, results }, null, 2) + '\n');
  process.exitCode = results.length ? 0 : 2;
} catch (error) {
  process.stderr.write(`Fix Commons: ${error.code ? 'Could not read the input file.' : error.message}\n`);
  process.exitCode = 1;
}

