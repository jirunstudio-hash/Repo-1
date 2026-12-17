JIRUN KOMAL — PAKET AWAL GITHUB + VERCEL + JSONSTORAGE
=====================================================

ISI PAKET
- login.html             : halaman login member
- member.html            : halaman utama member dengan link Auction dan Overlay
- admin.html             : dashboard admin untuk tambah/nonaktifkan/aktifkan/hapus member
- private/auction.html   : file Auction asli yang kamu unggah, disajikan melalui API terlindungi
- overlay/overlay.html   : salinan overlay asli sebagai cadangan; jangan timpa repo GitHub Pages jika tidak ingin mengganti file yang sedang live
- api/ dan lib/          : fungsi Vercel untuk login dan akses database JSONStorage
- database-jirun.json    : DATA JSON yang ditempel ke item JSONStorage
- vercel.json            : rewrite agar /auction.html hanya disajikan setelah login

LANGKAH 1 — BUAT DATA JSONSTORAGE
1. Buka https://app.jsonstorage.net/ dan login.
2. Buat item JSON baru.
3. Buka file database-jirun.json di paket ini, salin SELURUH isinya, lalu tempel sebagai isi item JSONStorage dan simpan.
4. Catat USER ID dan ITEM ID item tersebut.
5. Buat/catat API Key yang memiliki izin baca dan ubah (read/write). Jangan kirim API key ke siapa pun.

LANGKAH 2 — UPLOAD KE GITHUB
1. Ekstrak ZIP.
2. Buat repository GitHub baru, misalnya jirun-komal.
3. Upload seluruh ISI folder jirun-kit ke root repository (bukan folder jirun-kit-nya).
4. Jangan aktifkan GitHub Pages untuk aplikasi utama ini; hubungkan repository ke Vercel.
5. File overlay/overlay.html hanya salinan cadangan. Link Overlay yang sekarang tetap di repo GitHub Pages lama.

LANGKAH 3 — DEPLOY KE VERCEL
1. Import repository GitHub tersebut ke Vercel dan deploy.
2. Di Vercel > Project > Settings > Environment Variables, tambahkan:
   JSONSTORAGE_USER_ID = USER ID dari JSONStorage
   JSONSTORAGE_ITEM_ID = ITEM ID dari JSONStorage
   JSONSTORAGE_API_KEY = API key read/write JSONStorage
   ADMIN_PASSWORD = password admin yang kuat
   SESSION_SECRET = string acak rahasia minimal 32 karakter
3. Redeploy setelah menambah Environment Variables.
4. Buka https://NAMA-PROJECT.vercel.app/admin.html untuk login admin.
5. Buka https://NAMA-PROJECT.vercel.app/login.html untuk login member.

CARA MENGGUNAKAN
- Admin login memakai ADMIN_PASSWORD dari Environment Variables.
- Admin menambah akun member dari Dashboard Admin.
- Member login memakai username/password yang dibuat admin.
- Setelah login, member diarahkan ke /auction.html.
- Admin dapat menonaktifkan member; sesi login berikutnya akan ditolak.

PENTING TENTANG OVERLAY DAN LIVE BACKEND
- Link dasar Overlay tetap: https://jirunstudio-hash.github.io/overlay/overlay.html
- Member.html menampilkan link Overlay tersebut, tetapi link GitHub Pages yang publik tidak bisa dibatasi oleh login Vercel. Siapa pun yang mengetahui URL publik masih dapat membukanya. Untuk membatasi akses Overlay, perlu menambahkan pemeriksaan token ke file Overlay dan backend.
- File Overlay yang kamu unggah membaca parameter ?server= untuk menemukan backend. Karena itu link dasar tanpa parameter belum dapat menghubungkan Overlay GitHub Pages ke backend Node.js yang terpisah. Setelah backend Node.js online, gunakan link dengan ?server=https%3A%2F%2FHOST-BACKEND atau hardcode alamat backend ke file Overlay satu kali.
- Auction asli yang disertakan masih memerlukan alamat backend Node.js WebSocket/API online. Pada file private/auction.html, ganti teks https://GANTI-DENGAN-URL-BACKEND-NODE pada API_BASE dengan URL HTTPS backend Node.js kamu. Koneksi WebSocket akan otomatis memakai WSS. Vercel static/serverless bukan pengganti proses WebSocket Node.js yang selalu hidup.
- Server Node.js yang pernah kamu unggah belum memiliki autentikasi WebSocket yang membatasi perintah member. Jangan publikasikan backend itu sebagai endpoint terbuka sebelum pengamanan WebSocket/API ditambahkan.

BATASAN PAKET INI
- Paket ini menyiapkan login, database JSONStorage, Dashboard Admin, dan proteksi route Auction di Vercel.
- Pengaturan overlay/live secara realtime, sinkronisasi Auction-Overlay, dan pembatasan perintah WebSocket belum tersambung sampai backend Node.js remote dikonfigurasi dan diamankan.
- JSONStorage free tier memiliki batas item/permintaan dan retensi; cocok untuk data akun/pengaturan ringan, bukan stream komentar/gift LIVE yang sangat sering.
- Jangan pernah memasukkan API key JSONStorage, password admin, SESSION_SECRET, atau API key EulerStream ke file publik GitHub.


DATA JSONSTORAGE YANG SUDAH DIISI
- JSONSTORAGE_USER_ID: 587183f3-b9d9-4a5d-b9b0-063df3a586fe
- JSONSTORAGE_ITEM_ID: d256dfab-6348-4051-99cb-4d6152398db8
- JSONSTORAGE_API_KEY: gunakan UUID kedua yang kamu kirim sebagai API KEY, lalu masukkan langsung di Vercel.

PENTING:
- Jangan masukkan API KEY ke file .js, HTML, atau repository GitHub.
- File .env.example hanya template. Isi API KEY langsung di Vercel > Project > Settings > Environment Variables.
- Setelah semua Environment Variables disimpan, lakukan Redeploy.
