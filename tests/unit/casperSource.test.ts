import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeShiftCode, applyCasperSummary, casperDate, casperPeriod, withCasperData, type CasperSummary } from '@/lib/casperSource';
import { getGrandTotal, getWaitTotal } from '@/utils/rates';
import type { ProductionState } from '@/lib/types';

const base = {
  date: '2026-12-01', shift: 'Shift Red', operator: '', target: 100,
  ok1: 9, repair1: 9, ng1: 9, ok2: 0, repair2: 0, ng2: 0,
  defectData: { Lama: 5 }, repairData: {}, hourlyData: {},
  entryLogs: [{ kind: 'defect', type: 'Lama', qty: 5, lot: '1', flask: '1' }], lineStops: [{ start: '08:00', end: '08:10', problem: 'x', category: 'AV' }],
  savedAt: '',
} as unknown as ProductionState;

const zero = { ok: 0, ng: 0, repair: 0, wait: 0, lotOut: 0 };
const summary: CasperSummary = {
  source: 'CASPER', date: '01.12.2026', shift: 'R',
  lines: { 1: { ok: 0, ng: 1, repair: 2, wait: 2, lotOut: 1 }, 2: { ok: 7, ng: 2, repair: 5, wait: 3, lotOut: 0 }, 3: { ...zero, ok: 4, ng: 1 }, 4: zero },
  defects: [
    { line: 1, shift: 'R', category: 'ng', name: 'Pin Hole', location: 'Cop', qty: 1 },
    { line: 1, shift: 'R', category: 'repair', name: 'Kake', location: 'Rear', qty: 2 },
    { line: 2, shift: 'R', category: 'repair', name: 'Kake', location: 'Rear', qty: 1 },
    { line: 3, shift: 'R', category: 'ng', name: 'Kizu', location: null, qty: 1 },
    { line: 1, shift: 'R', category: 'wait', name: 'Over', location: 'Dim', qty: 1 },
  ],
  hourly: [
    { line: 1, shift: 'R', category: 'ng', hour: 7, qty: 1 },
    { line: 2, shift: 'R', category: 'ng', hour: 7, qty: 2 },
    { line: 2, shift: 'R', category: 'ok', hour: 8, qty: 7 },
    { line: 3, shift: 'R', category: 'ok', hour: 9, qty: 4 },
    { line: 1, shift: 'R', category: 'wait', hour: 7, qty: 2 },
  ],
};

describe('casperSource', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('takes production date and shift half from the last changeover', () => {
    expect(casperPeriod(new Date('2026-12-23T03:00:00Z'))).toEqual({ date: '2026-12-23', half: 'day' }); // 10:00 WIB
    expect(casperPeriod(new Date('2026-12-23T14:00:00Z'))).toEqual({ date: '2026-12-23', half: 'night' }); // 21:00
    expect(casperPeriod(new Date('2026-12-23T20:00:00Z'))).toEqual({ date: '2026-12-23', half: 'night' }); // 03:00 tgl 24
    expect(casperPeriod(new Date('2026-12-24T00:09:00Z'))).toEqual({ date: '2026-12-23', half: 'night' }); // 07:09 tgl 24
  });

  it('reads the working shift from the input hours', () => {
    const h = (shift: string, hour: number, qty: number) => ({ line: 1, shift, category: 'ok' as const, hour, qty });
    expect(activeShiftCode([h('W', 8, 5)], 'day')).toBe('W');
    expect(activeShiftCode([h('R', 8, 50)], 'night')).toBe('W'); // malam belum input
    expect(activeShiftCode([h('R', 8, 50), h('R', 20, 9), h('W', 21, 1)], 'night')).toBe('W'); // lembur Red
    expect(activeShiftCode([h('R', 8, 50), h('R', 20, 9)], 'night')).toBe('R');
    expect(activeShiftCode([h('R', 23, 4)], 'night')).toBe('R');
    expect(activeShiftCode([], 'day')).toBe('');
  });

  it('fills date and shift by itself, ignoring what is stored', async () => {
    vi.stubEnv('CASPER_API_URL', 'http://casper.test');
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (u: URL) => {
      urls.push(u.search);
      return new Response(JSON.stringify({ ...summary, operators: ['Budi', 'Sari'], hourly: [{ line: 1, shift: 'W', category: 'ok', hour: 21, qty: 3 }] }));
    });
    const s = await withCasperData({ ...base, date: '', shift: 'Shift Red' }, new Date('2026-12-23T20:00:00Z'));
    expect([s.date, s.shift, s.shiftTime, s.sourceError]).toEqual(['2026-12-23', 'Shift White', 'night', '']);
    expect([s.pic, s.operator]).toEqual(['koewatno', 'Budi, Sari']);
    expect(urls).toEqual(['?date=23.12.2026', '?date=23.12.2026&shift=W']);
  });

  it('maps the date to CASPER format', () => {
    expect(casperDate('2026-12-01')).toBe('01.12.2026');
    expect(casperDate('')).toBe('');
  });

  it('replaces counters, defects, hourly and logs with CASPER data; keeps the rest', () => {
    const s = applyCasperSummary(base, summary);
    expect([s.ok1, s.ng1, s.repair1, s.wait1]).toEqual([0, 1, 2, 2]);
    expect([s.ok2, s.ng2, s.repair2, s.wait2]).toEqual([7, 2, 5, 3]);
    expect([s.ok3, s.ng3]).toEqual([4, 1]);
    // Lot Out diabaikan: total 1TR = 0 + 1 + 2 + 2
    expect(getGrandTotal(s, 1)).toBe(5);
    expect(getWaitTotal(s, 'bc')).toBe(5);
    expect(s.defectData).toEqual({ 'Pin Hole-Cop': 1 });
    expect(s.repairData).toEqual({ 'Kake-Rear': 3 });
    expect(s.waitData).toEqual({ 'Over-Dim': 1 });
    expect(s.defectDataShaft).toEqual({ Kizu: 1 });
    expect(s.hourlyData).toEqual({ '07:00': { ok: 0, repair: 0, ng: 3 }, '08:00': { ok: 7, repair: 0, ng: 0 } });
    expect(s.hourlyDataCam).toEqual({ '09:00': { ok: 4, repair: 0, ng: 0 } });
    expect(s.entryLogs.filter((l) => l.line === 3)).toEqual([{ kind: 'defect', group: 'shaft', line: 3, type: 'Kizu', qty: 1, lot: '', flask: '' }]);
    expect(s.target).toBe(100);
    expect(s.lineStops).toHaveLength(1);
    expect(s.source).toBe('casper');
  });

  it('uses the CASPER Total (same as the CASPER dashboard) when given', () => {
    const withTotal = { ...summary, lines: { ...summary.lines, 2: { ...summary.lines[2], total: 15 } } };
    const s = applyCasperSummary(base, withTotal as CasperSummary);
    expect(getGrandTotal(s, 2)).toBe(15);
  });

  it('manual mode totals are unchanged when there is no wait', () => {
    expect(getGrandTotal(base, 1)).toBe(27);
  });
});
