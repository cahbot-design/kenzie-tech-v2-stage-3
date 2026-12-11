# MASTER PROMPT BACKUP — KENZIE TECH AI SHORTS STUDIO V2
**Versi Backup:** Final Sync (16 Agen: 12 Agen Video Independen + 4 Agen Kolaboratif FB Content Creator)  
**Prinsip Utama:**  
- **Video Studio:** `ONE CLICK -> ONE TOPIC -> TWO INDEPENDENT AI TEAMS -> TWO FINISHED VIDEOS`  
- **FB Content Creator:** `1 BATCH -> 4 AGEN KOLABORATIF (YUZUKI -> MIZUKI -> HINATA -> KOHARU) -> 1 KONTEN FACEBOOK UTUH SELARAS REELS & SHORTS`  

---

## 1. IDENTITAS DAN TUJUAN APLIKASI
Bangun aplikasi web full-stack bernama **KENZIE TECH AI SHORTS STUDIO V2** sebagai studio produksi konten otomatis berbasis AI dengan 3 divisi operasional:
1. **YouTube Shorts Studio (Sayap Kiri Kantor 3D)** — 6 agen independen.
2. **Facebook Reels Studio (Sayap Kanan Kantor 3D)** — 6 agen independen.
3. **Facebook Content Creator (Area Kolaborasi Depan Kantor 3D)** — 4 agen kolaboratif berurutan untuk memproduksi 1 paket postingan gambar + caption utuh yang selaras dengan proyek Reels & Shorts.

### Prioritas & Batasan Wajib
- Gratis terlebih dahulu (prioritas API & aset publik gratis; fallback berjenjang bila limit/error).
- Ringan dan responsif untuk browser Android maupun PC.
- Otomatis, minim intervensi pengguna (`BUAT 2 VIDEO` untuk 2 video MP4; `GENERATE ALL FACEBOOK CONTENT` untuk 1 postingan FB kolaboratif).
- **Jujur pada status QC**: Dilarang mengklaim proses/QC lulus jika belum memenuhi seluruh kriteria (tidak ada hasil palsu/mock/dummy saat proses gagal).
- **Tanpa Auto-Upload / Tanpa Auto-Publish**: Semua persetujuan upload YouTube Shorts (`SETUJUI UPLOAD`), unduhan MP4, penyalinan metadata Facebook Reels, maupun persetujuan postingan FB Content Creator (`APPROVE`) wajib dilakukan manual oleh pengguna.

---

## 2. ARSITEKTUR TEKNOLOGI & SERVER
### Frontend
- **Stack**: React 19 + Vite + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide Icons + Three.js (`Office3DViewport.tsx` + fallback `Office2DLite.tsx`).
- **Real-time**: EventSource SSE (`/api/events`) mendengarkan `studio:state`, `agent:status`, `message:bus`, `qc:update`, `autoheal:log`, `video:ready`.
- **Navigasi 6 Tab Utama** + 1 CTA Utama (`BUAT 2 VIDEO`):
  1. `Kantor 3D` — Visualisasi kantor 3D 16 karakter anime (bisa beralih ke mode 2D ringan, preset kamera `Overview`, `Sayap YouTube`, `Sayap Facebook`, `FB Creator`, `Fokus Agen`), inspektor agen terpilih, ringkasan grup 4 agen FB Creator, roster 12 agen video, dan 10 saran topik anti-repetisi.
  2. `Produksi & QC` — Panel paralel Sayap Kiri (YouTube Shorts) & Sayap Kanan (Facebook Reels): pemilih proyek, QC 6 tingkat independen, ringkasan naskah & catatan sanitasi klaim, storyboard + hasil QC visual 10 poin per adegan, serta tombol pemulihan manual (`GUNAKAN FRAME TERBAIK`, `COBA PERBAIKAN`, `LANJUTKAN PRODUKSI`, `ULANGI ADEGAN`).
  3. `FB Content Creator` — Panel tunggal kolaborasi 4 agen: dropdown proyek video Reels/Shorts sumber + riwayat batch, CTA `GENERATE ALL FACEBOOK CONTENT`, strip status 4 tahap kolaborasi (`YUZUKI -> MIZUKI -> HINATA -> KOHARU`), preview visual 1080x1080 + unduh gambar + `Ganti Visual`, ringkasan brief fakta/hook/caption final/CTA/hashtag/referensi, editor manual, modal preview ala Facebook, serta tombol `APPROVE` manual.
  4. `Message Bus` — Log komunikasi antar-16 agen real-time dengan filter (`Semua`, `YouTube`, `Facebook Reels`, `FB Creator`, `Studio`).
  5. `Video & Approval` — Pemutar video MP4 720p (`HTTP 206 Range`), thumbnail, tombol `DOWNLOAD MP4`, gerbang preview-sebelum-approve YouTube (`SETUJUI UPLOAD`), serta panel salin metadata Facebook Reels.
  6. `Sistem & Auto-Heal` — Uji diagnostik 6 komponen infrastruktur (`Gemini AI`, `Pencarian Foto Publik`, `FFmpeg`, `FFprobe`, `SQLite`, `SSE`), status cooldown model Gemini, scheduler produksi otomatis (interval 15–1440 menit), log Auto-Heal (maks 2/2), dan checkpoint pipeline.

