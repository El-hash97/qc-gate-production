import type { EntryLog, HourlySnapshot, ProductionState } from './types';
import { latestCutoff } from '@/utils/shiftReset';
import { PICS } from '@/utils/constants';

/*
 * Mode sumber CASPER: angka OK/NG/Repair/Wait, defect, dan per jam diambil dari CASPER
 * (QC Gate 2 Input 1TR/2TR + Finishing Cam/Crank) lewat GET {CASPER_API_URL}/api/qcgate/summary,
 * bukan dari penghitung yang ditekan di /input. Jadi operator cukup input sekali di CASPER.
 *
 * Aktif bila CASPER_API_URL diisi. Kunci: CASPER_API_KEY (= QCGATE_LINK_KEY di backend CASPER).
 * Tanggal dan shift otomatis (casperPeriod, activeShiftCode), jadi tidak perlu dipilih di /input.
 * PIC mengikuti shift, operator = nama MP yang menginput di CASPER.
 * Target, line stop, jam kerja (hourlyWindow), dll. tetap dari database web QC Gate.
 */

export interface CasperLineCounts { ok: number; ng: number; repair: number; total?: number; wait: number; lotOut: number }
type Cat = 'ok' | 'ng' | 'repair' | 'wait' | 'lotOut';
export interface CasperSummary {
  source: 'CASPER';
  date: string;
  shift: string;
  lines: Record<'1' | '2' | '3' | '4', CasperLineCounts>;
  defects: { line: number; shift: string; category: Cat; name: string; location: string | null; qty: number }[];
  hourly: { line: number; shift: string; category: Cat; hour: number; qty: number }[];
  operators?: string[]; // nama MP, terbanyak dulu
}

export function isCasperSource(): boolean {
  return !!process.env.CASPER_API_URL;
}

type Half = 'day' | 'night';

// Shift yang berjalan pada saat `at`: sejak pergantian terakhir (07:10 / 19:50 WIB, utils/shiftReset.ts).
// date = hari produksi CASPER (mulai 07:00), jadi shift malam memakai tanggal saat shift itu dimulai.
export function casperPeriod(at: Date): { date: string; half: Half } {
  const wib = new Date(latestCutoff(at).getTime() + 7 * 60 * 60 * 1000);
  return { date: wib.toISOString().slice(0, 10), half: wib.getUTCHours() < 12 ? 'day' : 'night' };
}

// Kode shift (R/W) yang bekerja di paruh hari itu, dibaca dari jam input di CASPER. CURRENT_SHIFT di TB_M_SYSTEM tidak
// dipakai: ditukar tiap Sabtu 22:00 (di tengah shift malam) oleh job yang mati di server uji.
export function activeShiftCode(hourly: CasperSummary['hourly'], half: Half): string {
  const codes = (h: Half) => {
    const n: Record<string, number> = {};
    for (const r of hourly) {
      const code = (r.shift || '').trim();
      if (code && (r.hour >= 7 && r.hour < 20 ? 'day' : 'night') === h) addCount(n, code, r.qty);
    }
    return Object.keys(n).sort((a, b) => n[b] - n[a]);
  };
  const other = (c?: string) => (c === 'R' ? 'W' : c === 'W' ? 'R' : '');
  const day = codes('day'), night = codes('night');
  if (half === 'day') return day[0] ?? other(night[0]);
  // malam: lembur shift siang bisa ikut terinput setelah 20:00, jadi dahulukan kode yang bukan shift siang
  return night.find((c) => c !== day[0]) ?? night[0] ?? other(day[0]);
}

// 'YYYY-MM-DD' (tanggal di web QC Gate) -> 'dd.MM.yyyy' (CASPER); lainnya = hari produksi sekarang
export function casperDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

export async function fetchCasperSummary(date: string, shift: string): Promise<CasperSummary> {
  const url = new URL('/api/qcgate/summary', process.env.CASPER_API_URL);
  if (date) url.searchParams.set('date', date);
  if (shift) url.searchParams.set('shift', shift);
  const res = await fetch(url, {
    headers: { 'X-QCGate-Key': process.env.CASPER_API_KEY ?? '' },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`CASPER ${res.status}`);
  return (await res.json()) as CasperSummary;
}

const defectName = (d: { name: string; location: string | null }) => (d.location ? `${d.name}-${d.location}` : d.name);

function addCount(map: Record<string, number>, key: string, qty: number) {
  map[key] = (map[key] ?? 0) + qty;
}

function addHour(map: Record<string, HourlySnapshot>, hour: number, cat: Cat, qty: number) {
  if (cat !== 'ok' && cat !== 'ng' && cat !== 'repair') return; // tabel per jam hanya OK/Repair/NG
  const key = `${String(hour).padStart(2, '0')}:00`;
  const cur = map[key] ?? { ok: 0, repair: 0, ng: 0 };
  map[key] = { ...cur, [cat]: cur[cat] + qty };
}

function sumHours(a: Record<string, HourlySnapshot>, b: Record<string, HourlySnapshot>): Record<string, HourlySnapshot> {
  const out: Record<string, HourlySnapshot> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k] ?? { ok: 0, repair: 0, ng: 0 };
    out[k] = { ok: cur.ok + v.ok, repair: cur.repair + v.repair, ng: cur.ng + v.ng };
  }
  return out;
}

