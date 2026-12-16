# Monev MagangHub Generator (Brave / Chrome Extension)

Ekstensi browser Manifest V3 untuk membantu mengisi laporan harian **Monitoring & Evaluasi (Monev) MagangHub Kemnaker** (`monev.maganghub.kemnaker.go.id`) secara otomatis sesuai kurikulum.

> **Catatan Keamanan & Kontrol Pengguna:** Ekstensi ini **hanya mengenerate dan mengisi** 3 kolom form (*Uraian aktivitas*, *Pembelajaran yang diperoleh*, dan *Kendala yang dialami*). Proses pengecekan akhir dan tombol **Kirim** tetap dilakukan **secara manual** oleh pengguna.

## Fitur Utama

1. **Deteksi Form Otomatis + Toolbar Langsung di Halaman Monev**
   - Otomatis mendeteksi 3 field wajib (`Minimal 100 karakter`) dan menampilkan toolbar generator tepat di atas form (terisolasi dengan Shadow DOM agar tidak merusak tampilan web MagangHub).
   - Dilengkapi penghitung karakter real-time (`>= 100`) dan tombol **🔄 Variasi Lain**.
2. **Baca Kurikulum Otomatis dari Halaman MagangHub**
   - Saat membuka halaman Kurikulum/Silabus di `maganghub.kemnaker.go.id`, ekstensi mendeteksi tabel/daftar kurikulum dan menampilkan tombol **📚 Simpan / Scan Kurikulum**.
   - Topik kurikulum juga bisa ditambah manual, di-paste per baris, atau di-export/import via JSON di tab **Kurikulum**.
3. **Berbeda Setiap Hari & Anti-Monoton**
   - Otomatis memilih topik kurikulum sesuai **Tanggal Laporan** (dan **Tanggal Mulai Magang** jika diisi).
   - Menyimpan riwayat laporan terakhir agar hasil generate harian tidak mengulang kalimat yang sama.
4. **Mode Hybrid (AI API + Fallback Offline)**
   - **AI API**: Mendukung **Google Gemini API** (gratis via Google AI Studio) dan **OpenAI-compatible API** (OpenAI, Groq, OpenRouter).
   - **Offline Lokal**: Tetap bisa langsung dipakai tanpa API key dengan variasi kalimat bahasa Indonesia yang natural dan dijamin **> 100 karakter** di setiap field.

## Cara Install di Brave / Chrome

1. Buka Brave atau Chrome, lalu ketik di address bar:
   - Brave: `brave://extensions`
   - Chrome: `chrome://extensions`
2. Aktifkan **Developer mode** (Mode pengembang) di pojok kanan atas.
3. Klik **Load unpacked** (Muat yang belum dibuka).
4. Pilih folder `monev-maganghub-extension`.
5. (Opsional) Klik ikon puzzle di toolbar browser dan **Pin** ekstensi **Monev MagangHub Generator**.

## Cara Pemakaian

1. **Ambil Kurikulum**:
   - Buka halaman Kurikulum/Silabus program magang kamu di `maganghub.kemnaker.go.id`, lalu klik **Simpan** pada tombol scan yang muncul (atau buka Popup ekstensi → tab **Kurikulum** → klik **Scan Kurikulum dari Halaman Aktif**).
   - Jika kurikulum tidak tampil di web, kamu juga bisa paste langsung daftar topiknya di tab **Kurikulum**.
2. **(Opsional) Konfigurasi AI & Profil**:
   - Buka Popup ekstensi → tab **Pengaturan**.
   - Masukkan **Gemini API Key** (atau OpenAI-compatible) bila ingin teks lebih dinamis dengan AI, atau biarkan kosong untuk memakai **Offline Lokal**.
   - Isi **Posisi/Divisi Magang** dan **Tanggal Mulai Magang** agar pemetaan hari ke topik kurikulum otomatis akurat.
3. **Generate Laporan Harian**:
   - Buka form laporan harian di `monev.maganghub.kemnaker.go.id`.
   - Klik **✨ Generate & Isi Form** langsung dari toolbar di atas form (atau dari Popup ekstensi).
   - Periksa kembali isi ketiga kolom, edit bila perlu, lalu klik **Kirim** secara manual.
