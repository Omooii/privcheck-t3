# Deploy PrivCheck — langkah manual Tatang (Vercel gratis / Docker)

> **AgentPay adalah produk utama. PrivCheck adalah demo pendukung** untuk
> Terminal 3. Deadline submit: **24 Dec 2026, 22:59 WIB**.
>
> Aturan aman: `T3N_API_KEY` dan `PRIVCHECK_PREVIEW_SALT` hanya diisi
> Tatang sendiri di dashboard host. **Jangan kirim nilainya ke chat, jangan
> commit ke GitHub, jangan screenshot layar environment variable.**
> Screenshot yang boleh dikirim ke Boone hanya hasil `/api/health`
> (DID di sana sudah ter-mask).

Status jujur (9 Dec 2026 malam): standalone Workers masih
`t3Live:false` local-preview. Live Terminal 3 **sudah terbukti di
integrasi AgentPay** (https://agent-pay-mainnet.vercel.app/api/terminal3/status
`t3Live:true` sandbox, snapshot kredit measured, konsumsi tidak
diklaim; analisis PrivCheck di server AgentPay, bukan enclave, teks
tidak dikirim ke Terminal 3). Deploy standalone di bawah sekarang
**opsional**, bukan syarat submit.

## Environment variable yang tepat

| Nama | Nilai | Keterangan |
| --- | --- | --- |
| `T3N_API_KEY` | *(rahasia, isi sendiri)* | Kunci Terminal 3 dari https://www.terminal3.io/claim-page — server-side saja |
| `PRIVCHECK_PREVIEW_SALT` | *(rahasia, isi sendiri)* | Acak panjang, minimal 16 karakter (pakai 32+). Tanpa ini di production, pseudonym preview gagal tertutup (fail-closed) |
| `T3N_ENV` | `sandbox` | Jaringan tes publik. Jangan ganti ke `production` tanpa keputusan baru |
| `PRIVCHECK_LEDGER_MODE` | `memory` **hanya di Vercel/Workers** | Ledger jadi memory-ephemeral (reset saat function restart). Di Docker dengan volume: **jangan set** / kosongkan |
| `LEDGER_PATH` | `/app/data/traction-ledger.json` **hanya di Docker** | Di Vercel jangan set |
| `PORT` | *(biasanya diisi host)* | Docker menghormati `PORT` dari host; default 3000 |

Cara membuat salt dari HP: buka password manager / generator password,
buat password acak 32+ karakter, tempel langsung ke kolom
`PRIVCHECK_PREVIEW_SALT` di dashboard. Tidak perlu dihafal dan tidak
perlu disimpan di chat. Kalau bingung, berhenti dan tanya Boone —
**tanpa mengirim nilainya**.

## Jalur 1 — Vercel (gratis, coba ini dulu)

Satu langkah dalam satu waktu. Berhenti dan kirim screenshot (tanpa layar
secret) kalau ada tampilan yang berbeda.

1. Buka https://vercel.com/new lalu login dengan akun GitHub Tatang
   (`Omooii`). Kalau diminta bayar / upgrade: **berhenti**, jangan bayar.
