import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '@/components/ui/ToastProvider';

vi.mock('react-chartjs-2', () => ({ Doughnut: () => null, Bar: () => null, Chart: () => null }));
vi.mock('@/lib/chartSetup', () => ({}));
vi.mock('@/hooks/useDefectLines', () => ({
  useDefectLines: () => ({ mappings: [], isLoading: false }),
}));
const excelMock = vi.fn();
vi.mock('@/utils/excelExport', () => ({
  exportShiftToExcel: (...args: any[]) => excelMock(...args),
}));

import { ProductionDashboardView } from '@/components/production/ProductionDashboardView';
import type { ProductionState } from '@/lib/types';

const state: ProductionState = {
  date: '5 Agustus 2026', shift: 'Shift Red', operator: 'Budi', target: 100,
  targetBc: 100, targetCam: 0, targetCrank: 0,
  ok1: 40, repair1: 2, ng1: 1, ok2: 30, repair2: 1, ng2: 0,
  ok3: 0, repair3: 0, ng3: 0, ok4: 0, repair4: 0, ng4: 0,
  defectData: {}, repairData: {}, hourlyData: {},
  entryLogs: [], lineStops: [], savedAt: '',
};

describe('ProductionDashboardView export button', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to "Export PDF" via window.print (legacy print mode)', async () => {
    vi.useFakeTimers();
    const printSpy = vi.fn();
    const original = window.print;
    window.print = printSpy;
    try {
      render(
        <ToastProvider>
          <ProductionDashboardView state={state} view="bc" onViewChange={() => {}} now={null} />
        </ToastProvider>,
      );
      expect(screen.getByRole('button', { name: 'Export PDF' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
      await vi.advanceTimersByTimeAsync(300);
      expect(printSpy).toHaveBeenCalledTimes(1);
    } finally {
      window.print = original;
      vi.useRealTimers();
    }
  });

  it('shows "Download PDF" and saves the server-rendered file when exportMode is "download"', async () => {
    const printSpy = vi.fn();
    window.print = printSpy;
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: () => Promise.resolve(blob) });
    vi.stubGlobal('fetch', fetchMock);
    const createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <ToastProvider>
        <ProductionDashboardView
          state={state} view="bc" onViewChange={() => {}} now={null}
          exportMode="download" downloadPdfUrl="/api/history/7/pdf?view=bc"
        />
      </ToastProvider>,
    );

    expect(screen.queryByRole('button', { name: 'Export PDF' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/history/7/pdf?view=bc');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('shows a pending state while the PDF is being generated', async () => {
    let resolveFetch!: (value: { ok: boolean; blob: () => Promise<Blob> }) => void;
    const fetchMock = vi.fn().mockReturnValue(new Promise((resolve) => { resolveFetch = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-url'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <ToastProvider>
        <ProductionDashboardView
          state={state} view="bc" onViewChange={() => {}} now={null}
          exportMode="download" downloadPdfUrl="/api/history/7/pdf?view=bc"
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    const button = await screen.findByRole('button', { name: 'Menyiapkan PDF…' });
    expect(button).toBeDisabled();

    resolveFetch({ ok: true, blob: () => Promise.resolve(new Blob(['%PDF'])) });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument());
  });

  it('shows an error toast and resets when the server fails to generate the PDF', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));

    render(
      <ToastProvider>
        <ProductionDashboardView
          state={state} view="bc" onViewChange={() => {}} now={null}
          exportMode="download" downloadPdfUrl="/api/history/7/pdf?view=bc"
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('Gagal membuat PDF')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PDF' })).not.toBeDisabled();
  });

  it('surfaces the server error message when the PDF API answers JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ success: false, error: 'Chromium gagal dibuka' }),
    }));

    render(
      <ToastProvider>
        <ProductionDashboardView
          state={state} view="bc" onViewChange={() => {}} now={null}
          exportMode="download" downloadPdfUrl="/api/history/7/pdf?view=bc"
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('Chromium gagal dibuka')).toBeInTheDocument();
  });

  it('shows "Download Excel" and exports the current state as xlsx', async () => {
    excelMock.mockClear();
    render(
      <ToastProvider>
        <ProductionDashboardView
          state={state} view="bc" onViewChange={() => {}} now={null}
          exportMode="download" downloadPdfUrl="/api/history/7/pdf?view=bc"
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Download Excel' }));
    expect(excelMock).toHaveBeenCalledTimes(1);
    expect(excelMock).toHaveBeenCalledWith(state);
  });
});