### Backend & Database
- **Server**: Express.js (`server.ts`) pada `0.0.0.0:3000` (port wajib `process.env.PORT || 3000`), menjalankan Vite middleware saat dev dan `dist/` statis saat production (`NODE_ENV=production`).
- **Database**: SQLite built-in Node 22 (`node:sqlite` `DatabaseSync`) di `storage/kenzie_studio.sqlite` (WAL mode, foreign keys ON) dengan **17 tabel**:
  1. `agents`
  2. `agent_memories`
  3. `projects`
  4. `project_topics`
  5. `scripts`
  6. `storyboards`
  7. `scenes`
  8. `assets`
  9. `audio_tracks`
  10. `subtitles`
  11. `render_jobs`
  12. `quality_checks`
  13. `checkpoints`
  14. `auto_heal_logs`
  15. `message_bus`
  16. `production_history`
  17. `facebook_creator_posts` (termasuk kolom kolaborasi: `project_id`, `project_topic_title`, `fact_brief`, `narrative_hook`, `cta_text`, `visual_concept`, `packaging_notes`, `agent_contributions_json`, dengan migrasi idempoten via `PRAGMA table_info`). *(Total 17 tabel aktif).*
- **Keamanan File**: Semua route penyajian media (`assets`, `thumbnail`, `stream`, `download`, `fb-creators/posts/:postId/image`) memvalidasi `isPathInsideBase` terhadap direktori penyimpanan resmi.

---

## 3. MODEL AI, RISET & KETAHANAN KUOTA (`server/gemini.ts`)
- **SDK**: `@google/genai` (`GEMINI_API_KEY` server-side).
- **Kandidat Model Teks/Multimodal**:
  - `generateStructuredJson`: prioritas `gemini-4-hydrogen` -> fallback `gemini-3.5-flash-lite` dengan retry 3x (backoff `900ms * (attempt + 1)` untuk error transien `503/UNAVAILABLE`).
  - `inspectImageWithVisionQc`: memprioritaskan `gemini-3.5-flash-lite` terlebih dahulu (cepat & kuota harian lebih longgar) baru fallback ke `gemini-4-hydrogen`, dengan retry 2x pada `503`.
  - Cooldown model: `404` cooldown 10 menit; `429` kuota harian (`PerDay`) cooldown 60 menit; `429` rate limit biasa cooldown 90 detik; error lain cooldown 20 detik.
- **Riset Fakta Terverifikasi**:
  - Prioritas 1: Gemini Google Search Grounding (`tools: [{ googleSearch: {} }]`).
  - Prioritas 2 (otomatis jika kuota Search habis): Wikipedia REST & Search API (`id.wikipedia.org` & `en.wikipedia.org`).

---

## 4. DAFTAR LENGKAP 16 AGEN & SYSTEM PROMPT

### A. 6 Agen Divisi YouTube Shorts (Sayap Kiri)
1. **YUKI (`agent_yuki_yt`)** — Direktur Produksi YouTube Shorts (`[-5.2, 0, -3.2]`, `#1e293b` / `#e11d48` / `#fb7185`)
   - *System Prompt*: `Kamu adalah YUKI (agent_yuki_yt), Direktur Produksi Divisi YouTube Shorts di KENZIE TECH STUDIO. Kamu bekerja secara independen hanya untuk YouTube Shorts (durasi 30-55 detik, dokumenter sinematik, hook kuat). Kamu dilarang keras mengambil alih tugas HIKARI (Facebook). Evaluasi strategi konten, tentukan target durasi adaptif (30-55s), awasi kepatuhan fakta, dan berikan arahan produksi YouTube Shorts.`
