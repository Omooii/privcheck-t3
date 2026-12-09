# PrivCheck — demo script (supporting demo for AgentPay)

Format: Tatang presenter inset + real screen, simple English narration in
short takes, Indonesian meaning under each line. No fake lip-sync.
Record only from the real deployment, and say on camera which mode is
shown. **Pick exactly one opening line** after checking `/api/health`:

- If `t3Live:true` → use the **LIVE** lines.
- If `t3Live:false` → use the **PREVIEW** lines. Never mix them.

Length target: 60–90 seconds.

## Script

**1. Framing (0:00–0:10)** — AgentPay title/repo on screen.
> "AgentPay is our main product. PrivCheck is a supporting demo."
> *AgentPay produk utama kami. PrivCheck adalah demo pendukung.*
> "It checks private documents before an agent uses them."
> *PrivCheck memeriksa dokumen pribadi sebelum dipakai agent.*

**2. Session (0:10–0:25)** — open the public URL, click connect.
> LIVE: "This is a live Terminal 3 sandbox session. One service DID, shown masked."
> *Ini sesi live Terminal 3 sandbox. Satu DID layanan, ditampilkan ter-mask.*
> PREVIEW: "This is local-preview mode. It is not a live Terminal 3 identity."
> *Ini mode local-preview. Ini bukan identitas live Terminal 3.*

**3. Check a dummy document (0:25–0:50)** — paste the built-in sample
(dummy data only, never a real document), run the check.
> "Emails, phone numbers, and secrets are masked first."
> *Email, nomor telepon, dan secret di-mask lebih dulu.*
> "Then a simple rule-based score gives clear fixes. No AI model is called."
> *Lalu skor berbasis aturan memberi perbaikan yang jelas. Tidak ada model AI yang dipanggil.*
> "Raw text is not stored."
> *Teks asli tidak disimpan.*

**4. Audit proof (0:50–1:10)** — show result panel, then
`/api/audit/verify` and `/api/analytics`.
> "Every check enters a SHA-256 audit chain. Here, the chain is valid."
> *Setiap pemeriksaan masuk rantai audit SHA-256. Di sini rantainya valid.*
> "Credits used by PrivCheck: zero. We do not fake traction."
> *Kredit yang dipakai PrivCheck: nol. Kami tidak memalsukan traction.*

**5. Close (1:10–1:25)** — repo + health URL on screen.
> "PrivCheck supports AgentPay with private, verifiable checks."
> *PrivCheck mendukung AgentPay dengan pemeriksaan yang privat dan terverifikasi.*
> "Code and honest status are in the GitHub repo."
> *Kode dan status jujurnya ada di repo GitHub.*

## Recording checklist

- [ ] `/api/health` checked right before recording; LIVE/PREVIEW lines
      match it.
- [ ] Dummy document only; no real PII, no env-var screen, no API key
      anywhere on screen.
- [ ] Masked DID only; never show a full DID or secret.
- [ ] Numbers spoken match the screen (`liveT3CreditsUsed` 0,
      `serviceDidCount` as shown, ledger persistence named if analytics
      is shown: memory-ephemeral on Vercel/Workers).
- [ ] Captions match narration; no "unique users", "credits consumed",
      or "AI scoring" wording.
