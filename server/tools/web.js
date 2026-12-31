"use strict";
/* Web tools: fetch halaman/JSON + pencarian DuckDuckGo (tanpa API key). */
const UA = "NaraAgent/0.1 (personal AI agent)";

function stripHtml(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function truncate(s, max = 8000) {
  s = String(s);
  return s.length > max ? s.slice(0, max) + `\n…[dipotong, total ${s.length} karakter]` : s;
}

const definitions = [
  {
    name: "web_fetch",
    description: "Ambil konten URL (http/https). HTML diubah ke teks. Berguna membaca dokumen, API JSON, atau halaman web.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL lengkap" },
        as_text: { type: "boolean", description: "Jika false, kembalikan body mentah (default true untuk HTML)" },
      },
      required: ["url"],
    },
  },
  {
    name: "web_search",
    description: "Cari di internet via DuckDuckGo. Mengembalikan daftar judul + URL + snippet.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "Kata kunci pencarian" } },
      required: ["query"],
    },
  },
];

async function fetchText(url, opts = {}) {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(opts.timeout || 30000),
    headers: { "User-Agent": UA, Accept: "text/html,application/json;q=0.9,*/*;q=0.8", ...opts.headers },
  });
  const ctype = res.headers.get("content-type") || "";
  const body = await res.text();
  return { ok: res.ok, status: res.status, ctype, body };
}

const handlers = {
  async web_fetch(args) {
    const url = String(args.url || "");
    if (!/^https?:\/\//i.test(url)) return "Error: URL harus http/https";
    let r;
    try {
      r = await fetchText(url);
    } catch (e) {
      return `Error fetch: ${e.message}`;
    }
    if (!r.ok && r.status >= 400) return `HTTP ${r.status} untuk ${url}`;
    let text = r.body;
    if (/html/i.test(r.ctype) && args.as_text !== false) text = stripHtml(text);
    if (text.trim().length < 20) return `(${url}: konten kosong/sangat pendek, status ${r.status})`;
    return truncate(`HTTP ${r.status} ${url}\n\n${text}`, 10000);
  },

  async web_search({ query }) {
    if (!query) return "Error: query kosong";
    const url = "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
    let r;
    try {
      r = await fetchText(url, { headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    } catch (e) {
      return `Error search: ${e.message}`;
    }
    const results = [];
    const re = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|)/g;
    let m;
    while ((m = re.exec(r.body)) && results.length < 8) {
      let href = decodeURIComponent(m[1].replace(/&amp;/g, "&"));
      const uddg = /[?&]uddg=([^&]+)/.exec(href);
      if (uddg) href = decodeURIComponent(uddg[1]);
      results.push(`• ${stripHtml(m[2])}\n  ${href}\n  ${stripHtml(m[3] || "").slice(0, 200)}`);
    }
    if (!results.length) return `Tidak ada hasil untuk "${query}".`;
    return truncate(`Hasil pencarian "${query}":\n\n${results.join("\n\n")}`, 6000);
  },
};

module.exports = { definitions, handlers };
