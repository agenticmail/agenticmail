import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The Codex dispatcher wakes workers with the full toolset, so it must run the
// same sender gate as Claude Code's (behaviour tested there and in core):
// a stranger's mail is delivered but wakes nobody (discussion #99).
describe('codex dispatcher sender gate', () => {
  const src = readFileSync(join(__dirname, '..', 'dispatcher.ts'), 'utf8');
  it('checks the sender before any worker is woken', () => {
    expect(src).toContain('internal !== true && !isTrustedWorkerWakeSender({');
    expect(src).toContain("'untrusted-sender'");
    expect(src.indexOf('isTrustedWorkerWakeSender({')).toBeLessThan(src.indexOf('extractWakeAllowlist(event)'));
  });
});