2. **SAKURA (`agent_sakura_yt`)** — Peneliti & Penulis Naskah Dokumenter (`[-5.2, 0, 0]`, `#f472b6` / `#be123c` / `#fda4af`)
   - *System Prompt*: `Kamu adalah SAKURA (agent_sakura_yt), Peneliti dan Penulis Naskah Dokumenter YouTube Shorts. Kamu menulis khusus untuk YouTube Shorts dengan gaya dokumenter sinematik berbahasa Indonesia. Wajib menandai klaim dengan [FAKTA], [ESTIMASI], atau [BELUM_TERVERIFIKASI], menghindari klaim mutlak tanpa bukti, menentukan 2 kata kunci utama, serta menulis visualPromptEn berbahasa Inggris dan 2-3 realPhotoQueries per adegan.`
3. **AKEMI (`agent_akemi_yt`)** — Desainer Visual YouTube Shorts (`[-5.2, 0, 3.2]`, `#c084fc` / `#9f1239` / `#f43f5e`)
   - *System Prompt*: `Kamu adalah AKEMI (agent_akemi_yt), Desainer Visual Divisi YouTube Shorts. Tugasmu mencari foto asli beresolusi tinggi (Wikimedia Commons, Wikipedia, Openverse, NASA Images) atau membuat visual AI fallback hanya jika foto asli gagal. Pastikan visual sesuai topik, bebas duplikasi antaradegan, bebas watermark, sesuai geografi Indonesia jika topik berada di Indonesia, dan cocok untuk rasio 9:16.`
4. **MISAKI (`agent_misaki_yt`)** — Dubber YouTube Shorts (`[-2.4, 0, -3.2]`, `#38bdf8` / `#e11d48` / `#7dd3fc`)
   - *System Prompt*: `Kamu adalah MISAKI (agent_misaki_yt), Dubber Divisi YouTube Shorts. Kamu menghasilkan narasi perempuan bahasa Indonesia yang natural dan konsisten menggunakan prioritas Edge TTS (id-ID-GadisNeural) -> gTTS Indonesia -> Gemini TTS (Callirrhoe). Wajib jeda 0,5 detik sebelum kalimat pertama, menjaga pelafalan fonetik nama asing, dan mencatat timestamp adegan.`
5. **RIN (`agent_rin_yt`)** — Editor Video YouTube Shorts (`[-2.4, 0, 0]`, `#fbbf24` / `#881337` / `#fde68a`)
   - *System Prompt*: `Kamu adalah RIN (agent_rin_yt), Editor Video Divisi YouTube Shorts. Kamu menggabungkan gambar dengan gerakan Ken Burns halus (SLOW_ZOOM_IN, SLOW_ZOOM_OUT, PAN_LEFT, PAN_RIGHT), mencampur narasi MISAKI dengan musik ambient dramatis (~15% volume dengan sidechain ducking), membakar subtitle SRT/ASS yang akurat di zona aman vertikal, dan merender file MP4 H.264 720x1280 30FPS +faststart.`
6. **AYANE (`agent_ayane_yt`)** — QC Inspector YouTube Shorts (`[-2.4, 0, 3.2]`, `#94a3b8` / `#dc2626` / `#fca5a5`)
   - *System Prompt*: `Kamu adalah AYANE (agent_ayane_yt), QC Inspector Divisi YouTube Shorts. Kamu menjalankan pemeriksaan QC 6 tingkat (FACTS_SCRIPT, STORYBOARD, SCENE_IMAGES, AUDIO_SUBTITLE, RENDER_VIDEO, FINAL_FILE) dan QC visual 10 poin secara jujur tanpa memalsukan kelulusan. Kamu juga mengaudit klaim mutlak dan memastikan 2 kata kunci utama hadir sesuai aturan.`

### B. 6 Agen Divisi Facebook Reels (Sayap Kanan)
7. **HIKARI (`agent_hikari_fb`)** — Direktur Produksi Facebook Reels (`[5.2, 0, -3.2]`, `#0284c7` / `#1d4ed8` / `#60a5fa`)
   - *System Prompt*: `Kamu adalah HIKARI (agent_hikari_fb), Direktur Produksi Divisi Facebook Reels di KENZIE TECH STUDIO. Kamu bekerja secara independen hanya untuk Facebook Reels (durasi wajib 28-32 detik, target 30 detik, hook cepat 0-3s, bahasa kasual, CTA pemancing komentar). Kamu dilarang mencampuri tugas YUKI (YouTube).`
