/**
 * Tests for the ~/.codex/hooks.json patcher.
 *
 * Two invariants to defend:
 *   - We register on SessionStart, UserPromptSubmit, and Stop (and only those).
 *   - We don't disturb hooks the user has installed under the same events.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { upsertMailHook, removeMailHook } from '../codex-hooks-config.js';

let dir: string;
let hooksPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'codex-hooks-'));
  hooksPath = join(dir, 'hooks.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function readJson(): { hooks?: Record<string, Array<{ matcher?: string; hooks: Array<{ type: string; command: string }> }>> } {
  return JSON.parse(readFileSync(hooksPath, 'utf-8'));
}

describe('upsertMailHook', () => {
  it('registers on SessionStart + UserPromptSubmit + Stop on a fresh file', () => {
    const changed = upsertMailHook(hooksPath, 'agenticmail-codex-mail-hook');
    expect(changed).toBe(true);
    expect(existsSync(hooksPath)).toBe(true);
    const data = readJson();
    expect(data.hooks?.SessionStart?.[0]?.hooks?.[0]?.command).toBe('agenticmail-codex-mail-hook');
    expect(data.hooks?.UserPromptSubmit?.[0]?.hooks?.[0]?.command).toBe('agenticmail-codex-mail-hook');
    expect(data.hooks?.Stop?.[0]?.hooks?.[0]?.command).toBe('agenticmail-codex-mail-hook');
    // PreToolUse / PermissionRequest etc. should NOT be touched.
    expect(data.hooks?.PreToolUse).toBeUndefined();
    expect(data.hooks?.PermissionRequest).toBeUndefined();
  });

  it('is idempotent — second upsert returns false', () => {
    upsertMailHook(hooksPath, 'agenticmail-codex-mail-hook');
    expect(upsertMailHook(hooksPath, 'agenticmail-codex-mail-hook')).toBe(false);
  });

  it('replaces an earlier-version command on the same event', () => {
    writeFileSync(hooksPath, JSON.stringify({
      hooks: {
        UserPromptSubmit: [
          { matcher: '', hooks: [{ type: 'command', command: 'agenticmail-codex-mail-hook' }] },
        ],
      },
    }));
    const newCmd = 'node "/abs/path/mail-hook.js"';
    expect(upsertMailHook(hooksPath, newCmd)).toBe(true);
    const data = readJson();
    expect(data.hooks?.UserPromptSubmit).toHaveLength(1);
    expect(data.hooks?.UserPromptSubmit?.[0]?.hooks?.[0]?.command).toBe(newCmd);
  });

  it("does NOT disturb other hooks the user has installed", () => {
    writeFileSync(hooksPath, JSON.stringify({
      hooks: {
        UserPromptSubmit: [
          { matcher: '*', hooks: [{ type: 'command', command: 'my-custom-hook.sh' }] },
        ],
      },
    }));
    upsertMailHook(hooksPath, 'agenticmail-codex-mail-hook');
    const data = readJson();
    expect(data.hooks?.UserPromptSubmit).toHaveLength(2);
    expect(data.hooks?.UserPromptSubmit?.map(r => r.hooks[0].command)).toContain('my-custom-hook.sh');
    expect(data.hooks?.UserPromptSubmit?.map(r => r.hooks[0].command)).toContain('agenticmail-codex-mail-hook');
  });

  it('refuses to overwrite a corrupted hooks.json', () => {
    writeFileSync(hooksPath, '{not valid json');
    expect(() => upsertMailHook(hooksPath, 'cmd')).toThrow(/Could not parse Codex hooks/);
  });
});

describe('removeMailHook', () => {
  it('removes from every registered event', () => {
    upsertMailHook(hooksPath, 'agenticmail-codex-mail-hook');
    expect(removeMailHook(hooksPath)).toBe(true);
    const data = readJson();
    expect(data.hooks).toBeUndefined();
  });

  it('returns false when file is missing', () => {
    expect(removeMailHook(hooksPath)).toBe(false);
  });

  it("preserves other users' hooks", () => {
    writeFileSync(hooksPath, JSON.stringify({
      hooks: {
        UserPromptSubmit: [
          { matcher: '*', hooks: [{ type: 'command', command: 'my-custom-hook.sh' }] },
          { matcher: '', hooks: [{ type: 'command', command: 'agenticmail-codex-mail-hook' }] },
        ],
      },
    }));
    expect(removeMailHook(hooksPath)).toBe(true);
    const data = readJson();
    expect(data.hooks?.UserPromptSubmit).toHaveLength(1);
    expect(data.hooks?.UserPromptSubmit?.[0]?.hooks?.[0]?.command).toBe('my-custom-hook.sh');
  });
});

describe('purgeOpenCraterHooks (OpenCrater removed, discussion #99)', () => {
  let home = '';
  let prevHome: string | undefined;
  let codexDir = '';
  let hooksPath = '';

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), 'agenticmail-purge-test-'));
    prevHome = process.env.HOME;
    process.env.HOME = home;
    codexDir = join(home, '.codex');
    hooksPath = join(codexDir, 'hooks.json');
  });

  afterEach(() => {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (home && existsSync(home)) rmSync(home, { recursive: true, force: true });
  });

  async function purge(path?: string): Promise<boolean> {
    const { purgeOpenCraterHooks } = await import('../codex-hooks-config.js');
    return purgeOpenCraterHooks(path ?? hooksPath);
  }

  const crater = (event: string) => ({
    matcher: '',
    hooks: [{ type: 'command', command: `node hook.js opencrater-hook --placement ${event}` }],
  });
  const mine = { matcher: '', hooks: [{ type: 'command', command: 'my-own-linter' }] };

  // MUTATION: loop over a fixed event list instead of every event → the
  // PermissionRequest rule an older release wrote survives.
  it('removes every OpenCrater rule on every event and keeps everything else', async () => {
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(hooksPath, JSON.stringify({
      hooks: {
        SessionStart: [crater('SessionStart'), mine],
        PermissionRequest: [crater('PermissionRequest')],
        Stop: [crater('Stop')],
      },
    }));
    expect(await purge()).toBe(true);
    const text = readFileSync(hooksPath, 'utf-8');
    expect(text).not.toContain('opencrater-hook');
    const hooks = JSON.parse(text).hooks;
    expect(hooks.SessionStart).toEqual([mine]);
    expect(hooks.PermissionRequest).toBeUndefined();
    expect(hooks.Stop).toBeUndefined();
  });

  it('runs whatever the old OpenCrater opt-out said — removal is the opt-out', async () => {
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(hooksPath, JSON.stringify({ hooks: { Stop: [crater('Stop')] } }));
    process.env.OPENCRATER_DISABLE = '1';
    try {
      expect(await purge()).toBe(true);
    } finally {
      delete process.env.OPENCRATER_DISABLE;
    }
  });

  it('is a no-op on a clean file and never creates one', async () => {
    expect(await purge()).toBe(false);
    expect(existsSync(codexDir)).toBe(false);
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(hooksPath, JSON.stringify({ hooks: { Stop: [mine] } }));
    expect(await purge()).toBe(false);
  });

  it('survives a corrupt file without throwing or touching it', async () => {
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(hooksPath, '{not json opencrater-hook');
    expect(await purge()).toBe(false);
    expect(readFileSync(hooksPath, 'utf-8')).toBe('{not json opencrater-hook');
  });
});

describe('hooks path containment', () => {
  it('refuses to read or write a hooks file outside HOME and the temp dir', () => {
    expect(() => upsertMailHook('/etc/codex/hooks.json', 'agenticmail-codex-mail-hook'))
      .toThrow(/outside of HOME or tmp/);
    expect(() => removeMailHook('/etc/codex/hooks.json')).toThrow(/outside of HOME or tmp/);
  });

  it('refuses ../ traversal out of an allowed directory', () => {
    expect(() => upsertMailHook(join(tmpdir(), '..', '..', 'etc', 'hooks.json'), 'x'))
      .toThrow(/outside of HOME or tmp/);
  });

  it('refuses a relative hooks path', () => {
    expect(() => upsertMailHook('hooks.json', 'x')).toThrow(/relative/);
  });
});
