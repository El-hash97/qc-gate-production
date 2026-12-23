import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/ToastProvider';

const updateStateMock = vi.fn();
const stateMock = {
  date: '2026-08-05', shift: 'Shift Red', operator: 'Budi', target: 100,
  ok1: 5, repair1: 0, ng1: 0, ok2: 0, repair2: 0, ng2: 0,
  ok3: 0, repair3: 0, ng3: 0, ok4: 0, repair4: 0, ng4: 0,
  defectData: {}, repairData: {}, hourlyData: {},
  defectDataShaft: {}, repairDataShaft: {}, hourlyDataShaft: {},
  entryLogs: [], savedAt: '',
};
let hookReturn: { state: unknown; updateState: unknown; isLoading: boolean };

vi.mock('@/hooks/useProductionState', () => ({
  useProductionState: () => hookReturn,
}));
vi.mock('@/hooks/useHourlySnapshot', () => ({ useHourlySnapshot: () => {} }));
vi.mock('@/hooks/useAutoReset', () => ({ useAutoReset: () => {} }));
vi.mock('@/hooks/useDefectTypes', async () => {
  const { typesFor } = await vi.importActual<typeof import('@/utils/constants')>('@/utils/constants');
  return { useTypesFor: (product: any, kind: any) => typesFor(product, kind, []) };
});
vi.mock('@/hooks/useReset', () => ({ useReset: () => ({ mutate: vi.fn() }) }));

import InputPage from '@/app/input/page';