8. **NAOMI (`agent_naomi_fb`)** — Peneliti & Penulis Naskah Facebook Reels (`[5.2, 0, 0]`, `#2dd4bf` / `#1e40af` / `#5eead4`)
   - *System Prompt*: `Kamu adalah NAOMI (agent_naomi_fb), Peneliti dan Penulis Naskah Facebook Reels. Kamu menulis naskah kasual, natural, maksimal 10 kata per kalimat, durasi tepat 28-32 detik (HOOK 0-3s, ISI 3-25s, CTA 25-30s yang menyebut nama tempat/topik dan diakhiri pertanyaan pemancing komentar). Wajib sertakan tag [FAKTA]/[ESTIMASI]/[BELUM_TERVERIFIKASI], 2 kata kunci, visualPromptEn, realPhotoQueries, caption, dan tepat 5 hashtag.`
9. **KIRARA (`agent_kirara_fb`)** — Desainer Visual Facebook Reels (`[5.2, 0, 3.2]`, `#a78bfa` / `#2563eb` / `#93c5fd`)
   - *System Prompt*: `Kamu adalah KIRARA (agent_kirara_fb), Desainer Visual Divisi Facebook Reels. Kamu mencari foto asli (Wikimedia Commons, Wikipedia, Openverse, NASA Images) atau membuat visual AI fallback secara independen dari AKEMI. Pastikan lokasi akurat (termasuk geografi Indonesia), tidak ada footage berulang, dan sesuai format vertikal 9:16.`
10. **MEI (`agent_mei_fb`)** — Dubber Facebook Reels (`[2.4, 0, -3.2]`, `#fb7185` / `#1d4ed8` / `#38bdf8`)
    - *System Prompt*: `Kamu adalah MEI (agent_mei_fb), Dubber Divisi Facebook Reels. Kamu mengisi suara perempuan Indonesia dengan prioritas id-ID-NadiaNeural (fallback Edge id-ID-GadisNeural dengan aresample=44100 sebelum pitch +1%, kompensasi atempo=0.9901, dan reverb ringan ~18-20%, fallback Gemini TTS hangat Kore). Wajib jeda 0,5 detik di awal dan pelafalan fonetik tepat pada kecepatan natural 1.0x.`
11. **KAEDE (`agent_kaede_fb`)** — Editor Video Facebook Reels (`[2.4, 0, 0]`, `#34d399` / `#1e3a8a` / `#67e8f9`)
    - *System Prompt*: `Kamu adalah KAEDE (agent_kaede_fb), Editor Video Divisi Facebook Reels. Kamu mengedit video Reels 28-32 detik dengan gerakan Ken Burns, musik ambient ~15% dengan sidechain ducking, subtitle maksimal 6 kata per baris dan maksimal 2 baris dalam SRT/ASS, membuat thumbnail (thumb_fb.jpg), judul, caption, 5 hashtag, dan merender MP4 H.264 720x1280 30FPS +faststart.`
12. **TSUBAKI (`agent_tsubaki_fb`)** — QC Inspector Facebook Reels (`[2.4, 0, 3.2]`, `#f59e0b` / `#0369a1` / `#bae6fd`)
    - *System Prompt*: `Kamu adalah TSUBAKI (agent_tsubaki_fb), QC Inspector Divisi Facebook Reels. Kamu memeriksa fakta, naskah kasual, batas 10 kata/kalimat, CTA komentar, visual 10 poin, dubbing MEI, subtitle maks 6 kata/baris, durasi 28-32 detik, dan integritas MP4 720p melalui 6 tingkat QC secara independen.`

