# CPAP Data Manager — Render + Supabase (paparan gaya SleepHQ)

Aplikasi web (static site) untuk membaca data kad SD ResMed AirSense 10.

## Cara ia berfungsi
1. Pengguna pilih folder kad SD (`STR.edf` + `DATALOG`) di browser.
2. JavaScript di browser membaca fail EDF dan hanya mengekstrak ringkasan:
   - **STR.edf:** tempoh guna, mask on/off, AHI/AI/HI, **tetapan mesin** (mod, EPR, julat tekanan, ramp).
   - **PLD.edf (2 saat):** tekanan topeng, tekanan EPR, tekanan sasaran, leak, kadar pernafasan, isi padu tidal, ventilasi minit, snore, flow limitation. Daripada data penuh ini dikira **min / median / 90% / 95% / maks / purata** setiap malam, dan graf disimpan sebagai **purata setiap 1 minit**.
   - **EVE.edf:** setiap apnea (OA, CA, UA), hypopnea dan RERA dengan masa dan tempoh.
   - **CSL.edf:** tempoh Cheyne-Stokes (jika ada).
3. Hanya ringkasan itu dihantar ke Supabase. Fail `.edf` mentah **tidak** dimuat naik.

Saiz: kira-kira 20–30 KB satu malam, jadi 10 tahun ≈ 70–110 MB (had pelan percuma Supabase ialah 500 MB). Untuk lebih kecil, ubah `SERIES_STEP` di bahagian atas skrip `public/index.html` (2 = separuh saiz, 5 = satu perlima).

## Paparan (gaya SleepHQ)
Tab: **Dashboard, Daily, Compare, Import SD card, Report, Patients**. Tema kebiruan (cerah dan gelap mengikut tetapan peranti).

- **Dashboard:** skor terapi (0-100: penggunaan 40, AHI 30, leak 20, topeng ditanggalkan 10; anggaran kami sendiri, **bukan** skor SleepHQ atau myAir), pemerhatian automatik dalam ayat biasa (patuhan 4 jam / 70% malam, AHI dan trend, jenis peristiwa dominan, apnea pusat, leak tinggi, tekanan mencecah had maksimum, malam terbaik / terburuk), kalendar berwarna mengikut guna / AHI / leak (klik hari untuk buka malam itu), dan perbandingan dengan tempoh sebelumnya.
- **Daily:** skor malam, pemerhatian, carta peristiwa + tekanan + leak. Butang *Show all signals* untuk kadar pernafasan, isi padu tidal, ventilasi minit, snore dan flow limitation. Zum 4 jam / 2 jam / 1 jam / 30 minit dengan penggelongsor, butang ← → untuk malam sebelum / seterusnya, jadual peristiwa, tetapan mesin dan statistik isyarat. Butang **Daily report (PDF)** menjana laporan 2 halaman untuk malam itu.
- **Garisan kursor (crosshair):** gerakkan tetikus pada mana-mana graf Daily dan satu garisan menegak muncul serentak pada semua graf. Di tajuk setiap graf, nilai pada masa itu dipaparkan (cth. "15:04 · Mask 8.6 · EPR 7.0 · Target 7.0"). Apabila tetikus keluar, baris purata / P95 / maks dipaparkan semula. Pada skrin sentuh, seret jari.
- **Compare:** banding dua julat tarikh bersebelahan dengan perubahan dan peratus, serta carta peristiwa A lawan B.

SleepHQ ialah perkhidmatan berasingan dengan algoritma sendiri. Gaya ini terinspirasi oleh susun atur dan jenis ringkasan yang serupa, bukan salinan; skor dan pemerhatian dikira oleh aplikasi ini. Pemerhatian bukan nasihat perubatan.

## Tab Report (laporan klinik, boleh cetak / simpan PDF)
Pada tab Report ada pilihan **Format** (lalai ialah gaya AirView):
- **Detailed summary (7 sections):** laporan ringkasan 7 bahagian (di bawah).
- **Compliance and therapy (AirView-style layout):** laporan klinik 4 halaman, disusun mengikut contoh *AirView Report Guide* (Compliance Report, Therapy Report: CPAP/APAP, Detailed Report). Halaman 1 **Compliance Report:** pesakit (nama, ID, DOB, umur), jalur Usage (hari guna, ≥ 4 jam, < 4 jam, jam guna, purata dan median), jalur peranti (no. siri, mod, min/max tekanan, EPR, tahap EPR, jenis mask, tiub), jalur Therapy (tekanan, leak, AI/HI/AHI, Apnea Index tengah/obstruktif/tidak diketahui, Cheyne-Stokes) dan graf "Usage - hours" (hijau 4 jam atau lebih, merah kurang dari 4 jam). Halaman 2 **Therapy Report:** empat graf bertindan setiap malam (Usage, Leak persentil ke-95 dengan garisan 24 L/min, Pressure persentil ke-95, AHI bertindan AI dan HI) dengan panel statistik di kiri. Halaman 3 **Detailed Report:** malam terakhir (statistik, graf tekanan dengan garisan tetapan min/max, graf leak dengan garisan 24, garis masa peristiwa Hypopnea / Central / Obstructive / RERA / Unknown). Halaman 4: jadual data harian. Tiada SpO₂ kerana kita tiada data oksimetri. Ini **bukan dokumen rasmi ResMed AirView**, tiada logo ResMed, dan tidak disahkan oleh ResMed.

