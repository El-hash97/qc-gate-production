# Mode sumber CASPER: web QC Gate sebagai visualisasi tanpa input dobel

Angka **OK / NG / Repair / Wait For Judgement**, nama defect, dan jumlah per jam diambil dari **CASPER**:
- QC Gate 2 Input untuk 1TR dan 2TR;
- Finishing Cam/Crank untuk Camshaft dan Crankshaft.

Operator cukup input sekali, di CASPER. Web QC Gate dijalankan di server CASPER dan dibuka lewat `http://<server-casper>/qcgate/dashboard`, sehingga tidak bisa diakses publik.

```
CASPER (S16 / S34) → SQL Server → GET /api/qcgate/summary (kunci, localhost)
                                        ↑
web QC Gate (Next.js, port 3100) ───────┘ ← CASPER meneruskan /qcgate/* ke sini
```

Sisi CASPER ada di repo `casper-react-node`, branch `team1/feat/qcgate-link`, dokumen `docs/qcgate-link/`.

## Perubahan di repo ini

| Commit | Isi |
|---|---|
| `feat(casper)` | `lib/casperSource.ts`: kalau `CASPER_API_URL` diisi, `getProductionState()` mengganti `ok1..ng4`, `wait1..4`, `defectData`/`repairData`/`waitData` (BC dan Shaft), `hourlyData*`, dan `entryLogs` dengan data CASPER. Target, line stop, jam kerja, dan cycle time tetap dari database ini; PIC dan operator juga dari CASPER (lihat Menu Input). `DATABASE_SSL=disable` untuk Postgres lokal. |
| `feat(dashboard)` | Kartu **Wait Judgement**, kolom Wait di Rincian per produk, Total yang ikut menghitung Wait, dan peringatan merah bila CASPER tidak bisa dibaca. Semuanya hanya tampil di mode CASPER. |
| `feat(input)` | Di mode CASPER, penghitung OK/NG/Repair di `/input` disembunyikan dan diganti catatan. Target, line stop, dan data shift tetap bisa diisi. |
| `feat(deploy)` | `basePath` diambil dari `QCGATE_BASE_PATH` (`/qcgate`). `fetch('/api/...')` dan file `public/` ikut diberi basePath. Kalau variabel ini kosong, misalnya di Vercel, tidak ada yang berubah. |

## Pemetaan data

| CASPER | Web QC Gate |
|---|---|
| Product type 1 / 2 / 3 / 4 | line 1 (BC 1TR) / 2 (BC 2TR) / 3 (Camshaft) / 4 (Crankshaft) |
| `FINAL_JUDGEMENT` 1 / 2 / 3 / 4 | OK / NG / Repair / Wait |
| `FINAL_JUDGEMENT` 5 (Lot Out) | **diabaikan** (keputusan tim) |
| Defect + lokasi | `"Kake-Rear"` (nama dan lokasi, keputusan tim) |
| Tanggal dan shift | otomatis, lihat bagian berikutnya |
| jam input CASPER | baris `HH:00` di tabel Hourly |

## Menu Input dan login

- Di bawah `/qcgate` tidak ada login kedua: pengguna sudah login CASPER, jadi Input, History, dan Master Data langsung terbuka (`hooks/useAuth.tsx`). Versi Vercel tetap memakai login lama.
- Menu Input menampilkan OK / NG / Repair, tanggal, shift, PIC, dan operator dari CASPER, hanya baca. PIC = PIC shift itu di `PICS` (`utils/constants.ts`); operator = nama MP yang menginput (`operators` di API CASPER).
- Yang tetap diisi di sini: target, CT, dan line stop, karena CASPER belum punya datanya.

## Tanggal, shift, dan arsip otomatis

Di mode CASPER, tanggal, shift, dan jam kerja (Day/Night) tidak dipilih di `/input` (kolomnya terkunci):

- **Tanggal dan Day/Night** dari jam server sejak pergantian terakhir (07:10 / 19:50 WIB). Shift malam memakai tanggal saat shift itu dimulai, sama dengan hari produksi CASPER.
- **Red/White** dari kode shift terbanyak pada input CASPER di paruh hari itu. Untuk malam, kode shift siang (lembur) dikesampingkan; belum ada input = kebalikan shift siang. `CURRENT_SHIFT` CASPER tidak dipakai karena ditukar Sabtu 22:00, di tengah shift malam.
- **Arsip** saat pergantian shift membaca angka shift yang **baru selesai**. Bila CASPER tidak terbaca, reset ditunda dan dicoba lagi, supaya riwayat tidak hilang.

