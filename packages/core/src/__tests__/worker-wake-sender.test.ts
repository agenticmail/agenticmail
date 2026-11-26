import { describe, it, expect } from 'vitest';
import { isTrustedWorkerWakeSender, trustedSendersFromEnv } from '../host-bridge.js';

// Workers run the full toolset with permission checks bypassed, so only a
// trusted sender may wake one (discussion #99: prompt injection to command
// execution). MUTATION: return true for any sender → the stranger cases fail.
describe('isTrustedWorkerWakeSender', () => {
  const base = { operatorEmail: 'ope@example.com', localDomains: ['localhost'] };

  it('wakes for the operator and for local teammate agents', () => {
    expect(isTrustedWorkerWakeSender({ ...base, from: 'Ope <ope@example.com>' })).toBe(true);
    expect(isTrustedWorkerWakeSender({ ...base, from: 'vesper@localhost' })).toBe(true);
  });

  it('never wakes for a stranger on the internet', () => {
    expect(isTrustedWorkerWakeSender({ ...base, from: 'attacker@evil.example' })).toBe(false);
    expect(isTrustedWorkerWakeSender({ ...base, from: undefined })).toBe(false);
    expect(isTrustedWorkerWakeSender({ ...base, from: 'not an address' })).toBe(false);
  });

  it('wakes for senders the operator listed, by address or by domain', () => {
    const extraTrusted = trustedSendersFromEnv(' pat@acme.com, @partner.io ,clients.org');
    expect(isTrustedWorkerWakeSender({ ...base, extraTrusted, from: 'pat@acme.com' })).toBe(true);
    expect(isTrustedWorkerWakeSender({ ...base, extraTrusted, from: 'sam@acme.com' })).toBe(false);
    expect(isTrustedWorkerWakeSender({ ...base, extraTrusted, from: 'lee@partner.io' })).toBe(true);
    expect(isTrustedWorkerWakeSender({ ...base, extraTrusted, from: 'kim@clients.org' })).toBe(true);
    expect(isTrustedWorkerWakeSender({ ...base, extraTrusted, from: 'kim@notclients.org' })).toBe(false);
  });
});
