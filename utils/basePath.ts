// Prefix alamat bila web QC Gate dijalankan di bawah sub-path, mis. '/qcgate' di server CASPER
// (next.config.mjs: basePath dari QCGATE_BASE_PATH). Kosong di Vercel / lokal biasa, jadi tidak mengubah apa pun.
// Next sendiri sudah menambah basePath untuk <Link>, router, redirect, dan /_next; yang perlu dibantu hanya
// alamat absolut yang ditulis manual: fetch('/api/...') dan file di public/ (model 3D, video, foto, iframe).
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export function withBase(path: string): string {
  if (!BASE_PATH || !path.startsWith('/') || path.startsWith('//') || path === BASE_PATH || path.startsWith(`${BASE_PATH}/`)) return path;
  return `${BASE_PATH}${path}`;
}

// Satu kali di browser: fetch('/api/...') dan alamat absolut lain milik situs ini ikut diberi basePath.
export function installFetchBasePath(): void {
  if (!BASE_PATH || typeof window === 'undefined') return;
  const w = window as typeof window & { __qcgateFetchBase?: boolean };
  if (w.__qcgateFetchBase) return;
  w.__qcgateFetchBase = true;
  const orig = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string') return orig(withBase(input), init);
    if (input instanceof URL && input.origin === window.location.origin) {
      const u = new URL(input.href);
      u.pathname = withBase(u.pathname);
      return orig(u, init);
    }
    return orig(input, init);
  }) as typeof window.fetch;
}
