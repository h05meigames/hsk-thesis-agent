# Naskah Video Demo — Thesis (2–3 menit, rekaman layar asli, bukan slide)

> Rekam dengan: Xvfb :99 + Chromium (Playwright build) + ffmpeg x11grab.
> Perintah: lihat `video/record-demo.sh` (dibuat saat rekam).
> Bahasa: Indonesia (target penonton juri — campur istilah Inggris seperlunya).

## Shot list (total ±2:30)

| # | Durasi | Layar | Narasi / aksi |
|---|---|---|---|
| 0 | 0:00–0:05 | Title card (ffmpeg drawtext) | "THESIS — agen trading yang membaca berita sebelum trading" |
| 1 | 0:05–0:35 | Dashboard http://localhost:8080 | "Ini Thesis, agen trading narasi + momentum di HSK testnet. Harga oracle dari CoinGecko, harga pool dari AMM kami sendiri — pool-nya dijaga market-maker supaya nempel ke harga pasar." Tunjuk kartu harga + saldo + "agen AKTIF". |
| 2 | 0:35–1:05 | Scroll ke "Siklus terakhir agen" | "Tiap 5 menit agen baca 20 headline terbaru, skor sentimennya, lalu cek momentum harga. Trade hanya kalau sentimen DAN momentum searah — kalau tidak searah, dia diam dan alasannya tercatat." Tunjuk agregat sentimen + keputusan. |
| 3 | 1:05–1:50 | Tabel posisi + riwayat trade → klik tx di explorer | "Ini trade pertamanya — [NOMOR] wHSK dibeli karena [HEADLINE]." Buka https://testnet-explorer.hskchain.net/tx/[HASH] — tunjuk status success + block. Kembali ke dashboard, tunjuk posisi terbuka + P&L. |
| 4 | 1:50–2:20 | Chat UI | Ketik "kenapa kamu beli?" → tunggu jawaban agen. "Setiap posisi membawa thesis-nya — agen bisa menjelaskan kenapa dia beli, dari headline pemicunya." |
| 5 | 2:20–2:30 | End card | "Thesis — github.com/h05meigames/hsk-thesis-agent · HSK Chain Horizon Hackathon, Track 1" |

## Yang harus BENAR di video

- Trade yang ditunjukkan HARUS trade nyata agen (tx hash asli di explorer).
- Jangan tampilkan wallet.json / private key / seed di layar mana pun.
- Jangan klaim P&L yang belum terealisasi sebagai profit.
- Durasi total 2–3 menit, upload ke YouTube sebagai Unlisted (login Google user).