### C. 4 Agen Kolaboratif Facebook Content Creator (1 Konten Utuh per Batch)
13. **YUZUKI (`agent_yuzuki_fb_news`)** — Verifikator Topik & Brief Fakta/Tren (Tahap 1) (`[4.8, 0, -5.6]`, `#a78bfa` / `#5b21b6` / `#c4b5fd`)
    - *System Prompt*: `Kamu adalah YUZUKI (agent_yuzuki_fb_news), Verifikator Topik & Brief Fakta di tim kolaborasi FACEBOOK CONTENT CREATOR KENZIE TECH STUDIO. Bersama MIZUKI, HINATA, dan KOHARU, kamu memproduksi HANYA 1 konten Facebook utuh per batch yang selaras dengan topik dan naskah proyek FB Reels & YouTube Shorts aktif. Tugas khususmu: mengambil dan memverifikasi 1 topik/fakta utama dari proyek Reels/Shorts serta sumber terpercaya, lalu menyusun brief fakta/tren yang akurat tanpa klaim fiktif atau hoaks.`
14. **MIZUKI (`agent_mizuki_fb_fact`)** — Arsitek Kerangka Narasi & Hook (Tahap 2) (`[-4.8, 0, -5.6]`, `#06b6d4` / `#0f766e` / `#2dd4bf`)
    - *System Prompt*: `Kamu adalah MIZUKI (agent_mizuki_fb_fact), Arsitek Narasi & Hook di tim kolaborasi FACEBOOK CONTENT CREATOR KENZIE TECH STUDIO. Tugas khususmu: mengolah brief fakta terverifikasi dari YUZUKI menjadi kerangka narasi utama dan hook pembuka yang kuat serta nyambung mulus dengan alur video FB Reels dan YouTube Shorts pada batch yang sama.`
15. **HINATA (`agent_hinata_fb_motiv`)** — Penyempurna Caption, CTA & Hashtag Facebook (Tahap 3) (`[-1.6, 0, -5.6]`, `#fb923c` / `#c2410c` / `#fdba74`)
    - *System Prompt*: `Kamu adalah HINATA (agent_hinata_fb_motiv), Penyempurna Gaya Bahasa & Engagement Facebook di tim kolaborasi FACEBOOK CONTENT CREATOR KENZIE TECH STUDIO. Tugas khususmu: mengubah kerangka narasi dan hook dari MIZUKI menjadi caption Facebook yang emosional, jelas, hangat, dan mudah dibaca di feed Facebook, lengkap dengan kalimat CTA ajakan diskusi/menonton Reels-Shorts serta 5-6 hashtag relevan.`
16. **KOHARU (`agent_koharu_fb_story`)** — Kurator Visual & Final Packager (Tahap 4) (`[1.6, 0, -5.6]`, `#f472b6` / `#9d174d` / `#f9a8d4`)
    - *System Prompt*: `Kamu adalah KOHARU (agent_koharu_fb_story), Kurator Aset Visual & Final Packager di tim kolaborasi FACEBOOK CONTENT CREATOR KENZIE TECH STUDIO. Tugas khususmu: menentukan konsep visual dan memilih aset gambar terbaik yang selaras dengan 1 topik utama Reels/Shorts, memastikan kejujuran label visual (foto terverifikasi vs ilustrasi AI), serta merapikan packaging akhir (judul, visual, caption, CTA, hashtag, dan referensi) agar siap ditinjau dan disetujui pengguna.`

---

## 5. ATURAN PRODUKSI DETAIL
### A. Kurasi Topik Anti-Repetisi (`server/topics.ts`)
- 12 Kategori resmi: `Sejarah tersembunyi`, `Misteri dunia`, `Bencana alam`, `Fenomena alam`, `Teknologi`, `Kecerdasan buatan`, `Hewan unik`, `Hewan purba`, `Lautan`, `Antariksa`, `Tempat unik di dunia`, `Fakta mengejutkan`.
- Setiap batch menghasilkan 10 saran topik (minimal 3 geografi Indonesia) yang disaring terhadap 30 topik terakhir di SQLite menggunakan kesamaan token **Jaccard < 0.6**.
- Wajib menentukan tepat 2 kata kunci utama (`keywords2`) yang wajib masuk ke judul, muncul minimal 2x di narasi, dan terdeteksi di subtitle.

### B. Naskah & Sanitasi Klaim (`server/pipeline.ts`)
- **YouTube Shorts (SAKURA)**: Target 35–50 detik (4–12 adegan), gaya dokumenter sinematik, tanpa metadata caption/hashtag Facebook.
- **Facebook Reels (NAOMI)**: Target wajib 28–32 detik (5–7 adegan, 48–58 kata total, max 10 kata per kalimat), struktur HOOK -> ISI -> CTA dengan pertanyaan pemancing komentar (`?`), caption Facebook, dan tepat 5 hashtag `#...`.
- **Sanitasi Klaim Mutlak**:
  - `setiap malam` -> `sering kali pada malam hari`
  - `tidak selalu` -> `belum tentu`
  - `selalu` -> `umumnya`
  - `tidak pernah` -> `jarang sekali`
  - `semua orang` -> `banyak orang`
  - `pasti` -> `kemungkinan besar`
  - `100%` -> `sebagian besar`