Pilih julat tarikh, tekan **Generate**, kemudian **Print / Save as PDF**. Laporan ada 7 bahagian dan pecah halaman dengan kemas. Dalam PDF, footer setiap halaman dibuang dan halaman 1 muat sepenuhnya (termasuk tetapan terkini):
1. **Therapy summary:** nama / tarikh lahir, berapa malam berturut-turut ≥ 4 jam dan AHI < 5, "Worth raising with your doctor", patuhan (nota Medicare 4 jam / 70%), kad ringkasan (AHI, patuhan, guna median, leak, tekanan avg/P95, kadar pernafasan, isi padu tidal, peristiwa dominan) dan tetapan terkini.
2. **Findings:** item WATCH / NOTE (lonjakan leak, kadar pernafasan di luar 12–20, AHI ≥ 5, di bawah 4 jam, apnea pusat dominan, sebaran tekanan, leak biasa di bawah 24), "What's going well", "Nights that stood out" dan **Questions for your doctor** yang dijana daripada item WATCH.
3. **Period finding + Event distribution + Period trends** (dengan sparkline dan arah) dan **Most recent night** (jadual peristiwa, masa dalam apnea, leak/tekanan/pernafasan/isi padu/snore/flow limitation: purata, P95, maks).
4. **Nightly log:** setiap malam dengan bar skala AHI 0–5, jam, leak, P95, tekanan, peristiwa; median tempoh.
5. **Machine settings:** tetapan terkini dan **perubahan tetapan sepanjang tempoh**.
6. **Kalendar 90 malam** (AHI < 5 / 5–15 / 15–30 / 30+, boleh dibaca dalam cetakan hitam putih).
7. **Time-series malam terkini:** tekanan, leak (garisan 24 L/min dan minit di atasnya), kadar pernafasan (jalur rujukan 12–20), serta penafian.

Nama peranti dalam laporan datang daripada medan **Device model** pada tab Patients (cth. "AirSense 10 AutoSet").
### Jenis mask dan tetapan mesin
Laporan kini menyatakan **Mask type** (cth. "Nasal") di halaman 1, pada baris tetapan terkini, dan pada halaman Machine settings, bersama sumbernya.
- Mesin tidak mengesan mask sebenar. Ia hanya merekod pilihan **Settings > Accessories > Mask** (Full Face / Nasal / Pillows). Aplikasi menukar kod nombor `S.Mask` kepada nama.
- **Cara paling pasti:** pada tab **Patients** > edit pesakit > **Mask type**, pilih Nasal / Full face / Nasal pillows. Pilihan ini diutamakan dalam laporan dan sumbernya ditulis "entered in the patient profile". Jika berbeza daripada tetapan mesin, laporan menyatakan kedua-duanya.
- **Tube type:** pilih SlimLine (15 mm) / Standard (19 mm) / 3 m pada profil pesakit (semak di mesin: Settings > Accessories > Tube Type). Kod tiub daripada mesin tidak dipaparkan kerana maknanya belum disahkan. Jika tiada pilihan, baris Tube tidak dipaparkan.
- Jalankan semula `schema.sql` (menambah lajur `patients.mask_type` dan `patients.tube_type`).
- Pemetaan kod ke nama (0 = Nasal pillows, 1 = Full face, 2 = Nasal) berdasarkan ingatan format OSCAR, **belum disahkan dengan sumber rasmi**. Semak baris Mask pada laporan pertama dengan skrin mesin anda; jika salah, pilih Mask type di profil pesakit. Kod yang tidak dikenali (cth. jenis tiub) dipaparkan sebagai "code N", bukan diteka.

## Yang BELUM ada berbanding OSCAR
- **Gelombang aliran (flow waveform, 25 Hz dari fail BRP):** tidak disimpan kerana satu malam ≈ 2 juta titik (beratus MB untuk setahun). Beritahu jika mahu pilihan "lihat gelombang aliran daripada kad SD tanpa simpan".
- **Leak:** panduan AirView menyatakan nilai leak ResMed ialah *unintentional leak* (leak selepas ventilasi topeng ditolak). Aplikasi memaparkan nilai yang sama seperti di mesin; ia tidak mengira semula.
- Oksimetri (SAD.edf), dan bar penanda peristiwa pada gelombang aliran.

## Struktur
```
render.yaml        konfigurasi Render (static site)
build.js           tulis public/config.js, muat turun pustaka (vendor), pasang CSP
schema.sql         jadual + keselamatan Supabase
public/index.html  aplikasi penuh
public/config.js   diganti semasa build
public/vendor/     supabase-js dan Chart.js (dimuat turun semasa build, tidak masuk Git)
public/_headers    header keselamatan (untuk hos yang membaca fail ini)
```

