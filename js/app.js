// X Downloader — logika utama (fetch tweet via FxTwitter API, unduh media, riwayat).
import { sbReady, addEntry, loadHistory, removeEntry, clearHistory } from "./history.js";

const $input = document.getElementById("url-input");
const $fetch = document.getElementById("fetch-btn");
const $err = document.getElementById("error-box");
const $result = document.getElementById("result");
const $histList = document.getElementById("history-list");
const $histEmpty = document.getElementById("history-empty");
const $clearHist = document.getElementById("clear-history");
const $badge = document.getElementById("sync-badge");

const API_ENDPOINTS = [
  (id) => `https://api.fxtwitter.com/status/${id}`,
  (id) => `https://api.vxtwitter.com/Twitter/status/${id}`,
];

/* ---------- Util ---------- */

function parseTweetId(raw) {
  const s = (raw || "").trim();
  if (!s) return null;
  if (/^\d{5,}$/.test(s)) return s; // ID telanjang
  let u;
  try { u = new URL(s); } catch { return null; }
  const m = u.pathname.match(/\/status(?:es)?\/(\d+)/);
  return m ? m[1] : null;
}

function fmtBitrate(bps) {
  if (!bps) return "";
  const mbps = Number(bps) / 1e6;
  return mbps >= 1 ? `${mbps.toFixed(1)} Mbps` : `${Math.round(Number(bps) / 1e3)} kbps`;
}

// Ekstrak resolusi dari URL CDN, mis. .../avc1/1280x720/xxx.mp4
function parseRes(url) {
  const m = String(url).match(/(\d{3,4})x(\d{3,4})(?!\d)/);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleString("id-ID", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch { return ""; }
}

function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) n.appendChild(c);
  return n;
}

function showError(msg) {
  $err.textContent = msg;
  $err.hidden = !msg;
}

function setLoading(on) {
  $fetch.disabled = on;
  $fetch.querySelector(".btn-label").textContent = on ? "Mencari…" : "Cari";
  $fetch.querySelector(".spinner").hidden = !on;
}

/* ---------- Download media ---------- */

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// Cache blob per-URL: ketukan kedua langsung menyimpan tanpa fetch ulang.
// Penting di Android/Chrome: user-gesture kedaluwarsa setelah ~5 dtk, jadi
// download otomatis pasca-fetch bisa diblokir — ketukan baru mengatasinya.
const blobCache = new Map();

function toast(msg, ms = 4500) {
  let t = document.getElementById("toast");
  if (!t) {
    t = el("div", { id: "toast", class: "toast" });
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), ms);
}

async function streamFetch(url, onProgress) {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("Content-Length") || 0);
  if (!res.body || !total || !res.body.getReader) {
    onProgress?.(-1);
    return await res.blob();
  }
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(received / total);
  }
  return new Blob(chunks, { type: res.headers.get("Content-Type") || "video/mp4" });
}