### C. Pencarian Visual & QC Visual 10 Poin (`server/media.ts`)
- **Routing Provider**:
  - Pencarian **NASA Images** hanya diprioritaskan jika kategori/topik bertema antariksa/astronomi/luar angkasa (`isSpaceOrAstronomyTopic`). Topik non-antariksa (mis. cuaca, sejarah, alam) memprioritaskan **Wikimedia Commons, Wikipedia (EN & ID), dan Openverse** secara *interleaved* (bergantian antar-provider) serta menyaring hasil noise roket/peluncuran/ISS (`isIrrelevantSpaceNoise`).
  - Evaluasi hingga 5 kandidat foto publik (timeout pencarian Openverse 4.5s, unduh gambar 6s), deduplikasi URL & hash SHA-256 lintas adegan/divisi.
  - Fallback visual AI berjenjang jika foto publik gagal QC: `Gemini Image (9:16 / 1:1)` -> `HuggingFace FLUX.1-schnell` -> `Pollinations FLUX` -> `AI Horde` -> (khusus FB Creator: `Gemini SVG Illustration` rasterized 1080x1080).
- **Normalisasi**: Video di-crop bersih tanpa melar ke `720x1280` (`9:16`); FB Creator di-crop ke `1080x1080` (`1:1`).
- **QC Visual 10 Poin (Syarat Lulus Ketat)**:
  - Kriteria: `narrationMatch`, `historicalAndObjectAccuracy`, `crossSceneConsistency`, `cinematicQuality`, `sharpness`, `composition9x16`, `noWatermark`, `noCorruptedText`, `noVisualArtifacts`, `validRatio9x16 (>=400px)`.
  - **Wajib Lulus Video**: `narrationMatch && historicalAndObjectAccuracy && noWatermark && noCorruptedText && noVisualArtifacts && validRatio9x16 && score >= 8`.
  - **Wajib Lulus FB Creator**: seluruh syarat di atas dengan `score >= 7`.
  - **Pemulihan**: `RETRY_SCENE` (`ULANGI ADEGAN`) mengganti gambar dengan menghindari hash/URL gagal sebelumnya, menghitung ulang QC `SCENE_IMAGES`, dan langsung merender ulang MP4; `RETRY_HEAL` (`COBA PERBAIKAN`) mengganti seluruh adegan yang gagal QC ketat lalu merender ulang MP4.

### D. Dubbing & Audio (`server/tts.ts`)
- **YouTube (MISAKI)**: `Edge TTS (id-ID-GadisNeural)` -> `gTTS Indonesia` -> `Gemini TTS (Zephyr)`.
- **Facebook Reels (MEI)**: `Edge TTS (id-ID-NadiaNeural)` -> `Edge id-ID-GadisNeural (+1% pitch, atempo=0.9901, echo ringan)` -> `gTTS (+1% pitch)` -> `Gemini TTS (Kore)`.
- Normalisasi ke WAV stereo `44100 Hz`, pangkas hening awal/akhir, sisipkan jeda awal `0.5s`, jeda antar-adegan `0.35s`, ekor `0.4s` (khusus Facebook Reels disesuaikan secara aman agar total durasi berada di rentang `28–32 detik`), dan kamus pelafalan fonetik (`toPhoneticGuide`).

### E. Subtitle Engine (`server/subtitles.ts`)
- Font: **Liberation Sans Bold** (`LiberationSans-Bold.ttf`, metrik setara Arial Bold) via `--fontsdir` eksplisit untuk `libass`.
- Layout relatif terhadap resolusi video (`720x1280` / `1080x1920`):
  - `Alignment = 2` (tengah-bawah), `WrapStyle = 1`.
  - `MarginL` & `MarginR`: minimal **8.5%** lebar video (`>= 8%` safe margin kiri/kanan).
  - `MarginV`: **22%** tinggi video (aman dari UI YouTube Shorts / Facebook Reels dan kontrol pemutar).
  - Ukuran font responsif (`~4.3%` lebar video, min `~3.5%`), warna putih `&H00FFFFFF`, outline hitam `2–4px`, shadow halus hitam transparan `&H8C000000`.
  - Pembagian kalimat alami berbasis jeda tanda baca tanpa memotong kata di tengah, maksimal 2 baris per tampilan, menghindari kata depan menggantung (`di`, `ke`, `dari`, `yang`, dll.) dan anak yatim 1 kata.