2. Pilih **Import** untuk repo `Omooii/privcheck-t3`
   (https://github.com/Omooii/privcheck-t3). Kalau repo tidak muncul,
   izinkan Vercel mengakses repo itu saja di pengaturan GitHub App Vercel.
3. Di layar konfigurasi: Framework Preset harus **Next.js**, Root
   Directory `./` (kosong/default). Build/install command biarkan
   mengikuti `vercel.json` (`npm run build` / `npm ci`).
4. **Sebelum klik Deploy**, buka bagian **Environment Variables** dan
   tambahkan 4 variabel ini satu per satu, scope **Production** saja:
   `T3N_API_KEY`, `PRIVCHECK_PREVIEW_SALT`, `T3N_ENV=sandbox`,
   `PRIVCHECK_LEDGER_MODE=memory`.
   (Preview deployment sengaja tidak diberi secret; jangan pakai URL
   preview untuk demo.)
5. Klik **Deploy**, tunggu sampai status selesai. Catat domain
   production-nya, contoh `https://privcheck-t3-….vercel.app`.
6. Buka `https://<domain>/api/health` dan cocokkan checklist verifikasi
   di bawah. Kirim screenshot health itu ke Boone.
7. Kalau `t3Live:true`: buka `https://<domain>/`, klik connect session,
   lalu jalankan satu analisis dokumen **dummy** (jangan dokumen asli /
   PII asli). Setelah itu cek `https://<domain>/api/analytics` dan
   `https://<domain>/api/audit/verify`.
8. Kalau `t3Live:false`: **jangan klaim live**. Screenshot `/api/health`
   saja (terlihat `note` berisi `stage:…`), kirim ke Boone. Jangan ubah
   environment variable berkali-kali dan jangan tempel kunci ke chat.

Catatan Vercel: ledger `memory-ephemeral` — angka analytics bisa reset
saat function restart. Itu harus dikatakan apa adanya ke juri, bukan
disebut traction permanen. SDK WASM asset tracing di serverless Vercel
belum terverifikasi untuk app ini; kalau health tetap `stage:wasm-load`
atau `stage:sdk-import`, jalur berikutnya adalah Docker/Node, bukan
membayar host.

## Jalur 2 — Docker / Node host (ledger persisten)

Untuk host Node yang sudah Tatang punya/ setujui. Jangan beli host berbayar
untuk ini tanpa keputusan terpisah.

```bash
docker build -t privcheck-t3 .
docker run -d --name privcheck-t3 \
  --env-file ./privcheck.env \
  -v privcheck-data:/app/data \
  -p 3000:3000 \
  privcheck-t3
```

Isi `privcheck.env` (file lokal di host, **jangan commit**, jangan kirim
ke chat):

```text
T3N_API_KEY=<isi sendiri di host>
PRIVCHECK_PREVIEW_SALT=<acak 32+ karakter, isi sendiri di host>
T3N_ENV=sandbox
LEDGER_PATH=/app/data/traction-ledger.json
```

Jangan set `PRIVCHECK_LEDGER_MODE=memory` di Docker — volume
`privcheck-data` di `/app/data` yang membuat ledger persisten. Container
jalan sebagai user non-root `node`, ada healthcheck ke `/api/health`, dan
menghormati `PORT` dari host.

## Checklist verifikasi `t3Live:true`

Deploy hanya boleh disebut live kalau **semua** ini terlihat di
`/api/health` pada domain production:

- [ ] `ok:true`
- [ ] `t3Live:true`
- [ ] `t3Mode:"t3-live-sandbox"`
- [ ] `t3Did` terisi dan ter-mask (bukan `null`, bukan DID penuh)
- [ ] `note` **tidak** berisi `stage:…` / `local-preview`
- [ ] `credits.status` tercatat apa adanya: `"measured"` berarti snapshot
      saldo akun terbaca; `"unavailable"` berarti sesi live tapi snapshot
      gagal dibaca. Keduanya **bukan** bukti kredit terpakai oleh
      PrivCheck — `liveT3CreditsConsumed` tetap `0`.
- [ ] `ledgerPersistence` sesuai host: `"memory-ephemeral"` di
      Vercel/Workers, `"filesystem"` di Docker bervolume.

Lalu bukti pendukung:

- [ ] Homepage menampilkan tag live dan DID ter-mask setelah connect.
- [ ] Satu analisis dokumen dummy selesai: PII ter-mask, skor keluar,
      `liveT3CreditsUsed` tetap `0`.
- [ ] `/api/analytics`: `serviceDidCount` 0/1 (satu DID layanan server,
      **bukan** unique user), `previewPseudonymCount` terpisah,
      `chainValid:true`.
- [ ] `/api/audit/verify`: `chainValid:true`, `chainVerification:"full"`.

Kalau satu saja gagal: status tetap local-preview / belum terbukti.
Tulis apa adanya di submission, jangan dibulatkan jadi klaim live.

## Kalau kunci bocor

Hapus/rotate `T3N_API_KEY` di Terminal 3, hapus variabelnya dari host,
redeploy, dan beri tahu Boone. Jangan pakai kunci yang pernah terkirim ke
chat atau ter-commit.
