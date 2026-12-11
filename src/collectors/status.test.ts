import { describe, expect, it } from 'vitest';
import { collectStatus, readStatuspage, statusSignal } from './status';

describe('status pages', () => {
  it('reads Statuspage and Slack formats', () => {
    expect(readStatuspage('GitHub', 'u', { status: { indicator: 'none', description: 'All Systems Operational' } }).level).toBe('ok');
    expect(readStatuspage('GitHub', 'u', { status: { indicator: 'major', description: 'Major outage' } }).level).toBe('major');
    expect(readStatuspage('Slack', 'u', { status: 'ok', active_incidents: [] }).level).toBe('ok');
    expect(readStatuspage('Slack', 'u', { status: 'active', active_incidents: [{ title: 'Messages delayed', type: 'incident' }] })).toMatchObject({ level: 'minor', text: 'Messages delayed' });
    expect(readStatuspage('Slack', 'u', { status: 'active', active_incidents: [{ title: 'Slack is down', type: 'outage' }] }).level).toBe('major');
    expect(readStatuspage('Slack', 'u', { status: 'active', active_incidents: [{ title: 'Hybrid Post-Quantum Encryption Updates', type: 'notice' }] }).level).toBe('ok');
  });
  it('a major outage is red, none readable is grey', () => {
    expect(statusSignal([{ name: 'GitHub', page: 'u', level: 'major', text: 'down' }]).colour).toBe('red');
    expect(statusSignal([{ name: 'GitHub', page: 'u', level: 'unknown', text: 'x' }]).colour).toBe('grey');
  });
  it('unreachable pages do not throw', async () => {
    const s = await collectStatus(async () => { throw new Error('offline'); });
    expect(s.colour).toBe('grey');
  });
});