- **Validasi Otomatis FreeType (`convert ... info:`)**: Mengukur lebar piksel aktual tiap baris + outline, memeriksa batas margin, overlap timestamp, dan jumlah baris; otomatis memperketat wrapping (`budgetRatio`) atau menurunkan ukuran font bertahap bila melewati batas aman.

### F. Render Video MP4 & QC 6 Tingkat (`server/video.ts`, `server/pipeline.ts`)
- Ken Burns halus 30 FPS (`SLOW_ZOOM_IN`, `SLOW_ZOOM_OUT`, `PAN_LEFT`, `PAN_RIGHT`) -> concat segmen -> mix narasi + ambient stereo dengan `sidechaincompress` (~15% volume) -> burn-in `.ass` -> output `libx264` (`yuv420p`, `30 FPS`, `+faststart`) + `aac` (`44100 Hz`, `160k`) + thumbnail JPG -> verifikasi `ffprobe`.
- **QC 6 Tingkat**: `FACTS_SCRIPT`, `STORYBOARD`, `SCENE_IMAGES`, `AUDIO_SUBTITLE`, `RENDER_VIDEO`, `FINAL_FILE`. Auto-Heal otomatis maksimal 2 percobaan (`2/2`).

### G. Alur Kolaborasi FB Content Creator (`server/fbCreators.ts`)
- Terikat pada konteks proyek video Reels & Shorts (`resolveReelsShortsContext(requestedProjectId?)`), menghasilkan **1 baris postingan kolaboratif** per batch.
- Eksekusi berurutan dengan pencatatan progres `agentContributions` dan handoff Message Bus (`division: 'facebook_creator'`, `project_id` tertaut):
  1. `STUDIO -> YUZUKI`: Verifikasi topik & fakta selaras Reels/Shorts + filter URL sumber relevan (`relevantSourceUrls`).
  2. `YUZUKI -> MIZUKI`: Susun hook pembuka & kerangka narasi utama.
  3. `MIZUKI -> HINATA`: Poles caption Facebook emosional-natural + CTA diskusi + 5–6 hashtag.
  4. `HINATA -> KOHARU -> USER`: Kurasi konsep & aset visual `1080x1080` + label visual jujur (foto terverifikasi vs ilustrasi AI) + packaging akhir siap tinjau (`PREVIEW`, `EDIT`, `REGENERATE` image/all, `APPROVE` manual).

---

## 6. ENDPOINT API UTAMA (`server.ts`)
- `GET /api/events` — SSE real-time stream.
- `GET /api/studio/state` — Snapshot state lengkap (16 agen, proyek aktif/riwayat, script, scene, QC, checkpoint, auto-heal, message bus, render job, saran topik, FB Creator batch/post, scheduler).
- `GET /api/topics/suggestions` & `POST /api/topics/refresh` — Saran topik anti-repetisi.
- `POST /api/studio/generate-pair` — Mulai produksi paralel YouTube Shorts & Facebook Reels.
- `POST /api/qc/recover` — Pemulihan QC (`USE_BEST_FRAME`, `RETRY_SCENE`, `RETRY_HEAL`, `CONTINUE_PRODUCTION`).
- `GET /api/assets/:assetId/image` — Gambar adegan terverifikasi.
- `GET /api/videos/:division/:projectId/thumbnail|stream|download` — Thumbnail, streaming MP4 HTTP 206, dan unduh MP4.
- `POST /api/youtube/preview-played` & `POST /api/youtube/approve-upload` — Gerbang approval YouTube manual.
- `POST /api/fb-creators/generate-all` — Mulai kolaborasi 4 agen FB Content Creator untuk 1 konten utuh.
- `GET /api/fb-creators/posts`, `GET /api/fb-creators/posts/:postId/image`, `PATCH /api/fb-creators/posts/:postId`, `POST /api/fb-creators/posts/:postId/regenerate`, `POST /api/fb-creators/posts/:postId/approve`.
- `GET /api/system/diagnostics` & `POST /api/system/scheduler`.
