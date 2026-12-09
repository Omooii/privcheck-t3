# PrivCheck — demo script (supporting demo inside AgentPay)

Published demo video: https://youtube.com/shorts/ZBNpD_WfZ70

Format: Tatang presenter inset + real screen, simple English narration,
short takes, Indonesian meaning under each line. No fake lip-sync.
Length: 60–90 seconds. Record from the **live AgentPay deployment**
(https://agent-pay-mainnet.vercel.app), not the standalone Workers
local-preview. Check `/health` and `/api/terminal3/status` right
before recording; if `t3Live` is not `true`, stop and fix the script.

## Script

**1. Framing (0:00–0:12)** — AgentPay home / title.
> "AgentPay is our main product."
> *AgentPay adalah produk utama kami.*
> "PrivCheck is a supporting demo inside AgentPay."
> *PrivCheck adalah demo pendukung di dalam AgentPay.*

**2. Live Terminal 3 session (0:12–0:30)** — show
`/api/terminal3/status` (`t3Live:true`, sandbox, payments inactive).
> "Terminal 3 sandbox session is live on the server."
> *Sesi sandbox Terminal 3 live di server.*
> "Credit snapshot is measured. Consumption is not claimed."
> *Snapshot kredit terukur. Konsumsi tidak diklaim.*
> "Pi payments are still inactive."
> *Pembayaran Pi masih belum aktif.*

**3. Dummy document check (0:30–0:55)** — PrivCheck card, built-in
dummy sample only, run check.
> "We check a dummy document. No real private data."
> *Kami memeriksa dokumen dummy. Bukan data pribadi asli.*
> "Email and phone number are masked first."
> *Email dan nomor telepon di-mask lebih dulu.*
> "Scoring is simple rules. No AI model is called."
> *Skor memakai aturan sederhana. Tidak ada model AI.*

**4. Honest limits (0:55–1:15)** — result panel.
> "Analysis runs on our server, not in Terminal 3 enclave."
> *Analisis berjalan di server kami, bukan di enclave Terminal 3.*
> "Text is not stored and not sent to Terminal 3."
> *Teks tidak disimpan dan tidak dikirim ke Terminal 3.*
> "Redaction is best effort, not a guarantee."
> *Redaksi adalah upaya terbaik, bukan jaminan.*

**5. Close (1:15–1:30)** — repo + live URL.
> "AgentPay first. PrivCheck supports it with private checks."
> *AgentPay yang utama. PrivCheck mendukung dengan pemeriksaan privat.*

## Recording checklist

- [ ] `/health` = `privcheck:"supporting-demo"`, payments inactive.
- [ ] `/api/terminal3/status` = `t3Live:true`, credits measured /
      consumption not-claimed.
- [ ] Dummy document only; no real PII, no env screen, no API key,
      no full DID on screen.
- [ ] Never say: credits consumed, unique users/DIDs, enclave
      analysis, AI scoring, guaranteed redaction, live Pi payments.
- [ ] Standalone audit-chain/analytics are NOT shown as live AgentPay
      evidence (they exist only in the standalone local-preview repo).
