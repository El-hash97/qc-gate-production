'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/ToastProvider';
import { ThemeProvider } from '@/hooks/useTheme';
import { AuthProvider } from '@/hooks/useAuth';
import { DashboardSettingsProvider } from '@/hooks/useDashboardSettings';
import { installFetchBasePath } from '@/utils/basePath';

// Di bawah sub-path (/qcgate di server CASPER) fetch('/api/...') perlu diberi basePath; tanpa sub-path tidak berbuat apa-apa.
installFetchBasePath();

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: false, retry: 2 },
    },
  }));

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <DashboardSettingsProvider>
            <ToastProvider>{children}</ToastProvider>
          </DashboardSettingsProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
