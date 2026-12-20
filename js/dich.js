/* dich.js — v2.6: Dịch đoạn văn / câu hỏi bằng AI (Gemini), có nút ẩn/hiện bản dịch và tô từ mới.
 * Dùng chung cho Trộn đề & luyện Reading (tronde.js) và Luyện đề TOEIC (luyende.js).
 * Bản dịch lưu trên máy (localStorage) nên lần sau mở lại không phải hỏi AI nữa.
 * Phần mềm: Lê Duy Nam — GV Trường CĐ Dầu khí */
(function (root) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* đầy bộ nhớ: bỏ qua */ } return null; };
  function hash(s) { let h = 5381; s = String(s); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + s.length.toString(36); }
  const KEY = (k) => 'td.dich.' + k;
  function getC(k) { try { return JSON.parse(ls(KEY(k)) || 'null'); } catch (e) { return null; } }
  function setC(k, v) {
    try { localStorage.setItem(KEY(k), JSON.stringify(v)); }
    catch (e) { // đầy: xóa bớt bản dịch cũ rồi lưu lại
      try { const ks = []; for (let i = 0; i < localStorage.length; i++) { const x = localStorage.key(i); if (x && x.indexOf('td.dich.') === 0) ks.push(x); } ks.slice(0, Math.ceil(ks.length / 2)).forEach(x => localStorage.removeItem(x)); localStorage.setItem(KEY(k), JSON.stringify(v)); } catch (e2) { /* bỏ qua */ }
    }
  }
  const SYS = 'Bạn là giáo viên tiếng Anh dạy TOEIC cho sinh viên cao đẳng Việt Nam (trình độ A2–B1). Bạn dịch tự nhiên, sát nghĩa, dễ hiểu. Chỉ trả lời bằng MỘT đối tượng JSON hợp lệ, không thêm chữ nào khác, không dùng ```.';
  const FORM = 'Trả về đúng dạng JSON: {"vi":"bản dịch tiếng Việt","words":[{"w":"từ hoặc cụm từ, viết đúng y như trong bài","m":"nghĩa tiếng Việt ngắn gọn theo ngữ cảnh","p":"n/v/adj/adv/phr"}]}. Trong "words" chọn 6–15 từ/cụm từ TOEIC đáng học nhất trong bài (mức B1 trở lên, bỏ từ quá dễ như the, is, good, people). Không dịch tên riêng.';
  function prompt(kind, text) {
    if (kind === 'q') return 'Dịch câu hỏi trắc nghiệm TOEIC sau sang tiếng Việt: "vi" là bản dịch câu hỏi (chưa gồm phương án), "opts" là mảng bản dịch từng phương án theo đúng thứ tự A, B, C, D (không ghi nhãn A. B.). Nếu câu có chỗ trống (-------, ___) thì giữ nguyên chỗ trống, KHÔNG được chỉ ra đáp án đúng; phương án là từ/cụm từ đơn lẻ thì ghi nghĩa và từ loại, ví dụ "kỹ lưỡng (adj)". Trả về đúng dạng JSON: {"vi":"…","opts":["…","…"],"words":[{"w":"…","m":"…","p":"…"}]}; "words" chọn 0–8 từ đáng học trong câu (mức B1 trở lên). Không dịch tên riêng.\n\nCÂU HỎI:\n' + text;
    if (kind === 'page') return 'Ảnh là một trang đề thi TOEIC Reading. Hãy dịch sang tiếng Việt toàn bộ đoạn văn (email, thông báo, bài báo…) và các câu hỏi trên trang, giữ số thứ tự câu; mỗi đoạn cách nhau bằng một dòng trống. Với câu điền từ (Part 5/6) chỉ dịch ý câu và giữ chỗ trống, KHÔNG chỉ ra đáp án đúng. ' + FORM;
    return 'Dịch đoạn văn tiếng Anh sau sang tiếng Việt, giữ nguyên cách chia đoạn (mỗi đoạn cách nhau bằng một dòng trống). Chỗ trống đánh số như -------(131) hoặc [131] thì giữ nguyên, KHÔNG điền đáp án. ' + FORM + '\n\nĐOẠN VĂN:\n' + text;
  }
  function parse(t) {
    let s = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) { try { const o = JSON.parse(s.slice(a, b + 1)); if (o && typeof o.vi === 'string') return { vi: o.vi.trim(), opts: Array.isArray(o.opts) ? o.opts.map(x => String(x || '')) : null, words: Array.isArray(o.words) ? o.words.filter(w => w && w.w && w.m).slice(0, 20) : [] }; } catch (e) { /* chữ thường */ } }
    return { vi: s, words: [] };
  }
  /** Tô các từ trong words vào chữ của phần tử el (không đụng thẻ img, button, mark đã có) */
  function mark(el, words) {
    if (!el || !words || !words.length || el.dataset.nwDone) return; el.dataset.nwDone = '1';
    const map = {}; words.forEach(w => { const k = String(w.w).trim().toLowerCase(); if (k.length > 1 && !map[k]) map[k] = w; });
    const keys = Object.keys(map).sort((a, b) => b.length - a.length); if (!keys.length) return;
    const re = new RegExp('(^|[^A-Za-z\\u00C0-\\u024F])(' + keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|') + ')(?![A-Za-z])', 'gi');
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentNode && /^(MARK|SCRIPT|STYLE|BUTTON|TEXTAREA|INPUT|SELECT)$/.test(n.parentNode.nodeName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    const nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
    nodes.forEach(n => {
      const s = n.nodeValue; re.lastIndex = 0; if (!re.test(s)) return; re.lastIndex = 0;
      const f = document.createDocumentFragment(); let last = 0, m;
      while ((m = re.exec(s))) {
        const st = m.index + m[1].length; f.appendChild(document.createTextNode(s.slice(last, st)));
        const w = map[m[2].toLowerCase().replace(/\s+/g, ' ')] || {}; const mk = document.createElement('mark');
        mk.className = 'nwd'; mk.tabIndex = 0; mk.dataset.m = w.m || ''; mk.title = (w.p ? '(' + w.p + ') ' : '') + (w.m || ''); mk.textContent = m[2];
        mk.onclick = (e) => { e.preventDefault(); e.stopPropagation(); mk.dataset.open = mk.dataset.open === '1' ? '0' : '1'; };
        f.appendChild(mk); last = st + m[2].length;
      }
      f.appendChild(document.createTextNode(s.slice(last))); n.parentNode.replaceChild(f, n);
    });
  }
  function boxHtml(r) {
    const paras = String(r.vi || '').split(/\n\s*\n/).map(p => '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>').join('');
    const ws = r.words && r.words.length ? '<div class="trwords"><b>🖍 Từ mới:</b> ' + r.words.map(w => '<span class="trw"><b>' + esc(w.w) + '</b>' + (w.p ? ' <i>' + esc(w.p) + '</i>' : '') + ' — ' + esc(w.m) + '</span>').join('') + '</div>' : '';
    return '<div class="trvi">' + paras + '</div>' + ws + '<div class="hint" style="margin:6px 0 0">Bản dịch do AI tạo, có thể chưa thật chính xác — dùng để hiểu bài.</div>';
  }
  /**
   * Gắn nút dịch.
   * o = { btn, hlBtn?, box, textEl? (phần tử chứa chữ tiếng Anh để tô từ), kind: 'p'|'q'|'page', key, getText(), ask(sys, prompt) → Promise<string>, label? }
   */
  function bind(o) {
    const label = o.label || (o.kind === 'q' ? '🇻🇳 Dịch câu hỏi' : o.kind === 'page' ? '🇻🇳 Dịch trang này' : '🇻🇳 Dịch đoạn văn');
    const hlOn = () => ls('td.dichHl') !== '0';
    const paintHl = () => { if (!o.hlBtn) return; o.hlBtn.classList.toggle('on', hlOn()); if (o.textEl) o.textEl.classList.toggle('nwoff', !hlOn()); };
    let shown = false;
    const show = (r) => {
      o.box.innerHTML = boxHtml(r); o.box.hidden = false; shown = true; o.btn.textContent = '🙈 Ẩn bản dịch'; o.btn.classList.add('on');
      if (o.textEl && r.words && r.words.length) { mark(o.textEl, r.words); if (o.hlBtn) o.hlBtn.hidden = false; paintHl(); }
      if (r.opts && o.optEls) { const els = o.optEls(); r.opts.forEach((t, i) => { const el = els[i]; if (el && t && !el.querySelector('.otvi')) { const sp = document.createElement('span'); sp.className = 'otvi'; sp.textContent = t; el.appendChild(sp); } }); }
    };
    const hide = () => { o.box.hidden = true; shown = false; if (o.optEls) Array.prototype.forEach.call(o.optEls(), el => { const sp = el.querySelector('.otvi'); if (sp) sp.remove(); }); o.btn.textContent = getC(o.key) ? '🇻🇳 Hiện bản dịch' : label; o.btn.classList.remove('on'); };
    o.btn.textContent = getC(o.key) ? '🇻🇳 Hiện bản dịch' : label;
    if (o.hlBtn) { o.hlBtn.hidden = true; o.hlBtn.onclick = () => { ls('td.dichHl', hlOn() ? '0' : '1'); paintHl(); }; }
    const c0 = getC(o.key);
    if (c0) { if (o.textEl && c0.words && c0.words.length) { mark(o.textEl, c0.words); if (o.hlBtn) o.hlBtn.hidden = false; paintHl(); } if (ls('td.dichShow') === '1') show(c0); }
    o.btn.onclick = async () => {
      if (shown) { hide(); ls('td.dichShow', '0'); return; }
      const c = getC(o.key); if (c) { show(c); ls('td.dichShow', '1'); return; }
      o.btn.disabled = true; o.box.hidden = false; o.box.innerHTML = '<div class="muted aicur">AI đang dịch…</div>';
      try {
        const t = await o.ask(SYS, prompt(o.kind, o.kind === 'page' ? '' : o.getText()), (w) => { o.box.innerHTML = '<div class="muted">' + esc(w) + '</div>'; });
        const r = parse(t); if (!r.vi) throw new Error('AI không trả lời. Thử lại.');
        setC(o.key, r); show(r); ls('td.dichShow', '1');
      } catch (e) {
        if (e && e.name === 'AbortError') { o.box.hidden = true; return; }
        o.box.innerHTML = e && e.message === 'NOKEY'
          ? '<div class="msg warn" style="margin:0">Chưa có mã Google Gemini (miễn phí). Thêm mã ở mục <b>⚙️ Mã AI</b> (tab 🤖 AI của Trộn đề hoặc Sổ từ vựng) rồi bấm dịch lại.</div>'
          : '<div class="msg bad row" style="margin:0"><span style="flex:1;min-width:0">' + esc(e && e.message || 'Lỗi') + '</span><button class="btn sm primary">↻ Thử lại</button></div>';
        const rb = o.box.querySelector('button'); if (rb) rb.onclick = () => { o.btn.disabled = false; o.btn.click(); };
      } finally { o.btn.disabled = false; }
    };
  }
  /* ---------- Tổng hợp từ vựng khó trong bài (AI) ---------- */
  const say = (t) => { try { if (root.AndroidTTS && root.AndroidTTS.speak) { root.AndroidTTS.speak(t, 'en-US'); return; } } catch (e) { /* bỏ qua */ }
    try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 0.9; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* bỏ qua */ } };
  function vocabHtml(ws) {
    return '<div style="overflow:auto"><table class="tbl voctbl"><tr><th>#</th><th>Từ</th><th>Nghĩa</th><th>Ví dụ trong bài</th></tr>' + ws.map((w, i) =>
      '<tr><td>' + (i + 1) + '</td><td><button class="spk" data-say="' + esc(w.w) + '" title="Nghe">🔊</button> <b>' + esc(w.w) + '</b>' + (w.p ? ' <i class="muted">' + esc(w.p) + '</i>' : '') + (w.ipa ? '<div class="muted" style="font-size:.85em">' + esc(w.ipa) + '</div>' : '') + '</td><td>' + esc(w.m) + '</td><td class="muted" style="font-size:.9em">' + esc(w.ex || '') + '</td></tr>').join('') + '</table></div>';
  }
  const VQ = {};   // các lượt tổng hợp từ vựng đang chạy nền, theo key
  const VOC_P = (text) => 'Dưới đây là nội dung một bài luyện TOEIC Reading (đoạn văn, câu hỏi, phương án). Hãy liệt kê 20–40 từ/cụm từ TOEIC khó, đáng học nhất xuất hiện trong bài (mức B1 trở lên; bỏ từ quá dễ và tên riêng), theo thứ tự xuất hiện, không trùng nhau. Trả về đúng dạng JSON: {"words":[{"w":"từ ở dạng gốc (cụm từ giữ nguyên)","p":"n/v/adj/adv/phr","ipa":"/phiên âm Anh-Mỹ/","m":"nghĩa tiếng Việt ngắn gọn theo ngữ cảnh","ex":"câu hoặc cụm ngắn trong bài có chứa từ đó"}]}\n\nNỘI DUNG:\n' + text.slice(0, 14000);
  function vocabFetch(o, onWait) {
    if (VQ[o.key]) return VQ[o.key];
    VQ[o.key] = (async () => {
      const t = await o.ask(SYS, VOC_P(o.getText()), onWait);
      let s = String(t || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, ''); const a = s.indexOf('{'), b = s.lastIndexOf('}');
      const j = JSON.parse(s.slice(a, b + 1)); const ws = (j.words || []).filter(w => w && w.w && w.m).slice(0, 60);
      if (!ws.length) throw new Error('AI chưa trả về danh sách. Thử lại.');
      setC(o.key, { words: ws }); return ws;
    })();
    VQ[o.key].catch(() => {}).then(() => { delete VQ[o.key]; });
    return VQ[o.key];
  }
  /** o = { el (thẻ chứa), key, getText(), ask(sys, prompt, onWait) → Promise<string>, auto: 'prefetch' (tự tổng hợp nền khi đang làm bài) | 'show' (trang kết quả: tự hiện) } */
  function vocab(o) {
    const el = o.el; if (!el) return;
    const head = '<div class="row" style="gap:8px;flex-wrap:wrap"><h3 style="margin:0;flex:1;min-width:180px">📚 Từ vựng khó trong bài</h3><button class="btn sm" id="vocGo"></button><button class="btn sm" id="vocCopy" hidden>Sao chép</button></div><div class="hint" style="margin:4px 0 0">AI chọn các từ/cụm từ TOEIC khó trong các đoạn văn, câu hỏi và đáp án của bài, kèm phiên âm, nghĩa và câu ví dụ lấy từ bài.</div><div id="vocOut" style="margin-top:8px"></div>';
    el.innerHTML = head;
    const go = el.querySelector('#vocGo'), out = el.querySelector('#vocOut'), cp = el.querySelector('#vocCopy');
    let shown = false;
    const render = (ws) => {
      out.innerHTML = '<div class="hint" style="margin:0 0 6px">' + ws.length + ' từ · bấm 🔊 để nghe</div>' + vocabHtml(ws); shown = true; go.textContent = 'Ẩn danh sách'; cp.hidden = false;
      out.querySelectorAll('[data-say]').forEach(b => { b.onclick = () => say(b.dataset.say); });
      cp.onclick = () => { const t = ws.map((w, i) => (i + 1) + '. ' + w.w + (w.p ? ' (' + w.p + ')' : '') + (w.ipa ? ' ' + w.ipa : '') + ': ' + w.m + (w.ex ? '\n   VD: ' + w.ex : '')).join('\n'); try { navigator.clipboard.writeText(t); cp.textContent = 'Đã chép ✓'; } catch (e) { /* bỏ qua */ } };
    };
    const c0 = getC(o.key); go.textContent = c0 ? 'Xem danh sách' : '🤖 Tạo danh sách';
    const hint = el.querySelector('.hint');
    go.onclick = async () => {
      if (shown) { out.innerHTML = ''; shown = false; go.textContent = 'Xem danh sách'; cp.hidden = true; return; }
      const c = getC(o.key); if (c && c.words) { render(c.words); return; }
      const text = o.getText(); if (!text.trim()) { out.innerHTML = '<div class="hint">Bài này không có chữ để tìm từ vựng.</div>'; return; }
      go.disabled = true; out.innerHTML = '<div class="muted aicur">AI đang tìm từ vựng khó…</div>';
      try {
        const ws = await vocabFetch(o, (w) => { out.innerHTML = '<div class="muted">' + esc(w) + '</div>'; });
        if (el.isConnected) render(ws);
      } catch (e) {
        if (e && e.name === 'AbortError') { out.innerHTML = ''; return; }
        out.innerHTML = e && e.message === 'NOKEY' ? '<div class="msg warn" style="margin:0">Chưa có mã Google Gemini (miễn phí). Thêm mã ở mục <b>⚙️ Mã AI</b> rồi bấm lại.</div>'
          : '<div class="msg bad row" style="margin:0"><span style="flex:1;min-width:0">' + esc(e && e.message || 'Lỗi') + '</span><button class="btn sm primary">↻ Thử lại</button></div>';
        const rb = out.querySelector('button'); if (rb) rb.onclick = () => go.click();
      } finally { go.disabled = false; }
    };
    // Tự động: trang kết quả thì hiện luôn; khi đang làm bài thì AI tổng hợp nền, xong thì báo "đã sẵn sàng"
    if (o.auto === 'show') { if (o.getText().trim()) go.click(); }
    else if (o.auto === 'prefetch' && !c0 && o.getText().trim()) {
      hint.textContent = '⏳ AI đang tổng hợp từ vựng khó của bài ở chế độ nền — em cứ làm bài tiếp, cuối bài sẽ có danh sách.';
      setTimeout(() => { vocabFetch(o).then(() => { if (el.isConnected && !shown) { go.textContent = 'Xem danh sách ✓'; hint.textContent = '✓ Đã tổng hợp xong — xem ngay hoặc xem ở trang kết quả sau khi nộp bài.'; } })
        .catch(() => { if (el.isConnected) hint.textContent = 'Chưa tổng hợp được tự động (chưa có mã AI hoặc mạng). Bấm “🤖 Tạo danh sách” để thử lại.'; }); }, 2500);
    }
  }
  root.QuizDich = { bind, mark, parse, prompt, hash, SYS, get: getC, vocab, say };
})(window);
