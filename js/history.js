// Riwayat download: localStorage (selalu aktif) + opsional Supabase (cloud sync).
// Script Supabase dimuat secara dinamis & TIDAK memblokir aplikasi (ada timeout),
// supaya app tetap jalan walau CDN lambat/diblokir.

const LS_KEY = "xdL…y.v1";
const MAX_LOCAL = 500;
const SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

const cfg = (window.APP_CONFIG || {});
const hasConfig = Boolean(
  cfg.SUPABASE_URL &&
  cfg.SUPABASE_ANON_KEY &&
  cfg.SUPABASE_URL.startsWith("https://")
);

let clientPromise = null;

function createClient() {
  return window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
}

/** Resolve ke Supabase client, atau null kalau tidak dikonfigurasi/gagal dimuat. */
export function sbReady() {
  if (!hasConfig) return Promise.resolve(null);
  if (window.supabase) return Promise.resolve(createClient());
  if (!clientPromise) {
    clientPromise = new Promise((resolve) => {
      const done = (v) => resolve(v);
      const s = document.createElement("script");
      s.src = SUPABASE_CDN;
      s.async = true;
      s.onload = () => done(window.supabase ? createClient() : null);
      s.onerror = () => done(null);
      setTimeout(() => done(window.supabase ? createClient() : null), 8000);
    });
  }
  return clientPromise;
}

function uuid() {
  return (crypto.randomUUID) ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });
}

function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; }
  catch { return []; }
}

function saveLocal(items) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(items.slice(0, MAX_LOCAL))); }
  catch { /* storage penuh / diblokir — abaikan */ }
}

export async function addEntry(entry) {
  const item = { ...entry, uid: uuid(), created_at: new Date().toISOString() };

  const local = loadLocal();
  local.unshift(item);
  saveLocal(local);

  const client = await sbReady();
  if (client) {
    try {
      await client.from("downloads").insert({
        uid: item.uid,
        tweet_id: item.tweet_id,
        tweet_url: item.tweet_url,
        author: item.author,
        text: item.text,
        media_type: item.media_type,
        media_url: item.media_url,
        thumb: item.thumb,
        quality: item.quality,
      });
    } catch (e) {
      console.warn("Supabase insert gagal (riwayat tetap tersimpan lokal):", e);
    }
  }
  return item;
}

export async function loadHistory() {
  const local = loadLocal();
  const client = await sbReady();
  if (!client) return local;

  let remote = [];
  try {
    const { data, error } = await client
      .from("downloads")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);
    if (!error) remote = data || [];
  } catch (e) {
    console.warn("Supabase select gagal, pakai lokal:", e);
  }

  // Gabungkan (lokal + cloud), dedup berdasarkan uid / media_url.
  const seen = new Set();
  const merged = [];
  for (const it of [...remote, ...local]) {
    const key = it.uid || it.media_url;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(it);
  }
  merged.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return merged;
}

export async function removeEntry(item) {
  const local = loadLocal().filter((x) => x.uid !== item.uid);
  saveLocal(local);
  const client = await sbReady();
  if (client && item.uid) {
    try { await client.from("downloads").delete().eq("uid", item.uid); }
    catch (e) { console.warn("Supabase delete gagal:", e); }
  }
}

export async function clearHistory() {
  saveLocal([]);
  const client = await sbReady();
  if (client) {
    try { await client.from("downloads").delete().neq("uid", ""); }
    catch (e) { console.warn("Supabase clear gagal:", e); }
  }
}