/** Ganti semua angka produksi di state dengan data CASPER. Lot Out diabaikan. */
export function applyCasperSummary(state: ProductionState, s: CasperSummary): ProductionState {
  const L = s.lines;
  const defectData: Record<string, number> = {}, repairData: Record<string, number> = {}, waitData: Record<string, number> = {};
  const defectDataShaft: Record<string, number> = {}, repairDataShaft: Record<string, number> = {}, waitDataShaft: Record<string, number> = {};
  const entryLogs: EntryLog[] = [];
  for (const d of s.defects) {
    const bc = d.line <= 2;
    const name = defectName(d);
    if (d.category === 'ng') addCount(bc ? defectData : defectDataShaft, name, d.qty);
    else if (d.category === 'repair') addCount(bc ? repairData : repairDataShaft, name, d.qty);
    else if (d.category === 'wait') addCount(bc ? waitData : waitDataShaft, name, d.qty);
    if (d.category === 'ng' || d.category === 'repair') {
      // Pareto Camshaft/Crankshaft dibaca dari entryLogs per line (lihat ProductionDashboardView bucketByLine)
      entryLogs.push({
        kind: d.category === 'ng' ? 'defect' : 'repair', group: bc ? 'bc' : 'shaft',
        line: d.line as 1 | 2 | 3 | 4, type: name, qty: d.qty, lot: '', flask: '',
      });
    }
  }
  const hb1: Record<string, HourlySnapshot> = {}, hb2: Record<string, HourlySnapshot> = {};
  const hcam: Record<string, HourlySnapshot> = {}, hcrank: Record<string, HourlySnapshot> = {};
  const byLine: Record<number, Record<string, HourlySnapshot>> = { 1: hb1, 2: hb2, 3: hcam, 4: hcrank };
  for (const h of s.hourly) if (byLine[h.line]) addHour(byLine[h.line], h.hour, h.category, h.qty);

  return {
    ...state,
    ok1: L['1'].ok, ng1: L['1'].ng, repair1: L['1'].repair, wait1: L['1'].wait,
    ok2: L['2'].ok, ng2: L['2'].ng, repair2: L['2'].repair, wait2: L['2'].wait,
    ok3: L['3'].ok, ng3: L['3'].ng, repair3: L['3'].repair, wait3: L['3'].wait,
    ok4: L['4'].ok, ng4: L['4'].ng, repair4: L['4'].repair, wait4: L['4'].wait,
    // Total = jumlah produk seperti kolom Total di Dashboard CASPER (Repair bisa tumpang tindih dengan OK/NG)
    total1: L['1'].total, total2: L['2'].total, total3: L['3'].total, total4: L['4'].total,
    defectData, repairData, waitData,
    defectDataShaft, repairDataShaft, waitDataShaft,
    hourlyDataBc1: hb1, hourlyDataBc2: hb2, hourlyData: sumHours(hb1, hb2),
    hourlyDataCam: hcam, hourlyDataCrank: hcrank, hourlyDataShaft: sumHours(hcam, hcrank),
    entryLogs,
    source: 'casper',
    sourceError: '',
  };
}

/** State shift yang berjalan pada saat `at`, dengan angka dari CASPER; bila CASPER tidak bisa dihubungi, angka dikosongkan dan sourceError diisi. */
export async function withCasperData(stored: ProductionState, at: Date): Promise<ProductionState> {
  const { date, half } = casperPeriod(at);
  const state: ProductionState = { ...stored, date, shiftTime: half };
  try {
    const all = await fetchCasperSummary(casperDate(date), '');
    const code = activeShiftCode(all.hourly, half);
    if (!code) return applyCasperSummary(state, all); // belum ada input sama sekali di hari produksi ini
    const summary = await fetchCasperSummary(casperDate(date), code);
    const shift = code === 'W' ? 'Shift White' : 'Shift Red';
    return applyCasperSummary({
      ...state, shift,
      pic: PICS.find((p) => p.shift === shift)?.key ?? '',
      operator: summary.operators?.join(', ') || state.operator,
    }, summary);
  } catch (e) {
    const empty = { ok: 0, ng: 0, repair: 0, wait: 0, lotOut: 0 };
    const blank: CasperSummary = { source: 'CASPER', date: '', shift: '', lines: { 1: empty, 2: empty, 3: empty, 4: empty }, defects: [], hourly: [] };
    return { ...applyCasperSummary(state, blank), sourceError: e instanceof Error ? e.message : 'CASPER tidak bisa dihubungi' };
  }
}