function triggerDownload(blob, filename) {
  const objUrl = URL.createObjectURL(blob);
  const a = el("a", { href: objUrl, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 120_000);
}

// iOS: pakai Web Share API supaya muncul menu native "Save Video"/"Save Image"
// yang menyimpan langsung ke Galeri/Photos. Return: "shared" | "cancelled" | "failed".
async function tryShareFile(blob, filename, mime) {
  if (!navigator.share) return "failed";
  try {
    // Catatan: jangan gerbangi dengan canShare({files}) — di sebagian versi iOS
    // canShare bisa keliru mengembalikan false. Langsung coba share saja.
    const file = new File([blob], filename, { type: mime || blob.type || "application/octet-stream" });
    await navigator.share({ files: [file] });
    return "shared";
  } catch (e) {
    // AbortError = user menutup menu share; NotAllowedError = gesture kedaluwarsa
    // (fetch lama) -> coba lagi di ketukan berikutnya.
    if (e && (e.name === "AbortError" || e.name === "NotAllowedError")) return "cancelled";
    return "failed";
  }
}

// Hitung kegagalan share per-URL; setelah 2x gagal, buka langsung + panduan.
const shareFails = new Map();

async function downloadMedia(url, filename, btn, mime) {
  const useShare = isIOS && typeof navigator !== "undefined" && !!navigator.share;

  // Share sudah 2x gagal -> jangan ulangi; buka langsung + beri panduan jelas.
  if (useShare && (shareFails.get(url) || 0) >= 2) {
    toast("Menu share tidak tersedia di browser ini. Media dibuka di tab — simpan lewat menu browser (bagikan/⬆).", 8000);
    window.open(url, "_blank", "noopener");
    return;
  }

  // Blob sudah siap (ketukan kedua+) — iOS: langsung munculkan menu share (gesture baru).
  if (useShare && blobCache.has(url)) {
    const r = await tryShareFile(blobCache.get(url), filename, mime);
    if (r === "shared") {
      toast("Pilih «Save Video» / «Save Image» di menu bagikan agar masuk ke Galeri.", 6500);
      return;
    }
    if (r === "cancelled") return;
    shareFails.set(url, (shareFails.get(url) || 0) + 1);
    // failed -> lanjut ke fetch/open di bawah
  }

  // Android/Desktop: blob ter-cache -> simpan langsung.
  if (!useShare && blobCache.has(url)) {
    triggerDownload(blobCache.get(url), filename);
    toast("Media tersimpan. Cek notifikasi atau folder Downloads.");
    return;
  }

  const setBtn = (txt) => { if (btn) btn.textContent = txt; };
  if (btn) btn.disabled = true;
  try {
    setBtn("0%");
    const blob = await streamFetch(url, (p) => {
      if (p >= 0) setBtn(`${Math.round(p * 100)}%`);
      else setBtn("Mengunduh…");
    });
    blobCache.set(url, blob);

    if (useShare) {
      const r = await tryShareFile(blob, filename, mime);
      if (r === "shared") {
        toast("Pilih «Save Video» / «Save Image» di menu bagikan agar masuk ke Galeri.", 6500);
        setBtn("⬇ Simpan lagi");
        return;
      }
      if (r === "failed") {
        shareFails.set(url, (shareFails.get(url) || 0) + 1);
        toast("Menu bagikan tidak tersedia — media dibuka di tab baru. Simpan lewat menu ⬆ Safari.", 6500);
        window.open(url, "_blank", "noopener");
        setBtn("⬇ Coba lagi");
        return;
      }
      // cancelled (gesture kedaluwarsa): blob tersimpan, minta ketukan kedua.
      toast("Tekan tombol ini sekali lagi untuk memunculkan menu «Save Video» / «Save Image».", 6500);
      setBtn("⬇ Simpan ke Galeri");
      return;
    }

    setBtn("Menyimpan…");
    triggerDownload(blob, filename);
    // Kalau browser memblokir download otomatis, ketukan berikutnya pakai cache.
    toast("Kalau file tidak muncul di Downloads, ketuk tombol unduh sekali lagi.", 6500);
    setBtn("⬇ Simpan lagi");
  } catch (e) {
    console.warn("Download gagal:", e);
    toast("Gagal memuat media — dibuka di tab baru. Simpan lewat menu browser.", 6500);
    window.open(url, "_blank", "noopener");
    setBtn("⬇ Coba lagi");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function safeName(...parts) {
  return parts
    .filter(Boolean)
    .join("_")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 120);
}

/* ---------- Normalisasi respons API ---------- */

function normalizeFx(t) {
  const author = {
    name: t.author?.name || "",
    handle: t.author?.screen_name || "",
    avatar: t.author?.avatar_url || "",
  };
  const media = (t.media?.all || []).map((m) => {
    if (m.type === "photo") return { type: "photo", url: m.url, width: m.width, height: m.height };
    // FxTwitter memakai field `container` ("mp4"/"m3u8"), bukan `type`.
    let mp4s = (m.formats || [])
      .filter((f) => (f.container === "mp4" || f.type === "mp4") && f.url)
      .map((f) => {
        const res = parseRes(f.url);
        return { url: f.url, bitrate: Number(f.bitrate || 0), height: res ? res.h : 0 };
      })
      .sort((a, b) => a.bitrate - b.bitrate);
    if (!mp4s.length && m.type === "gif" && m.url) {
      mp4s = [{ url: m.url, bitrate: 0, height: 0 }]; // fallback GIF
    }
    return {
      type: m.type === "gif" ? "gif" : "video",
      thumbnail: m.thumbnail_url || "",
      duration: m.duration || 0,
      mp4s,
    };
  });
  return { author, text: t.text || "", media, tweetUrl: t.url || "" };
}

function normalizeVx(d) {
  const media = (d.media_extended || []).map((m) => {
    if (m.type === "image") return { type: "photo", url: m.url };
    return {
      type: m.type === "gif" ? "gif" : "video",
      thumbnail: m.thumbnail_url || "",
      duration: 0,
      mp4s: (m.variants || [])
        .filter((v) => (v.type || "").includes("mp4"))
        .map((v) => ({ url: v.url, bitrate: Number(v.bitrate || 0) })),
    };
  });
  return {
    author: { name: d.user_name || "", handle: d.user_screen_name || "", avatar: d.user_profile_image_url_https || "" },
    text: d.text || "",
    media,
    tweetUrl: d.tweetURL || "",
  };
}

async function fetchTweet(id) {
  let lastErr = "Tweet tidak ditemukan.";
  for (const ep of API_ENDPOINTS) {
    try {
      const res = await fetch(ep(id), { headers: { Accept: "application/json" } });
      if (res.status === 404) { lastErr = "Tweet tidak ditemukan (mungkin dihapus atau akun privat)."; continue; }
      if (!res.ok) { lastErr = `API mengembalikan error ${res.status}.`; continue; }
      const data = await res.json();
      if (data.code && data.code !== 200) { lastErr = data.message || "Tweet tidak ditemukan."; continue; }
      return data.tweet ? normalizeFx(data.tweet) : normalizeVx(data);
    } catch (e) {
      lastErr = "Gagal menghubungi server. Periksa koneksi internet.";
      console.warn(e);
    }
  }
  throw new Error(lastErr);
}

/* ---------- Render hasil ---------- */

function mediaItemEl(item, tweet) {
  const wrap = el("div", { class: "media-item" });
  const base = safeName(tweet.author.handle, tweet.tweet_id, "x");

  if (item.type === "photo") {
    wrap.appendChild(el("img", { src: item.url, loading: "lazy", alt: "foto tweet" }));
    const foot = el("div", { class: "media-foot" }, [
      el("span", { class: "media-label", text: "Foto (resolusi asli)" }),
      el("a", { href: item.url, target: "_blank", rel: "noopener", class: "btn btn-ghost btn-sm", text: "⧉ Buka" }),
    ]);
    const btn = el("button", { class: "btn btn-primary btn-sm", text: "⬇ Unduh foto" });
    btn.addEventListener("click", async () => {
      await downloadMedia(item.url, `${base}.jpg`, btn, "image/jpeg");
      await addEntry({
        tweet_id: tweet.tweet_id,
        tweet_url: tweet.tweetUrl || `https://x.com/i/status/${tweet.tweet_id}`,
        author: `@${tweet.author.handle}`,
        text: tweet.text,
        media_type: "photo",
        media_url: item.url,
        thumb: item.url,
        quality: "",
      });
      renderHistory();
    });
    foot.appendChild(btn);
    wrap.appendChild(foot);
    return wrap;
  }

  // video / gif — default: kualitas tertinggi ≤1080p (4K terlalu berat & lambat diunduh)
  let saneIdx = item.mp4s.length - 1;
  for (let i = 0; i < item.mp4s.length; i++) {
    if (item.mp4s[i].height && item.mp4s[i].height <= 1080) saneIdx = i;
  }
  const defaultUrl = item.mp4s.length ? item.mp4s[saneIdx].url : "";
  item.defaultUrl = defaultUrl;

  if (!defaultUrl) {
    // tidak ada varian yang bisa diunduh — tampilkan thumbnail saja
    wrap.appendChild(el("img", { src: item.thumbnail, alt: "thumbnail", loading: "lazy" }));
    wrap.appendChild(el("div", { class: "media-foot" }, [
      el("span", { class: "media-label", text: "Media tidak tersedia untuk diunduh" }),
    ]));
    return wrap;
  }

  const video = el("video", {
    src: defaultUrl,
    poster: item.thumbnail || undefined,
    controls: true,
    preload: "metadata",
    playsinline: true,
  });
  wrap.appendChild(video);

  const foot = el("div", { class: "media-foot" });
  const dur = item.duration ? ` · ${Math.round(item.duration)} dtk` : "";
  foot.appendChild(el("span", { class: "media-label", text: (item.type === "gif" ? "GIF" : "Video") + dur }));

  const openLink = el("a", {
    href: defaultUrl,
    target: "_blank", rel: "noopener", class: "btn btn-ghost btn-sm", text: "⧉ Buka",
  });
  if (item.mp4s.length > 1) {
    const sel = el("select", { class: "quality", title: "Pilih kualitas" });
    item.mp4s.forEach((f, i) => {
      const opt = el("option", {
        value: f.url,
        text: [f.height ? `${f.height}p` : "", fmtBitrate(f.bitrate)].filter(Boolean).join(" · "),
      });
      if (i === saneIdx) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener("change", () => { openLink.href = sel.value; });
    foot.appendChild(sel);
  }
  foot.appendChild(openLink);

  const btn = el("button", { class: "btn btn-primary btn-sm", text: "⬇ Unduh" });
  btn.addEventListener("click", async () => {
    const url = foot.querySelector(".quality")?.value || item.defaultUrl;
    if (!url) return;
    await downloadMedia(url, `${base}.mp4`, btn, "video/mp4");

    await addEntry({
      tweet_id: tweet.tweet_id,
      tweet_url: tweet.tweetUrl || `https://x.com/i/status/${tweet.tweet_id}`,
      author: `@${tweet.author.handle}`,
      text: tweet.text,
      media_type: item.type,
      media_url: url,
      thumb: item.thumbnail || item.url || "",
      quality: foot.querySelector(".quality")?.selectedOptions[0]?.textContent || "",
    });
    renderHistory();
  });
  foot.appendChild(btn);
  wrap.appendChild(foot);
  return wrap;
}

function renderTweet(data, id) {
  const tweet = { ...data, tweet_id: id };
  $result.innerHTML = "";

  const card = el("div", { class: "tweet-card" });

  // head: avatar + nama
  const head = el("div", { class: "tweet-head" });
  if (data.author.avatar) head.appendChild(el("img", { class: "avatar", src: data.author.avatar, alt: "" }));
  head.appendChild(el("div", { class: "tweet-author" }, [
    el("div", { class: "name", text: data.author.name || "Pengguna X" }),
    el("div", { class: "handle", text: data.author.handle ? `@${data.author.handle}` : "" }),
  ]));
  card.appendChild(head);

  if (data.text) card.appendChild(el("p", { class: "tweet-text", text: data.text }));

  // media
  const photos = data.media.filter((m) => m.type === "photo");
  const others = data.media.filter((m) => m.type !== "photo");

  if (photos.length > 1) {
    const grid = el("div", { class: "photo-grid" });
    for (const p of photos) grid.appendChild(el("a", { href: p.url, target: "_blank", rel: "noopener", class: "photo-cell" }, [el("img", { src: p.url, loading: "lazy", alt: "" })]));
    card.appendChild(el("div", { class: "media-grid" }, [grid]));
    // tombol unduh per foto di bawah grid
    const foot = el("div", { class: "media-foot" });
    foot.appendChild(el("span", { class: "media-label", text: `${photos.length} foto — resolusi asli` }));
    photos.forEach((p, i) => {
      const b = el("button", { class: "btn btn-ghost btn-sm", text: `⬇ Foto ${i + 1}` });
      b.addEventListener("click", async () => {
        await downloadMedia(p.url, `${safeName(tweet.author.handle, id, `foto-${i + 1}`)}.jpg`, b, "image/jpeg");
        await addEntry({
          tweet_id: tweet.tweet_id,
          tweet_url: tweet.tweetUrl || `https://x.com/i/status/${tweet.tweet_id}`,
          author: `@${tweet.author.handle}`,
          text: tweet.text,
          media_type: "photo",
          media_url: p.url,
          thumb: p.url,
          quality: "",
        });
        renderHistory();
      });
      foot.appendChild(b);
    });
    card.appendChild(foot);
    // video/gif tetap ikut tampil walau tweet punya banyak foto
    if (others.length) {
      const grid2 = el("div", { class: "media-grid" });
      for (const m of others) grid2.appendChild(mediaItemEl(m, tweet));
      card.appendChild(grid2);
    }
  } else {
    const grid = el("div", { class: "media-grid" });
    for (const m of [...photos, ...others]) grid.appendChild(mediaItemEl(m, tweet));
    card.appendChild(grid);
  }

  if (!data.media.length) {
    card.appendChild(el("p", { class: "muted", text: "Tweet ini tidak memiliki media (video/foto)." }));
  }

  // Panduan khusus iPhone (juga jadi penanda versi baru):
  if (isIOS) {
    card.appendChild(el("div", {
      class: "ios-hint",
      text: "📱 Cara simpan ke Galeri: ketuk «Unduh» → tunggu progres selesai → pilih «Save Video» / «Save Image» di menu yang muncul. Jika menu tidak muncul, ketuk tombolnya sekali lagi.",
    }));
  }

  $result.appendChild(card);
  $result.hidden = false;
}

/* ---------- Riwayat ---------- */

async function renderHistory() {
  const items = await loadHistory();
  $histList.innerHTML = "";
  $histEmpty.hidden = items.length > 0;
  $clearHist.hidden = items.length === 0;

  for (const it of items) {
    const chipClass = it.media_type === "photo" ? "chip-photo" : it.media_type === "gif" ? "chip-gif" : "chip-video";
    const chipText = it.media_type === "photo" ? "FOTO" : it.media_type === "gif" ? "GIF" : "VIDEO";
    const row = el("div", { class: "hist-item" });
    if (it.thumb) row.appendChild(el("img", { class: "hist-thumb", src: it.thumb, loading: "lazy", alt: "" }));
    row.appendChild(el("div", { class: "hist-info" }, [
      el("div", { class: "hist-top" }, [
        el("span", { class: "chip " + chipClass, text: chipText }),
        el("span", { class: "who", text: it.author || "" }),
      ]),
      el("div", { class: "hist-sub", text: `${(it.text || "").slice(0, 90)}${(it.text || "").length > 90 ? "…" : ""} · ${fmtDate(it.created_at)}` }),
    ]));
    const del = el("button", { class: "hist-del", title: "Hapus dari riwayat", text: "✕" });
    del.addEventListener("click", async () => {
      await removeEntry(it);
      renderHistory();
    });
    row.appendChild(del);
    $histList.appendChild(row);
  }
}

$clearHist.addEventListener("click", async () => {
  if (!confirm("Hapus semua riwayat download?")) return;
  await clearHistory();
  renderHistory();
});

/* ---------- Status badge Supabase ---------- */

async function setBadge() {
  const client = await sbReady();
  if (client) {
    $badge.textContent = "DB: Supabase ☁️";
    $badge.className = "badge badge-on";
  } else {
    $badge.textContent = "DB: lokal";
    $badge.className = "badge badge-off";
    $badge.title = "Riwayat tersimpan di browser. Isi js/config.js untuk sinkron ke Supabase.";
  }
}

/* ---------- Events ---------- */

async function doFetch() {
  showError("");
  const id = parseTweetId($input.value);
  if (!id) {
    showError("Link tidak valid. Contoh: https://x.com/username/status/1234567890");
    return;
  }
  setLoading(true);
  $result.hidden = true;
  try {
    const data = await fetchTweet(id);
    renderTweet(data, id);
  } catch (e) {
    showError(e.message || "Terjadi kesalahan.");
  } finally {
    setLoading(false);
  }
}

$fetch.addEventListener("click", doFetch);
$input.addEventListener("keydown", (e) => { if (e.key === "Enter") doFetch(); });

/* ---------- Init ---------- */
setBadge();
renderHistory();