describe('ProductionDashboardView hourly table', () => {
  it('forwards a pin-toggle click to onPinHour', () => {
    const withHour: ProductionState = {
      ...state,
      hourlyData: { '07:00': { ok: 5, repair: 0, ng: 0 } },
    };
    const onPinHour = vi.fn();
    render(
      <ToastProvider>
        <ProductionDashboardView
          state={withHour} view="bc" onViewChange={() => {}} now={null}
          onHourlyWindowChange={() => {}} onPinHour={onPinHour}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Arahkan input manual ke jam 07:00' }));
    expect(onPinHour).toHaveBeenCalledWith('07:00');
  });

  it("shows a line stop's Item Problem under its hour, via lineStopsByHour", () => {
    const withStop: ProductionState = {
      ...state,
      hourlyData: { '07:00': { ok: 5, repair: 0, ng: 0 } },
      lineStops: [{ start: '07:10', end: '07:20', problem: 'Ganti tooling', category: 'AV' }],
    };
    render(
      <ToastProvider>
        <ProductionDashboardView state={withStop} view="bc" onViewChange={() => {}} now={null} />
      </ToastProvider>,
    );
    const row = screen.getByRole('row', { name: /07:00.*Ganti tooling/ });
    expect(row).toBeInTheDocument();
  });
});

describe('ProductionDashboardView Over Dimensi Pareto', () => {
  function renderView(view: 'bc' | 'all' | 'camshaft') {
    render(
      <ToastProvider>
        <ProductionDashboardView state={state} view={view} onViewChange={() => {}} now={null} />
      </ToastProvider>,
    );
  }

  it('sits beside the Lot / Flask Log in the BC view', () => {
    renderView('bc');
    const log = screen.getByText('Lot / Flask Log').closest('section')!;
    expect(log.nextElementSibling).toBe(screen.getByText('Pareto Over Dimensi per Die').closest('section'));
  });

  it('shows the box in the All view too', () => {
    renderView('all');
    expect(screen.getByText('Pareto Over Dimensi per Die')).toBeInTheDocument();
  });

  it('keeps the shaft log full width with no Over Dimensi box', () => {
    renderView('camshaft');
    expect(screen.getByText('Lot / Cavity Log').closest('section')!.parentElement!.children).toHaveLength(1);
    expect(screen.queryByText('Pareto Over Dimensi per Die')).not.toBeInTheDocument();
  });

  it('toggles between NG and Repair', () => {
    renderView('bc');
    const ng = screen.getByRole('button', { name: 'NG' });
    const repair = screen.getByRole('button', { name: 'Repair' });
    expect(ng).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(repair);
    expect(repair).toHaveAttribute('aria-pressed', 'true');
    expect(ng).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('ProductionDashboardView states', () => {
  const now = new Date('2026-08-05T09:30:00');
  const blank: ProductionState = { ...state, ok1: 0, repair1: 0, ng1: 0, ok2: 0, repair2: 0 };
  function renderState(s: ProductionState, props: Partial<Parameters<typeof ProductionDashboardView>[0]> = {}) {
    return render(
      <ToastProvider>
        <ProductionDashboardView state={s} view="bc" onViewChange={() => {}} now={now} connectionStatus="online" {...props} />
      </ToastProvider>,
    );
  }
  const totalCard = () => screen.getByText('Total Produksi').parentElement!;
  const panel = (title: string) => within(screen.getByText(title).closest('section')!);

  it('loading: shapes only, no number that could be read as data', () => {
    renderState(blank, { connectionStatus: 'loading' });
    expect(screen.getByRole('status')).toHaveTextContent('Memuat');
    expect(totalCard().textContent).toBe('Total Produksi');
    expect(screen.queryByText(/Belum ada/)).not.toBeInTheDocument();
  });

  it('no data yet: zero pcs, dashes for the rates, and each panel says what comes', () => {
    renderState(blank);
    expect(totalCard()).toHaveTextContent('0/ 100 pcs0%');
    expect(within(screen.getByRole('group', { name: 'Ringkasan OEE' })).getAllByText('—')).toHaveLength(4);
    expect(panel('Hourly Production').getByText('Belum ada produksi')).toBeInTheDocument();
    expect(panel('OEE per Jam').getByText('Belum ada OEE')).toBeInTheDocument();
    expect(panel('Line Stop').getByText('Belum ada line stop')).toBeInTheDocument();
    expect(screen.queryByText(/Tidak ada/)).not.toBeInTheDocument();
  });

  it('a clean shift is good news, not "no data"', () => {
    renderState({ ...blank, ok1: 40 });
    expect(panel('Pareto Defect (NG)').getByText('Tidak ada NG')).toBeInTheDocument();
    expect(panel('Pareto Defect (NG)').getByText('Dari 40 pcs diperiksa')).toBeInTheDocument();
    expect(panel('Line Stop').getByText('Tidak ada line stop')).toBeInTheDocument();
  });

  it('never calls the shift clean while NG pcs exist without a type', () => {
    renderState({ ...blank, ok1: 40, ng1: 2 });
    expect(panel('Pareto Defect (NG)').getByText('Jenis defect tidak tercatat')).toBeInTheDocument();
    expect(screen.queryByText('Tidak ada NG')).not.toBeInTheDocument();
  });

  it('NG and repair without any entry detail are reported as a gap, not as clean', () => {
    renderState({ ...blank, ok1: 40, ng1: 1, repair1: 2, defectData: { 'Over Dimensi': 1 } });
    for (const title of ['Flask × Defect', 'Lot × Defect', 'Lot / Flask Log']) {
      expect(panel(title).getByText('Rincian entri tidak tercatat')).toBeInTheDocument();
    }
    expect(panel('Suspect Repair Berulang').getByText('Belum bisa dideteksi')).toBeInTheDocument();
    expect(panel('Pareto Over Dimensi per Die').getByText('No. Die tidak tercatat')).toBeInTheDocument();
  });

  it('entries without a flask or lot number are reported as such, not as clean', () => {
    renderState({ ...blank, ok1: 40, ng1: 1, entryLogs: [{ kind: 'defect', group: 'bc', line: 1, type: 'Crack', qty: 1, lot: '', flask: '' }] });
    expect(panel('Flask × Defect').getByText('Nomor flask tidak tercatat')).toBeInTheDocument();
    expect(panel('Lot × Defect').getByText('Nomor lot tidak tercatat')).toBeInTheDocument();
  });

  it('connection lost: keeps the last data, says how old it is, offers a reload', () => {
    const onRetry = vi.fn();
    renderState(state, { connectionStatus: 'stale', lastUpdated: new Date('2026-08-05T09:12:00').getTime(), onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent('Koneksi terputus, menampilkan data 09:12');
    expect(screen.getByRole('status')).toHaveTextContent('Terputus');
    expect(totalCard()).toHaveTextContent('74');
    fireEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('connection lost before anything loaded: dashes, never a zero', () => {
    renderState(blank, { connectionStatus: 'offline' });
    expect(totalCard()).toHaveTextContent('Total Produksi—');
    expect(screen.queryByText(/Belum ada|Tidak ada/)).not.toBeInTheDocument();
  });

  it('CASPER unreadable: production is a dash, line stops stay', () => {
    renderState({
      ...blank, source: 'casper', sourceError: 'timeout',
      lineStops: [{ start: '08:00', end: '08:10', problem: 'Ganti tooling', category: 'AV' }],
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Data CASPER tidak terbaca');
    expect(screen.getByRole('status')).toHaveTextContent('Sebagian');
    expect(totalCard()).toHaveTextContent('Total Produksi—');
    expect(panel('Line Stop').getByText('Ganti tooling')).toBeInTheDocument();
  });

  it('a saved record has no connection pill and no retry', () => {
    renderState(state, { connectionStatus: undefined, now: null });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
