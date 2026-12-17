# Chrome Web Store Listing — Monev MagangHub Generator

> Last Updated: 2026-12-17

## Store Listing

**Extension Name** [REQUIRED]
Monev MagangHub Generator
<!-- Catatan Trademark CWS: Sebelum submit publik, pertimbangkan nama seperti "Asisten Laporan Harian untuk Monev MagangHub (Unofficial)" agar tidak dianggap menyamar sebagai ekstensi resmi Kemnaker. Pastikan nama di manifest.json persis sama dengan nama di store listing. -->

**Short Description** [REQUIRED]
Generate laporan harian Monev MagangHub sesuai jadwal kurikulum (AI & Offline). Pengiriman tetap manual oleh pengguna.

**Detailed Description** [REQUIRED]
Bantu menyusun draf laporan harian Monitoring & Evaluasi (Monev) MagangHub sesuai jadwal kurikulum magang Anda — cepat, rapi, dan tetap dalam kendali penuh Anda sebelum dikirim.

Fitur Utama:
Membaca jadwal dan daftar materi kurikulum langsung dari halaman Kurikulum MagangHub beserta rentang tanggal tiap periode.
Memilih topik kurikulum secara otomatis sesuai tanggal laporan harian agar isi laporan berbeda dan relevan setiap hari.
Mengisi ketiga kolom wajib (Uraian aktivitas, Pembelajaran yang diperoleh, dan Kendala yang dialami) dengan panjang teks di atas batas minimal 100 karakter.
Mendukung mode AI online (Kenari AI, Google Gemini, OpenAI, Groq, OpenRouter dengan API key milik pengguna sendiri) maupun mode offline tanpa API key.
Menyediakan tombol Variasi untuk membuat pilihan kalimat lain serta input catatan singkat harian.
Pengiriman laporan selalu dilakukan secara manual oleh pengguna setelah meninjau dan mengedit hasil draf.

Cara Menggunakan:
1. Buka halaman Kurikulum pada portal MagangHub, lalu klik Scan Kurikulum agar daftar materi dan tanggal periode tersimpan di browser Anda.
2. (Opsional) Masuk ke tab Pengaturan untuk memasukkan API key AI pilihan Anda (Kenari AI, Gemini, atau OpenAI-compatible) atau langsung gunakan mode Offline.
3. Buka halaman form laporan harian Monev MagangHub, klik Generate & Isi Form, periksa kembali isi ketiga kolom, lalu kirim secara manual.

Privasi & Keamanan:
Ekstensi ini bersifat tidak resmi (unofficial) dan tidak berafiliasi dengan Kemnaker. Semua daftar kurikulum, pengaturan, dan API key disimpan secara lokal di browser Anda. Tidak ada data yang dikirim ke server pengembang. Jika Anda mengaktifkan mode AI, hanya topik kurikulum dan catatan singkat hari ini yang dikirim langsung ke penyedia AI yang Anda pilih menggunakan API key Anda sendiri.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Generates daily internship report drafts for the MagangHub Monev form based on the user's saved curriculum schedule.

**Primary Language** [REQUIRED]
Indonesian

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 or 640×400 | ⬜ Not created | `store-assets/screenshot-1-form.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Not created | `store-assets/screenshot-2-kurikulum.png` |
| Screenshot 3 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Not created | `store-assets/screenshot-3-settings.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 | ⬜ Not created | `store-assets/promo-small.png` |