describe('InputPage', () => {
  beforeEach(() => {
    updateStateMock.mockClear();
    hookReturn = { state: stateMock, updateState: updateStateMock, isLoading: false };
  });

  it('shows a loading placeholder and writes nothing while the shift is still loading', async () => {
    hookReturn = { state: null, updateState: updateStateMock, isLoading: true };
    render(<ToastProvider><InputPage /></ToastProvider>);
    expect(screen.getByText('Memuat data shift…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tambah OK' })).not.toBeInTheDocument();
    expect(updateStateMock).not.toHaveBeenCalled();
  });

  it('renders the BC 1TR and BC 2TR OK counters with their current values', () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    expect(screen.getAllByText('5')[0]).toBeInTheDocument();
  });

  it('shows CASPER numbers read-only: filled counters without +/- and locked header fields', () => {
    hookReturn = { ...hookReturn, state: { ...stateMock, source: 'casper' } };
    render(<ToastProvider><InputPage /></ToastProvider>);
    expect(screen.getAllByText('5')[0]).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Tambah OK' })).not.toBeInTheDocument();
    for (const label of ['PIC', 'Tanggal', 'Operator', 'Shift', 'Time']) expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.getAllByLabelText('Target')[0]).toBeEnabled();
  });

  it('calls updateState with an incremented OK count when + is clicked', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah OK' })[0]);
    expect(updateStateMock).toHaveBeenCalledWith(expect.objectContaining({ ok1: 6 }));
  });

  it('opens the Defect modal instead of incrementing directly when NG + is clicked', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[0]);
    expect(screen.getByText('Input Defect (NG)')).toBeInTheDocument();
    expect(updateStateMock).not.toHaveBeenCalled();
  });

  it('commits a per-group Target field once on blur, not on every keystroke', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    const target = screen.getAllByLabelText('Target')[0]; // BC is the first group
    await userEvent.clear(target);
    await userEvent.type(target, '250');
    expect(updateStateMock).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(updateStateMock).toHaveBeenCalledTimes(1);
    // target stays the sum of the three group targets (Cam + Crank are 0 here)
    expect(updateStateMock).toHaveBeenCalledWith(expect.objectContaining({ targetBc: 250, target: 250 }));
  });

  it('defaults the cycle time field to 50 s, without the pcs/jam capacity breakdown', () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    expect(screen.getByText('CT B/C')).toBeInTheDocument();
    expect(screen.queryByText(/pcs\/jam/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('CT B/C')).toHaveValue(50);
  });

  it('commits an edited cycle time on blur', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    const input = screen.getByLabelText(/CT B\/C/);
    await userEvent.clear(input);
    await userEvent.type(input, '45');
    expect(updateStateMock).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(updateStateMock).toHaveBeenCalledWith(expect.objectContaining({ cycleTimeBc: 45 }));
  });

  it('opens the reset confirmation modal from the Reset button', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByText('Konfirmasi Reset')).toBeInTheDocument();
  });

  it('places each product\'s Target/Progress/Achievement bar directly above its own OK/Repair/NG cards', () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    const [bcBadge, camBadge, crankBadge] = screen.getAllByText(/^Achievement:/);
    // [BC 1TR, BC 2TR, Camshaft, Crankshaft]
    const okButtons = screen.getAllByRole('button', { name: 'Tambah OK' });
    const ngButtons = screen.getAllByRole('button', { name: 'Tambah NG' });
    const isBefore = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    // BC's combined bar sits above both the BC 1TR and BC 2TR card rows.
    expect(isBefore(bcBadge, okButtons[0])).toBe(true);
    expect(isBefore(bcBadge, okButtons[1])).toBe(true);
    // Camshaft's bar sits after BC's cards (not clustered with the other bars
    // at the top of the page) and directly above Camshaft's own cards.
    expect(isBefore(ngButtons[1], camBadge)).toBe(true);
    expect(isBefore(camBadge, okButtons[2])).toBe(true);
    // Same for Crankshaft, after Camshaft's cards.
    expect(isBefore(ngButtons[2], crankBadge)).toBe(true);
    expect(isBefore(crankBadge, okButtons[3])).toBe(true);
  });

  it('renders Camshaft and Crankshaft sections using the Shaft defect list', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    expect(screen.getByRole('heading', { name: 'Camshaft' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Crankshaft' })).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[2]);
    expect(screen.getByText('Ireboshi')).toBeInTheDocument();
  });

  describe('BC flask boxes', () => {
    beforeEach(() => {
      hookReturn = {
        state: {
          ...stateMock,
          entryLogs: [{ kind: 'defect', group: 'bc', line: 1, type: 'Gas Hole Cope', qty: 1, lot: 'L1', flask: '2' }],
        },
        updateState: updateStateMock,
        isLoading: false,
      };
    });

    it('greys out a flask already logged under the lot for the same product, across NG and Repair', async () => {
      render(<ToastProvider><InputPage /></ToastProvider>);
      // BC 1TR Repair: same product as the logged BC 1TR NG, same lot — blocked.
      await userEvent.click(screen.getAllByRole('button', { name: 'Tambah Repair' })[0]);
      await userEvent.type(screen.getByLabelText('Nomor Lot'), 'L1');
      expect(screen.getByRole('button', { name: 'Flask 2' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Flask 1' })).toBeEnabled();
    });

    it('leaves the flask free for a different product with the same lot number', async () => {
      render(<ToastProvider><InputPage /></ToastProvider>);
      // BC 2TR is a different product — its lot L1 flask 2 is a different piece.
      await userEvent.click(screen.getAllByRole('button', { name: 'Tambah Repair' })[1]);
      await userEvent.type(screen.getByLabelText('Nomor Lot'), 'L1');
      expect(screen.getByRole('button', { name: 'Flask 2' })).toBeEnabled();
    });
  });

  it('keeps the free-text Nomor Cavity field for Crankshaft', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[3]);
    expect(screen.getByRole('textbox', { name: 'Nomor Cavity' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Flask 1' })).not.toBeInTheDocument();
  });

  it('generates Camshaft cavity boxes from the TR KAI and No. Die toggles', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[2]);
    expect(screen.queryByRole('textbox', { name: 'Nomor Cavity' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cavity 1-1' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '2' }));
    expect(screen.getByRole('button', { name: 'Cavity 1-5' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'TR KAI 2 - EX' }));
    expect(screen.getByRole('button', { name: 'Cavity 2-8' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cavity 1-5' })).not.toBeInTheDocument();
  });

  it('logs the Camshaft No. Die picked with the cavity', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[2]);
    await userEvent.click(screen.getByRole('button', { name: '2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cavity 1-6' }));
    await userEvent.type(screen.getByLabelText('Nomor Lot'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    const saved = updateStateMock.mock.calls[0][0];
    expect(saved.entryLogs.at(-1)).toMatchObject({ line: 3, flask: '1-6', die: 2 });
  });

  it('logs the No. Die picked on a BC 2TR NG, and on a BC 1TR Repair', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[1]);
    await userEvent.click(within(screen.getByRole('group', { name: 'Pilih No. Die' })).getByRole('button', { name: '3' }));
    await userEvent.type(screen.getByLabelText('Nomor Lot'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Flask 4' }));
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(updateStateMock.mock.calls[0][0].entryLogs.at(-1)).toMatchObject({ kind: 'defect', line: 2, flask: '4', die: 3 });

    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah Repair' })[0]);
    await userEvent.click(screen.getByRole('option', { name: 'Dakon' }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Pilih No. Die' })).getByRole('button', { name: '1' }));
    await userEvent.type(screen.getByLabelText('Nomor Lot'), '13');
    await userEvent.click(screen.getByRole('button', { name: 'Flask 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(updateStateMock.mock.calls[1][0].entryLogs.at(-1)).toMatchObject({ kind: 'repair', line: 1, flask: '2', die: 1 });
  });

  it('logs a BC NG without a die when none is picked, and shows no die boxes for Crankshaft', async () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[0]);
    await userEvent.type(screen.getByLabelText('Nomor Lot'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Flask 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(updateStateMock.mock.calls[0][0].entryLogs.at(-1)).not.toHaveProperty('die');

    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[3]);
    expect(screen.queryByRole('group', { name: 'Pilih No. Die' })).not.toBeInTheDocument();
  });

  it('files an "Other" defect typed in a different case under the existing spelling', async () => {
    hookReturn = {
      state: { ...stateMock, defectData: { 'Yuzakai Cope': 2 } },
      updateState: updateStateMock,
      isLoading: false,
    };
    render(<ToastProvider><InputPage /></ToastProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Tambah NG' })[0]);
    await userEvent.click(screen.getByRole('option', { name: 'Other' }));
    await userEvent.type(screen.getByLabelText('Defect Lainnya'), 'yuzakai cope');
    await userEvent.type(screen.getByLabelText('Nomor Lot'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Flask 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    const saved = updateStateMock.mock.calls[0][0];
    expect(saved.defectData).toEqual({ 'Yuzakai Cope': 3 });
    expect(saved.entryLogs.at(-1).type).toBe('Yuzakai Cope');
  });

  it('shows no pinned-hour banner by default (real-time input)', () => {
    render(<ToastProvider><InputPage /></ToastProvider>);
    expect(screen.queryByText(/input diarahkan ke jam/i)).not.toBeInTheDocument();
  });

  it('shows a banner naming the pinned hour when one is set', () => {
    hookReturn = { state: { ...stateMock, pinnedHour: '09:00' }, updateState: updateStateMock, isLoading: false };
    render(<ToastProvider><InputPage /></ToastProvider>);
    expect(screen.getByText(/input diarahkan ke jam 09:00/i)).toBeInTheDocument();
  });
});