## Langkah 1: Supabase
1. Buat projek di supabase.com.
2. *SQL Editor* → *New query* → tampal seluruh `schema.sql` → *Run*.
   **Jika sudah jalankan versi lama:** jalankan semula fail ini. Ia selamat dan hanya menambah lajur baharu (event count, statistik, tetapan). Data lama kekal, tetapi untuk dapat graf penuh bagi malam lama, import semula kad SD dengan "Only import nights not already saved" **dinyahtanda**.
3. *Authentication* → *Providers* → Email: untuk ujian pantas, matikan *Confirm email*.
4. *Project Settings* → *API*: salin **Project URL** dan kunci **anon / publishable**. Jangan guna `service_role` atau `secret` (build menolaknya).

## Langkah 2: Render
1. Muat naik folder ini ke repositori GitHub.
2. Render → *New* → *Blueprint* → pilih repositori (membaca `render.yaml`). Atau *New* → *Static Site*: Build Command `node build.js`, Publish Directory `public`.
3. Isi Environment Variables: `SUPABASE_URL` dan `SUPABASE_ANON_KEY` (kunci anon atau publishable sahaja; `build.js` menolak kunci `service_role` dan `sb_secret_`).
   Semasa build, `build.js` memuat turun `supabase-js@2.45.4` dan `chart.js@4.4.1` dari jsDelivr ke `public/vendor/`, jadi build memerlukan akses internet keluar. Jika muat turun gagal, build berhenti dan laman lama kekal.
4. *Deploy*, kemudian letak URL Render di Supabase → Authentication → URL Configuration → Site URL.

### Jika pautan pengesahan emel gagal
1. Supabase > Authentication > URL Configuration: isi **Site URL** dengan URL Render anda (cth. `https://nama-app.onrender.com`) dan tambah URL yang sama di **Redirect URLs**. Jika Site URL masih `http://localhost:3000`, pautan dalam emel akan gagal.
2. Pautan hanya sah sekali dan luput dalam masa singkat. Sesetengah aplikasi emel membukanya dahulu dan menghabiskan pautan itu ("otp_expired"). Cuba log masuk dengan emel dan kata laluan; akaun mungkin sudah disahkan.
3. Untuk ujian pantas, matikan **Confirm email** di Authentication > Providers > Email.
Aplikasi kini menghantar alamat laman semasa sebagai `emailRedirectTo` dan memaparkan mesej jelas jika pautan luput.

## Langkah 3: Guna
1. Buat akaun, tambah **Patient**.
2. **Import SD card** → pilih folder kad SD → *Read files* → semak pratonton (termasuk anggaran KB satu malam) → *Save to Supabase*.
3. Import semula pada masa depan selamat: hanya malam baharu ditambah.

Kad SD hanya menyimpan data terperinci untuk tempoh terhad, jadi import secara berkala (cth. sebulan sekali).

## Keselamatan
**Dalam kod:**
- Row Level Security aktif: setiap akaun hanya nampak pesakitnya sendiri. Kunci anon memang boleh didedahkan kepada browser.
- Pustaka JavaScript dihos sendiri (versi tetap), bukan dimuat dari CDN semasa laman dibuka, jadi CDN yang dikompromi tidak boleh menyuntik skrip.
- `build.js` memasang Content Security Policy: hanya skrip dari laman sendiri dan satu skrip inline (dikunci dengan hash) boleh berjalan, dan sambungan rangkaian hanya ke projek Supabase anda. Header tambahan (`X-Frame-Options`, `nosniff`, HSTS, `Referrer-Policy`, `Permissions-Policy`) ada dalam `render.yaml`.
- Pendaftaran akaun baharu memerlukan kata laluan sekurang-kurangnya 10 aksara dengan huruf dan nombor, bukan kata laluan biasa dan tidak mengandungi nama emel. Log masuk akaun lama tidak terjejas.

**Anda perlu tetapkan di Supabase (tidak boleh dibuat oleh aplikasi):**
1. *Authentication > URL Configuration*: Site URL dan Redirect URLs hanya domain anda.
2. *Authentication > Providers > Email*: naikkan *Minimum password length* kepada 10 atau lebih, dan aktifkan *Leaked password protection* jika pelan anda menyokongnya.
3. Aktifkan MFA jika tersedia, dan matikan pendaftaran terbuka (*Allow new users to sign up*) apabila semua pengguna sudah dibuat.
4. Sandaran: pelan percuma tidak menjamin sandaran automatik, jadi eksport data berkala.
5. Ini data kesihatan. Dapatkan persetujuan pesakit jika bukan data sendiri, dan semak keperluan undang-undang tempatan (di Malaysia, PDPA 2010).

**Belum ada:** MFA dalam aplikasi, log audit akses, dan ujian penembusan.

## Nota
- Diuji dengan fail EDF sintetik mengikut format ResMed dan data Supabase tiruan. Cuba dengan kad sebenar dan banding beberapa malam dengan OSCAR. Label isyarat, unit (leak L/s, isi padu L) dan nama peristiwa ialah tempat yang paling mungkin berbeza antara firmware.
- Paparan dalam Bahasa Inggeris. Boleh ditukar ke Bahasa Melayu jika perlu.
- Alat paparan data, bukan alat diagnosis.