### Screenshot Notes
- Screenshot 1: Tampilan toolbar generator di atas form laporan harian Monev MagangHub dengan 3 field terisi rapi.
- Screenshot 2: Tampilan Popup tab Kurikulum yang menampilkan daftar materi lengkap dengan rentang tanggal hasil scan.
- Screenshot 3: Tampilan Popup tab Pengaturan (sensor/kosongkan API key sebelum mengambil screenshot!).

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `activeTab` | permissions | Displays the rounded floating assistant panel on the currently active tab only when the user clicks the extension toolbar icon, without requiring broad all-sites host permissions. |
| `alarms` | permissions | Schedules the optional daily attendance reminder (disabled by default) at the user's chosen time so it continues working reliably when the service worker is idle. |
| `notifications` | permissions | Displays an optional OS system notification when the user enables the attendance reminder with System or Both mode; clicking it opens the MagangHub attendance history page. When the MagangHub PWA window is open, the notification is instead posted from the PWA tab itself (Web Notification API) so the click is handled inside the PWA context. |
| `storage` | permissions | Stores the user's scanned/manual curriculum topics, daily report history (to avoid repetitive phrasing), and preferred generator settings locally in the browser. |
| `tabs` | permissions | Checks whether the active tab is a MagangHub page so the popup can show form readiness status and send fill/scan actions to the active tab. |
| `scripting` | permissions | Injects the form-filling and curriculum-scanning helper into already-open MagangHub tabs when the user clicks Scan or Generate from the popup without requiring a manual page reload. |
| `https://*.maganghub.kemnaker.go.id/*` | host_permissions | Detects the three daily report fields on the Monev MagangHub form and scans curriculum topics from the MagangHub curriculum page. |
| `https://*/*`, `http://*/*` | optional_host_permissions | Requested only if the user explicitly enables the "Automatic in-tab popup reminder" option, so the scheduled attendance reminder toast can appear on whichever webpage tab is currently active. |
| `https://kenari.id/*`, `https://*.kenari.id/*` | host_permissions | Optional AI provider: sends the selected curriculum topic to Kenari AI when the user configures their own Kenari API key. |
| `https://generativelanguage.googleapis.com/*` | host_permissions | Optional AI provider: sends the selected curriculum topic to Google Gemini API when the user configures their own Gemini API key. |
| `https://api.openai.com/*`, `https://api.groq.com/*`, `https://openrouter.ai/*` | host_permissions | Optional OpenAI-compatible AI providers: sends the selected curriculum topic when the user configures their own API key for one of these services. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes (only website content from the user's MagangHub curriculum page when initiated by the user; stored locally and sent only to the user's chosen AI provider if AI mode is enabled).

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | - | No |
| Health info | No | No | - | No |
| Financial info | No | No | - | No |
| Authentication info | No (user's own AI API key stays local) | Sent only as Bearer/key header to the user's chosen AI provider | Authenticating user's own AI requests | No |
| Personal communications | No | No | - | No |
| Location | No | No | - | No |
| Web history | No | No | - | No |
| User activity | No | No | - | No |
| Website content | Yes (curriculum topics when scanned) | Only the active curriculum topic is sent to the user's selected AI provider if AI mode is enabled | Generating daily report drafts matching the curriculum | Only to the AI provider explicitly chosen by the user |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`[ISI URL PRIVACY POLICY PUBLIK — misal GitHub Pages atau Notion publik]`

## Distribution

**Visibility**: Public (atau Unlisted jika hanya ingin dibagikan lewat link ke teman-teman magang)
**Regions**: Indonesia (atau All regions)

## Developer Info

**Publisher Name** [REQUIRED]
`[Nama Developer / Organisasi]`

**Contact Email** [REQUIRED]
`[Email aktif yang dipantau]`

**Support URL / Email** [RECOMMENDED]
`[Link GitHub Issues atau email support]`

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.6 | 2026-12-17 | OS reminder notification is posted from the MagangHub PWA tab when it is open (Web Notification API with on-show verification and chrome.notifications fallback). Clicking it navigates the PWA in-place to Riwayat; on macOS the app window cannot be raised via chrome.windows, so a replacement window is recreated in the foreground. Fallback routing prefers an open PWA over spawning duplicate browser tabs. | Draft |
| 1.0.5 | 2026-12-16 | PWA floating launcher, selectable tab/system/both presensi reminder channels, scheduled reminder with missed-reminder recovery, and PWA-aware Riwayat navigation. | Draft |
| 1.0.4 | 2026-12-15 | Improved natural formal Indonesian tone, date-aware curriculum scheduling, Kenari AI / Gemini / OpenAI-compatible support, and collapsible form toolbar | Draft |

## Review Notes

### Known Issues / Limitations
- Users must supply their own AI API key for online AI mode, or use the built-in offline generator with zero setup.
- Never auto-submits forms; users always review and click Submit manually.
- Unofficial helper extension — clearly state "Unofficial" in the store listing to avoid trademark/impersonation rejection.
