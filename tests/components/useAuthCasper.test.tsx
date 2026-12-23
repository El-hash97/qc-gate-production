import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/utils/basePath', () => ({ BASE_PATH: '/qcgate', withBase: (p: string) => p }));

import { AuthProvider, useAuth } from '@/hooks/useAuth';

function Probe() {
  return <span>{useAuth().authed ? 'masuk' : 'terkunci'}</span>;
}

describe('useAuth di bawah CASPER', () => {
  it('needs no second login under /qcgate', () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    expect(screen.getByText('masuk')).toBeInTheDocument();
  });
});
