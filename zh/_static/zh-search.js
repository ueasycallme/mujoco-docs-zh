/*
 * 中文站搜索（替代 lunr-search.js）。
 * lunr 按空格切词，中文句子没有空格，整句被当成一个词而搜不到；这里改为子串匹配：
 *   - 空格分隔多个关键词，全部命中才算结果；"引号内" 作为整体短语；
 *   - 中文关键词整体没命中时，退化为按相邻两字（bigram）全部命中；
 *   - 同时匹配中文标题、英文原标题（en_name）和正文，大小写不敏感；
 *   - 排序：标题命中 > 英文标题命中 > 正文命中次数，整页 / 小节略加权。
 * 数据来自同目录下 searchindex.js 的 searchData（由 scripts/build_search.py 生成）。
 */
(function () {
  "use strict";

  const MAX_RESULTS = 300;
  const CJK = /[㐀-鿿]/;

  function parseTerms(query) {
    const terms = [];
    const re = /"([^"]+)"|'([^']+)'|(\S+)/g;
    let m;
    while ((m = re.exec(query)) !== null) {
      const t = (m[1] || m[2] || m[3] || "").trim().toLowerCase();
      if (t) terms.push(t);
    }
    return terms;
  }

  function bigrams(term) {
    const out = [];
    for (let i = 0; i + 1 < term.length; i++) out.push(term.slice(i, i + 2));
    return out;
  }

  // 返回首次命中位置；-1 表示未命中
  function find(text, term) {
    const i = text.indexOf(term);
    if (i >= 0 || !CJK.test(term) || term.length <= 2) return i;
    const grams = bigrams(term);
    return grams.every(g => text.includes(g)) ? text.indexOf(grams[0]) : -1;
  }

  function countHits(text, term) {
    let n = 0, i = text.indexOf(term);
    while (i >= 0 && n < 20) { n++; i = text.indexOf(term, i + term.length); }
    return n;
  }

  function score(doc, terms) {
    const title = (doc.display_name || "").toLowerCase();
    const en = (doc.en_name || "").toLowerCase();
    const body = (doc.content || "").toLowerCase();
    let s = 0, firstPos = -1, firstTerm = null;
    for (const t of terms) {
      const inTitle = find(title, t) >= 0, inEn = find(en, t) >= 0;
      const pos = find(body, t);
      if (!inTitle && !inEn && pos < 0) return null;       // 每个词都必须命中
      s += (inTitle ? 10 : 0) + (inEn ? 5 : 0) + countHits(body, t);
      if (pos >= 0 && firstPos < 0) { firstPos = pos; firstTerm = t; }
    }
    if (doc.type === "doc") s *= 1.5;
    else if (doc.type === "section") s *= 1.2;
    return { score: s, pos: firstPos, term: firstTerm };
  }

  function context(doc, hit) {
    const body = doc.content || "";
    if (hit.pos < 0) return null;
    const len = Math.min(hit.term.length, body.length - hit.pos);
    const start = Math.max(0, hit.pos - 60);
    const end = Math.min(body.length, hit.pos + len + 100);
    return {
      start: (start > 0 ? "…" : "") + body.slice(start, hit.pos),
      highlight: body.slice(hit.pos, hit.pos + len),
      end: body.slice(hit.pos + len, end) + (end < body.length ? "…" : ""),
    };
  }

  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.classList.add(cls);
    return e;
  }

  function render(query, results) {
    const root = document.documentElement.getAttribute("data-content_root") || "";
    const box = document.getElementById("search-results");
    if (!box) return;
    box.appendChild(el("h2", "搜索结果"));
    box.appendChild(el("p", results.length
      ? `找到 ${results.length}${results.length >= MAX_RESULTS ? "+" : ""} 条结果。`
      : "没有找到匹配的结果。可以换个关键词，或用空格分开多个词。", "search-summary"));
    const ul = el("ul", null, "search");
    const hl = encodeURIComponent(query.trim());
    for (const r of results) {
      const d = r.doc, li = document.createElement("li");
      const parent = d.type !== "doc" && searchData.data[d.doc_id] ? searchData.data[d.doc_id].display_name : "";
      const a = el("a", `${parent}${parent ? " — " : ""}${d.display_name}`);
      a.href = encodeURI(`${root}${d.filename}`) + `?highlight=${hl}` + (d.anchor ? `#${d.anchor}` : "");
      li.appendChild(a);
      li.appendChild(el("span", d.display_type || ""));
      const c = context(d, r.hit);
      if (c) {
        const p = el("p", null, "context");
        p.appendChild(document.createTextNode(c.start));
        p.appendChild(el("span", c.highlight, "highlighted"));
        p.appendChild(document.createTextNode(c.end));
        li.appendChild(p);
      }
      ul.appendChild(li);
    }
    box.appendChild(ul);
  }

  function main() {
    const query = new URL(document.location).searchParams.get("q") || "";
    document.querySelectorAll('input[name="q"]').forEach(i => (i.value = query));
    const terms = parseTerms(query);
    if (!terms.length || typeof searchData === "undefined") return render(query, []);
    const results = [];
    for (const doc of searchData.data) {
      const hit = score(doc, terms);
      if (hit) results.push({ doc, hit, s: hit.score });
    }
    results.sort((a, b) => b.s - a.s);
    render(query, results.slice(0, MAX_RESULTS));
  }

  document.addEventListener("DOMContentLoaded", main);
})();