Batasan: input antara 07:00 dan 07:10 masuk hari produksi baru, jadi tidak ikut arsip shift malam. Bila web mati melewati lebih dari satu pergantian shift, hanya shift terakhir yang diarsipkan (data lengkap tetap di CASPER).

## Pemasangan dengan Docker (VPS uji)

`Dockerfile` di repo ini dipakai service `qcgate` di `docker-compose.yaml` repo `casper-react-node`. `scripts/start-container.sh` membuat tabel, lalu menjalankan web dan pemeriksa reset shift tiap menit (pengganti cron Vercel). PDF memakai Chromium dari paket sistem. Langkah dan env: `docs/deploy-vps.md` bagian 3c di repo CASPER.

## Pemasangan di server CASPER tanpa Docker (dikerjakan pemilik)

1. Pasang **PostgreSQL 16** di server CASPER, lalu buat database `qcgate` dan user khusus.
2. Di folder web QC Gate, buat file `.env.local`:
   ```
   DATABASE_URL=postgresql://<user>:<password>@127.0.0.1:5432/qcgate
   DATABASE_SSL=disable
   RESET_PASSWORD=<password reset shift>
   CRON_SECRET=<acak>
   QCGATE_BASE_PATH=/qcgate
   CASPER_API_URL=http://127.0.0.1:<PORT backend CASPER>
   CASPER_API_KEY=<sama dengan QCGATE_LINK_KEY di backend\.env CASPER>
   ```
3. Jalankan `npm ci`, lalu `node --env-file=.env.local scripts/setup-supabase.mjs` (aman dijalankan berulang), lalu `npm run build`.
4. Jalankan `npx next start -p 3100 -H 127.0.0.1` sebagai service Windows (misalnya NSSM atau Task Scheduler "At startup"). `-H 127.0.0.1` memastikan web hanya bisa dibuka lewat CASPER.
5. Di `backend\.env` CASPER, isi:
   - `QCGATE_LINK_KEY=<acak, panjang>`;
   - `QCGATE_LINK_USERNAME=<user acuan plant>`;
   - `QCGATE_WEB_URL=http://127.0.0.1:3100`.

   Setelah itu restart backend CASPER.
6. Buka `http://<server-casper>/qcgate/dashboard`. Tombol Portal di CASPER mengarah ke alamat ini.
7. Matikan deployment Vercel.

**Catatan:** reset shift otomatis memakai cron Vercel (`vercel.json`), yang tidak berjalan di server sendiri. Dashboard tetap menjalankan reset otomatis jam 07:10 / 19:50 lewat `useAutoReset` selama ada layar yang membuka Dashboard.

## Uji (laptop pengembang)

- Postgres 16 dijalankan di Docker (port 55432). Schema dijalankan **dua kali** tanpa error.
- CASPER dijalankan di port 5102 dan web QC Gate di 3100 dengan `QCGATE_BASE_PATH=/qcgate`. Tanggal shift diatur ke 2026-12-01, Shift Red.
- Di `http://localhost:5102/qcgate/dashboard`, B/C menampilkan:
  - Total 22, OK 7, Repair 7, NG 3, Wait 5;
  - angka itu sama dengan dashboard CASPER: 1TR NG 1, Repair 2, Wait 2; 2TR OK 7, NG 2, Repair 5, Wait 3;
  - Pareto NG/Repair dengan nama `Pin Hole-Cop`, `Kake-Rear`, dan lainnya;
  - tabel Hourly terisi;
  - tidak ada error di console.
- `npx vitest run`: 675 dari 676 lulus. Yang gagal adalah `TypeSelect.test.tsx`, yang sudah gagal sebelum perubahan ini karena tidak memakai file yang diubah.
- `npx tsc --noEmit` bersih.

**Belum diuji:**
- data Camshaft/Crank, karena tanggal uji tidak punya data Cam/Crank;
- halaman Overview 3D di bawah `/qcgate`;
- export PDF di server tanpa Chromium Vercel;
- urutan baris Hourly untuk input jam 00:00–06:59, yang masuk hari produksi sebelumnya.
