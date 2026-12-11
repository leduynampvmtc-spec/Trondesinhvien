/* gemini.js — v2.4: gọi Google Gemini (mã miễn phí của sinh viên) dùng chung cho trang Luyện đề TOEIC.
 * Cùng mã với Sổ từ vựng / Trộn đề (localStorage "td.key.gemini" hoặc "aiKey"). Máy chủ bận → tự thử mẫu khác, đợi rồi hỏi lại.
 * Phần mềm: Lê Duy Nam — GV Trường CĐ Dầu khí */
(function (root) {
  'use strict';
  const GEM = 'https://generativelanguage.googleapis.com/v1beta/';
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } return null; };
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const key = () => { let k = ls('td.key.gemini') || ls('aiKey') || ''; if (/^".*"$/.test(k)) { try { k = JSON.parse(k); } catch (e) { /* bỏ qua */ } } return String(k).trim(); };
  async function models(k) {
    const FB = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
    try { const c = JSON.parse(ls('td.gemModels') || 'null'); if (c && c.k === k.slice(-6) && Date.now() - c.t < 5 * 864e5 && c.m.length) return c.m; } catch (e) { /* bỏ qua */ }
    try {
      const r = await fetch(GEM + 'models?pageSize=300', { headers: { 'x-goog-api-key': k } }); if (!r.ok) throw 0; const j = await r.json();
      const ver = n => { const m = n.match(/gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
      const list = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''))
        .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/(image|tts|live|audio|embed|exp|computer|native|robotics)/.test(n))
        .map(n => ({ n, s: ver(n) * 10 - (/lite/.test(n) ? 5 : 0) - (/preview/.test(n) ? 50 : 0) - (/\d{2,}$/.test(n) ? 3 : 0) })).sort((a, b) => b.s - a.s).map(x => x.n);
      const m = Array.from(new Set(list.slice(0, 3).concat(FB))); ls('td.gemModels', JSON.stringify({ k: k.slice(-6), t: Date.now(), m })); return m;
    } catch (e) { return FB; }
  }
  function err(st, txt) {
    if (st === 401 || (st === 400 && /API_KEY_INVALID|API key not valid|Authentication/i.test(txt))) return 'Mã Google Gemini không đúng. Kiểm tra lại mã AI (trong Sổ từ vựng hoặc Trộn đề → ⚙️ Mã AI).';
    if (st === 403) return 'Mã bị chặn hoặc chưa bật dịch vụ cho mã này. Thử tạo mã mới.';
    if (st === 429) return 'Hỏi nhiều quá, đã hết lượt tạm thời. Đợi một lát rồi thử lại.';
    if (st >= 500) return 'Máy chủ AI đang bận, thử lại sau ít giây.';
    return 'Không gọi được AI (lỗi ' + st + ').';
  }
  let ctlNow = null;
  /** prompt: chữ, hoặc mảng parts (có ảnh inline_data) ; onText(chữ đến lúc này) ; onWait(thông báo đang thử lại) */
  async function ask(sys, prompt, onText, onWait) {
    const k = key(); if (!k) throw new Error('NOKEY');
    if (ctlNow) ctlNow.abort(); const ctl = ctlNow = new AbortController();
    const ms = await models(k); let last = '';
    const pref = ls('td.gemModel'); const order = pref && ms.includes(pref) ? [pref].concat(ms.filter(m => m !== pref)) : ms;
    const parts = Array.isArray(prompt) ? prompt : [{ text: prompt }];
    for (let round = 0; round < 3; round++) {
      let busy = false;
      if (round) { onWait && onWait('Máy chủ AI đang bận — tự thử lại lần ' + (round + 1) + '/3…'); await new Promise((res, rej) => { const tm = setTimeout(res, round * 4000); ctl.signal.addEventListener('abort', () => { clearTimeout(tm); rej(Object.assign(new Error('abort'), { name: 'AbortError' })); }, { once: true }); }); }
      for (const m of order) {
        for (const think of (ls('td.gemNoThink') === '1' ? [false] : [true, false])) {
          const gc = { temperature: 0.3, maxOutputTokens: Array.isArray(prompt) ? 16384 : 8192 }; if (think) gc.thinkingConfig = { thinkingLevel: 'low' };
          let r;
          try { r = await fetch(GEM + 'models/' + m + ':streamGenerateContent?alt=sse', { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': k }, body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts }], generationConfig: gc }) }); }
          catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Không kết nối được Google Gemini (đang không có mạng?).'); }
          if (!r.ok) {
            const t = await r.text().catch(() => ''); last = err(r.status, t);
            if (r.status === 400 && think && /thinking/i.test(t)) { ls('td.gemNoThink', '1'); continue; }
            if (r.status === 404 || (r.status === 400 && /model/i.test(t) && !/API key/i.test(t))) break;
            if (r.status >= 500 || r.status === 429) { busy = true; break; }
            throw new Error(last);
          }
          ls('td.gemModel', m);
          const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', out = '';
          for (;;) {
            const x = await rd.read(); if (x.done) break; buf += dec.decode(x.value, { stream: true }); let i;
            while ((i = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line.startsWith('data:')) continue;
              try { const c = ((JSON.parse(line.slice(5)).candidates || [])[0] || {}).content; const t = c && c.parts ? c.parts.filter(p => !p.thought).map(p => p.text || '').join('') : ''; if (t) { out += t; onText && onText(out); } } catch (e) { /* bỏ qua */ }
            }
          }
          if (!out) throw new Error('AI không trả lời (có thể nội dung bị chặn). Thử lại.');
          return { text: out, model: m };
        }
      }
      if (!busy) break;
    }
    throw new Error(last || 'Không tìm thấy mẫu AI phù hợp cho mã này.');
  }
  /** Markdown đơn giản → HTML (tiêu đề, danh sách, bảng, đậm / nghiêng) */
  function md(t) {
    const inl = x => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
    let h = '', list = '', tbl = null; const close = () => { if (list) { h += '</' + list + '>'; list = ''; } if (tbl) { h += '<div style="overflow:auto"><table class="tbl">' + tbl.map((r, i) => '<tr>' + r.map(c => (i ? '<td>' : '<th>') + inl(c) + (i ? '</td>' : '</th>')).join('') + '</tr>').join('') + '</table></div>'; tbl = null; } };
    String(t).split('\n').forEach(l => {
      const s = l.trim(); let m;
      if (/^\|.*\|$/.test(s)) { if (/^\|[\s:|-]+\|$/.test(s)) return; if (list) { h += '</' + list + '>'; list = ''; } (tbl = tbl || []).push(s.slice(1, -1).split('|').map(x => x.trim())); return; }
      if (!s) { close(); return; }
      if ((m = s.match(/^#{1,6}\s+(.*)/))) { close(); h += '<h4>' + inl(m[1]) + '</h4>'; return; }
      if ((m = s.match(/^[-*•]\s+(.*)/))) { if (tbl) close(); if (list !== 'ul') { close(); h += '<ul>'; list = 'ul'; } h += '<li>' + inl(m[1]) + '</li>'; return; }
      if ((m = s.match(/^\d+[.)]\s+(.*)/))) { if (tbl) close(); if (list !== 'ol') { close(); h += '<ol>'; list = 'ol'; } h += '<li>' + inl(m[1]) + '</li>'; return; }
      close(); h += '<p>' + inl(s) + '</p>';
    });
    close(); return h;
  }
  // kiểu chữ cho khung trả lời AI (trang Luyện đề không có sẵn)
  try {
    const st = document.createElement('style');
    st.textContent = '.aians{line-height:1.6;overflow-wrap:anywhere}.aians h4{margin:14px 0 4px;color:var(--brand-2,#0b3d5c);font-size:1.02rem}.aians h4:first-child{margin-top:0}.aians ul,.aians ol{margin:4px 0 8px;padding-left:20px}.aians p{margin:4px 0 8px}.aians table{font-size:.9rem}.aimeta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;font-size:.84rem;color:var(--muted,#667)}.aicur::after{content:"▍";animation:aiblink 1s steps(2) infinite;color:var(--accent,#e8a317)}@keyframes aiblink{50%{opacity:0}}';
    document.head.appendChild(st);
  } catch (e) { /* bỏ qua */ }
  root.QuizGemini = { ask, md, key, esc };
})(window);
