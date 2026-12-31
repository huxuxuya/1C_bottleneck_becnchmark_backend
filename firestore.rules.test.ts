import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

test('firestore.rules enforces default-deny catch-all and rules_version 2', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules requires email_verified == true in isAdmin (blocks email spoofing)', () => {
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
});

test('firestore.rules enforces strict key allowlists and affectedKeys on updates', () => {
  assert.match(rulesText, /data\.keys\(\)\.hasAll\(/);
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(/);
  assert.match(
    rulesText,
    /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['status', 'approved_at', 'approved_by', 'rejection_reason'\]\)/
  );
});

test('firestore.rules enforces query-side approval filtering on list and Master Gate on payload_chunks', () => {
  assert.match(rulesText, /allow list: if resource\.data\.status == 'approved' \|\| isAdmin\(\);/);
  assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/benchmark_runs\/\$\(runId\)\)/);
  assert.match(rulesText, /incoming\(\)\.created_at == request\.time/);
});

test('firestore.rules never calls incoming() inside allow delete blocks', () => {
  const deleteLines = rulesText
    .split('\n')
    .filter((line) => line.includes('allow delete'));
  assert.ok(deleteLines.length >= 2);
  for (const line of deleteLines) {
    assert.equal(line.includes('incoming('), false, `Found incoming() in delete rule: ${line}`);
  }
});

test('firestore.rules enforces 10 MB limit, gzip+base64 encoding, Master Gate on /analysis, and admin-only delete', () => {
  assert.match(rulesText, /payload_bytes <= 10485760/);
  assert.match(rulesText, /match \/analysis\/\{docId\}/);
  assert.match(rulesText, /id == 'v1'/);
  assert.match(rulesText, /isValidAnalysisDocId\(docId\)/);
  assert.match(rulesText, /data\.payload_encoding == 'gzip\+base64'/);
  assert.match(rulesText, /data\.encoding == 'gzip\+base64'/);
  assert.match(rulesText, /allow delete: if isValidId\(runId\) && isAdmin\(\);/);
});
