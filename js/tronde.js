/* tronde.js — v2.4 — SINH VIÊN TỰ TRỘN ĐỀ & LUYỆN READING (Part 5 / 6 / 7) + AI PHÂN TÍCH ĐỀ
 * - Nạp đề Word .docx / PDF có chữ / file nén .zip .rar (bộ đọc đề của Trộn đề thi Online v3.3: docx.js, pdfin.js, archive.js).
 * - Ngân hàng, bài đang làm, lịch sử lưu ngay trên máy (IndexedDB "tronde"), không cần máy chủ.
 * - Làm bài: trộn câu / phương án, giờ chuẩn TOEIC Reading (Part 5: 10 phút, Part 6: 10 phút, Part 7: 55 phút),
 *   cho / không cho quay lại câu trước, hiện đáp án ngay sau mỗi câu (ôn tập), xem lại câu sai sau khi nộp.
 * - AI: Google Gemini (miễn phí) — phân tích đề, sửa đề, tìm từ vựng khó.
 * Phần mềm: Lê Duy Nam — GV Trường CĐ Dầu khí */
(function () {
  'use strict';
  const { $, $$, esc, toast, fmtSec, fmtTime } = QA;
  const LET = 'ABCDEFGH';
  const STD = { 5: { n: 30, min: 10 }, 6: { n: 16, min: 10 }, 7: { n: 54, min: 55 } };   // giờ chuẩn Reading TOEIC (75 phút / 100 câu)
  const app = $('#app');
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, String(v)); } catch (e) { /* bỏ qua */ } };
  const jget = (k, d) => { try { const v = lsGet(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const jset = (k, v) => lsSet(k, v == null ? null : JSON.stringify(v));
  const strip = (h) => { const d = document.createElement('div'); d.innerHTML = String(h || ''); return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
  const normAns = (s) => String(s == null ? '' : s).normalize('NFC').replace(/[\u2018\u2019\u02BC`´]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').trim().replace(/^["'(]+|["'.!?,;:)]+$/g, '').trim().toLowerCase();

  /* ============================ lưu trữ trên máy ============================ */
  const DB = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        let rq; try { rq = indexedDB.open('tronde', 1); } catch (e) { rej(e); return; }
        rq.onupgradeneeded = () => { const db = rq.result; ['banks', 'hist'].forEach(n => { if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' }); }); };
        rq.onsuccess = () => { this._db = rq.result; res(this._db); };
        rq.onerror = () => rej(rq.error);
      });
    },
    async run(store, mode, fn) {
      const db = await this.open();
      return new Promise((res, rej) => { const t = db.transaction(store, mode); let out; const r = fn(t.objectStore(store)); if (r) r.onsuccess = () => { out = r.result; }; t.oncomplete = () => res(out); t.onerror = t.onabort = () => rej(t.error || new Error('Lỗi lưu trữ')); });
    },
    all(s) { return this.run(s, 'readonly', st => st.getAll()); },
    get(s, k) { return this.run(s, 'readonly', st => st.get(k)); },
    put(s, v) { return this.run(s, 'readwrite', st => { st.put(v); }); },
    del(s, k) { return this.run(s, 'readwrite', st => { st.delete(k); }); }
  };
  let BANKS = [];
  /* v2.7: hộp thông báo nạp đề dùng chung — việc nạp chạy tiếp khi chuyển sang tab khác */
  const JOBBOX = document.createElement('div'); JOBBOX.id = 'parseMsg';
  let JOBQ = Promise.resolve(), JOBN = 0;
  /** chữ ký nội dung ngân hàng: trùng chữ ký = trùng bộ đề → bỏ qua khi nạp lại */
  function bankSig(b) {
    if (b.sig) return b.sig;
    const t = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    let h = 5381; const str = b.questions.map(q => t(q.stem) + '|' + (q.options || []).map(t).join('|') + '|' + (q.correct || []).join(',')).join('\n') + '#' + (b.groups || []).map(g => t(g.stem)).join('\n');
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + '.' + b.questions.length;
  }
  async function loadBanks() { try { BANKS = (await DB.all('banks')).sort((a, b) => a.addedAt - b.addedAt); } catch (e) { BANKS = []; } }

  /* ============================ thống kê ngân hàng ============================ */
  const usable = (q) => !!q && !q.disabled && q.skill !== 'L' && q.skill !== 'S' && ((q.type === 'mc' && q.options && q.options.length >= 2 && q.correct && q.correct.length) || (q.type === 'fill' && q.blanks && q.blanks.length && q.blanks.every(b => b && b.length)));
  function stats(b) {
    const s = { n: 0, parts: { 5: 0, 6: 0, 7: 0 }, other: 0, skip: 0, noKey: 0 };
    b.questions.forEach(q => {
      if (!usable(q)) { s.skip++; if (q.type === 'mc' && (!q.correct || !q.correct.length)) s.noKey++; return; }
      s.n++; if (s.parts[q.part] != null) s.parts[q.part]++; else s.other++;
    });
    return s;
  }

  /* ================================ khung trang ================================ */
  let TAB = lsGet('td.tab') || 'banks';
  function shell(inner) {
    document.body.classList.remove('exam');
    app.innerHTML = '<header class="topbar"><div class="wrap"><a class="brand" href="index.html" style="color:#fff;text-decoration:none;display:flex;align-items:center;gap:10px"><span class="logo">T</span><b style="white-space:nowrap">Trộn đề</b></a><span class="spacer"></span><a class="btn sm" href="tuvung/index.html">Từ vựng</a><a class="btn sm" href="luyende.html">Luyện đề</a></div></header>' +
      '<main class="wrap" style="padding-top:14px;padding-bottom:30px"><div class="tdtabs">' +
      [['banks', '1. Ngân hàng đề'], ['make', '2. Làm bài'], ['hist', '3. Kết quả'], ['ai', '🤖 AI phân tích đề']].map(t => '<button class="tdtab' + (TAB === t[0] ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>').join('') +
      '</div><div id="tdbody">' + inner + '</div><div style="margin-top:22px">' + QA.AUTHOR_HTML + '</div></main>';
    $$('.tdtab').forEach(b => b.onclick = () => { TAB = b.dataset.t; lsSet('td.tab', TAB); render(); });
  }
  async function render() {
    await loadBanks();
    if (TAB === 'make') return renderMake();
    if (TAB === 'hist') return renderHist();
    if (TAB === 'ai') return renderAI();
    return renderBanks();
  }

  /* ================================ 1. NGÂN HÀNG ================================ */
  function renderBanks() {
    const cur = jget('td.cur', null);
    const rows = BANKS.map(b => {
      const s = stats(b), p = s.parts;
      const tags = (p[5] ? '<span class="pill">Part 5: ' + p[5] + '</span>' : '') + (p[6] ? '<span class="pill">Part 6: ' + p[6] + '</span>' : '') + (p[7] ? '<span class="pill">Part 7: ' + p[7] + '</span>' : '') + (s.other ? '<span class="pill">' + (p[5] || p[6] || p[7] ? 'Câu khác: ' : 'Trắc nghiệm: ') + s.other + '</span>' : '') + (s.noKey ? '<span class="pill warn">' + s.noKey + ' câu chưa có đáp án</span>' : '') + (b.questions.some(q => q.aiKey) ? '<span class="pill">🤖 đáp án do AI tạo</span>' : '');
      return '<div class="card bk" data-b="' + b.id + '"><div class="row" style="align-items:flex-start"><label class="bksel" title="Chọn để xóa nhiều"><input type="checkbox" data-sel="' + b.id + '"></label><div style="flex:1;min-width:0"><h3>' + esc(b.name) + '</h3><div class="hint" style="margin:2px 0 0">' + s.n + ' câu làm được' + (s.skip ? ' · bỏ qua ' + s.skip + ' câu (nghe / tự luận / chưa có đáp án)' : '') + ' · nạp ' + fmtTime(b.addedAt) + '</div><div class="tags">' + tags + '</div></div></div>' +
        '<div class="acts">' + (s.noKey ? '<button class="btn primary" data-a="aikey">🤖 Tạo đáp án bằng AI</button>' : '') + '<button class="btn primary" data-a="go">▶ Làm bài</button><button class="btn" data-a="view">Xem / sửa đáp án</button><button class="btn" data-a="ai">🤖 AI</button><button class="btn" data-a="ren">Đổi tên</button><button class="btn danger" data-a="del">Xóa</button></div></div>';
    }).join('');
    shell((cur ? '<div class="msg info row"><span style="flex:1">Em đang làm dở một bài (' + esc(cur.title) + ') — ' + curInfo(cur) + '.</span><button class="btn primary" id="resume">▶ Làm tiếp</button></div>' : '') +
      '<div class="card"><h2 style="margin:0 0 4px">Nạp đề trắc nghiệm</h2><p class="hint" style="margin:0 0 10px">Chọn file <b>Word .docx</b>, <b>PDF có chữ</b> (xuất từ Word) hoặc file nén <b>.zip / .rar</b> chứa nhiều đề — mỗi file Word / PDF là 1 ngân hàng. Đáp án đúng: nhãn <u>A)</u> được gạch chân, có dấu *, hoặc dòng “Đáp án: B”. Nhận cả đề dạng <b>“101. … (A) (B) (C) (D)”</b> (kể cả PDF chia 2 cột); <b>đề chưa có đáp án</b> → 🤖 Gemini tự tạo đáp án khi nạp (cần mã Gemini miễn phí). Muốn luyện riêng Part 5 / 6 / 7: trong đề ghi dòng tiêu đề <b>Part 5</b>, <b>Part 6</b>, <b>Part 7</b> trước mỗi phần. Đề lưu ngay trên máy này.</p>' +
      '<label class="drop" id="drop"><input type="file" id="fileIn" multiple accept=".docx,.pdf,.zip,.rar,application/zip,application/x-rar-compressed,application/vnd.rar" class="hide"><b>＋ Chọn file đề</b><span class="hint" style="display:block;margin:4px 0 0">hoặc kéo thả file vào đây</span></label>' +
      '<div class="row" style="margin-top:8px"><a class="btn sm" href="mau/Mau_de_Tieng_Anh_Tron_de_thi.docx" download>Tải file Word mẫu đề Tiếng Anh</a><a class="btn sm" href="mau/Mau_soan_de_Tron_de_thi.docx" download>Tải file Word mẫu trắc nghiệm</a></div><div id="parseMsg"></div></div>' +
      (BANKS.length ? '<div class="card selbar row"><label class="row" style="gap:6px;flex:1;min-width:160px"><input type="checkbox" id="selAll"> <b>Chọn tất cả</b> <span class="hint" style="margin:0" id="selN">(' + BANKS.length + ' ngân hàng)</span></label><button class="btn danger sm" id="delSel" disabled>🗑 Xóa đã chọn</button><button class="btn danger sm" id="delAll">🗑 Xóa tất cả</button></div><div class="bkgrid">' + rows + '</div>' : '<div class="card empty"><div class="big">📚</div><b>Chưa có đề nào</b><div class="hint">Bấm <b>＋ Chọn file đề</b> để bắt đầu.</div></div>'));
    if ($('#resume')) $('#resume').onclick = () => resume();
    $('#parseMsg').replaceWith(JOBBOX);
    // v2.7: chọn nhiều ngân hàng để xóa / xóa tất cả
    const selBoxes = $$('[data-sel]'), selUpd = () => { const n = selBoxes.filter(c => c.checked).length; if ($('#delSel')) { $('#delSel').disabled = !n; $('#delSel').textContent = '🗑 Xóa đã chọn' + (n ? ' (' + n + ')' : ''); } if ($('#selAll')) $('#selAll').checked = n && n === selBoxes.length; };
    selBoxes.forEach(c => c.onchange = selUpd);
    if ($('#selAll')) $('#selAll').onchange = (e) => { selBoxes.forEach(c => { c.checked = e.target.checked; }); selUpd(); };
    const delMany = async (ids) => { for (const id of ids) await DB.del('banks', id); toast('Đã xóa ' + ids.length + ' ngân hàng'); render(); };
    if ($('#delSel')) $('#delSel').onclick = () => { const ids = selBoxes.filter(c => c.checked).map(c => c.dataset.sel); if (ids.length && confirm('Xóa ' + ids.length + ' ngân hàng đã chọn khỏi máy này?')) delMany(ids); };
    if ($('#delAll')) $('#delAll').onclick = () => { if (confirm('Xóa TẤT CẢ ' + BANKS.length + ' ngân hàng đề đã nạp khỏi máy này?\n(Kết quả làm bài cũ vẫn giữ.)') && confirm('Chắc chắn xóa hết? Không lấy lại được.')) delMany(BANKS.map(b => b.id)); };
    $('#fileIn').onchange = (e) => { handleFiles(Array.from(e.target.files)); e.target.value = ''; };
    const drop = $('#drop');
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handleFiles(Array.from(e.dataTransfer.files)); });
    $$('.bk').forEach(c => {
      const b = BANKS.find(x => x.id === c.dataset.b);
      $$('[data-a]', c).forEach(btn => btn.onclick = async () => {
        const a = btn.dataset.a;
        if (a === 'go') { jset('td.pick', [b.id]); TAB = 'make'; lsSet('td.tab', TAB); render(); }
        else if (a === 'view') viewBank(b);
        else if (a === 'aikey') {
          if (!AI.gemini.getKey()) { toast('Chưa có mã Gemini — thêm mã ở mục ⚙️ Mã AI'); TAB = 'ai'; lsSet('td.tab', TAB); await render(); const st = $('#aiset'); if (st) { st.open = true; st.scrollIntoView({ behavior: 'smooth' }); } return; }
          btn.disabled = true; const t0 = btn.textContent;
          try { const k = await aiKeyBank(b, (d, n) => { btn.textContent = '🤖 Đang tạo… ' + d + '/' + n; }); toast('Gemini đã tạo đáp án cho ' + k + ' câu'); render(); }
          catch (e) { btn.disabled = false; btn.textContent = t0; alert('Chưa tạo được đáp án: ' + (e.message === 'NOKEY' ? 'chưa có mã Gemini' : e.message)); }
        }
        else if (a === 'ai') { lsSet('td.aiBank', b.id); TAB = 'ai'; lsSet('td.tab', TAB); render(); }
        else if (a === 'ren') { const n = prompt('Tên ngân hàng:', b.name); if (n && n.trim()) { b.name = n.trim(); await DB.put('banks', b); render(); } }
        else if (a === 'del') { if (confirm('Xóa ngân hàng "' + b.name + '" khỏi máy này?')) { await DB.del('banks', b.id); render(); } }
      });
    });
  }
  function handleFiles(files) {
    if (!files || !files.length) return;
    if (!JOBN) JOBBOX.innerHTML = '';
    JOBN++; if (window.QuizBG) QuizBG.start('Đang nạp ' + files.length + ' file đề…');
    JOBQ = JOBQ.then(() => handleFiles1(files)).catch(e => { JOBBOX.insertAdjacentHTML('beforeend', '<div class="msg bad">' + esc(e && e.message || e) + '</div>'); })
      .then(() => { JOBN--; if (window.QuizBG) QuizBG.done(); });
    return JOBQ;
  }
  async function handleFiles1(files) {
    const msg = JOBBOX;
    const sigs = new Set(BANKS.map(bankSig)); let dupN = 0, newN = 0;
    if (window.QuizBG) QuizBG.set('Đang nạp đề: ' + files.map(f => f.name).join(', ').slice(0, 60));
    const add = (cls, h) => { msg.insertAdjacentHTML('beforeend', '<div class="msg ' + cls + '">' + h + '</div>'); };
    const arch = files.filter(f => /\.(zip|rar)$/i.test(f.name)), rest = files.filter(f => !/\.(zip|rar)$/i.test(f.name)), book = [];
    // file nghe / ảnh / .txt đáp án đi kèm → bộ đề TOEIC nguyên bộ (như v3.3): chuyển sang Luyện đề TOEIC
    for (let i = rest.length - 1; i >= 0; i--) if (/\.(mp3|m4a|wav|ogg|aac|txt|csv|jpe?g|png|heic|webp)$/i.test(rest[i].name)) book.push(rest.splice(i, 1)[0]);
    for (const z of arch) {
      add('info" data-wait="1', 'Đang giải nén ' + esc(z.name) + '…');
      try {
        const all = await QuizArchive.extract(z);
        const media = all.filter(f => /\.(mp3|m4a|wav|ogg|aac)$/i.test(f.name));
        if (media.length && !all.some(f => /\.docx$/i.test(f.name))) {   // v3.3: zip có PDF đề + file nghe (+ đáp án) = bộ đề TOEIC nguyên bộ
          add('ok', '📦 ' + esc(z.name) + ': ' + all.length + ' file (PDF đề, file nghe, đáp án) → là <b>bộ đề TOEIC nguyên bộ</b>, mở bằng Luyện đề TOEIC.');
          book.push(z); const w0 = msg.querySelector('[data-wait]'); if (w0) w0.remove(); continue;
        }
        const pick = all.filter(f => /\.(docx|pdf)$/i.test(f.name)).sort((a, b) => (a.relPath || a.name).localeCompare(b.relPath || b.name, 'vi', { numeric: true }));
        const doc = all.filter(f => /\.doc$/i.test(f.name));
        add(pick.length ? 'ok' : 'bad', '📦 ' + esc(z.name) + ': ' + (pick.length ? 'có <b>' + pick.length + ' file Word / PDF</b> → mỗi file là 1 ngân hàng.' : 'không có file Word / PDF nào.') + (doc.length ? '<br>⚠ ' + doc.length + ' file .doc (Word cũ) không đọc được — mở bằng Word, Lưu thành .docx.' : '') + (all.some(f => /\.mp3$/i.test(f.name)) && !pick.length ? '<br>Đây là bộ đề có file nghe → dùng mục <a href="luyende.html">Luyện đề TOEIC</a>.' : ''));
        rest.push.apply(rest, pick);
      } catch (e) { add('bad', esc(z.name) + ': ' + esc(e.message || e)); }
      const w = msg.querySelector('[data-wait]'); if (w) w.remove();
    }
    for (const f of rest) {
      const isPdf = /\.pdf$/i.test(f.name);
      if (!isPdf && !/\.docx$/i.test(f.name)) { add('bad', esc(f.name) + ': chỉ nhận Word .docx, PDF, .zip, .rar.'); continue; }
      if (window.QuizBG) QuizBG.set('Đang nạp: ' + f.name);
      try {
        let buf, extra = '';
        if (isPdf) {
          add('info" data-wait="1', 'Đang đọc chữ trong ' + esc(f.name) + '…');
          let p = null; try { p = await QuizPdfIn.toDocx(f); } finally { const w = msg.querySelector('[data-wait]'); if (w) w.remove(); }
          if (!p.buffer || (p.images && p.chars < 80 * p.pages)) {   // không có chữ / chỉ có vài chữ watermark trên ảnh scan
            // v2.4: PDF scan (ảnh) — đề ngắn (≤ 12 trang) thì nhờ Gemini đọc ảnh, tách câu và chọn đáp án; bộ đề dài có phần Nghe → Luyện đề
            if (p.pages <= 12 && AI.gemini.getKey()) {
              add('info" data-wait="1', '🤖 ' + esc(f.name) + ': PDF dạng ảnh scan (' + p.pages + ' trang) — đang nhờ Gemini đọc đề và tạo đáp án… <span data-prog></span>');
              const w = msg.querySelector('[data-wait]');
              try {
                const b = await aiOcrPdf(f, (t) => { const pg = w && w.querySelector('[data-prog]'); if (pg) pg.textContent = t; });
                inferParts(b); b.sig = bankSig(b);
                if (sigs.has(b.sig)) { dupN++; add('warn', esc(f.name) + ': bộ đề này <b>đã có</b> trong ngân hàng — bỏ qua, không nạp lại.'); continue; }
                sigs.add(b.sig); newN++; await DB.put('banks', b);
                const s2 = stats(b);
                add(s2.n ? 'ok' : 'warn', esc(f.name) + ': 🤖 Gemini đọc được <b>' + s2.n + ' câu</b>' + (s2.parts[5] + s2.parts[6] + s2.parts[7] ? ' (Part 5: ' + s2.parts[5] + ', Part 6: ' + s2.parts[6] + ', Part 7: ' + s2.parts[7] + ')' : '') + ' từ ảnh scan, kèm đáp án và giải thích — nên bấm “Xem / sửa đáp án” xem lại (AI có thể đọc nhầm).');
              } catch (e) { add('bad', esc(f.name) + ': Gemini chưa đọc được đề scan — ' + esc(e.message === 'NOKEY' ? 'chưa có mã Gemini' : e.message)); }
              finally { if (w) w.remove(); }
              continue;
            }
            if (p.pages <= 12) { add('warn', esc(f.name) + ': PDF dạng <b>ảnh scan</b> (không có chữ). Thêm <b>mã Gemini</b> (tab 🤖 AI → ⚙️ Mã AI, miễn phí) rồi nạp lại file này — AI sẽ đọc ảnh, tách câu hỏi và tạo đáp án. Bộ đề TOEIC đầy đủ có file nghe thì dùng Luyện đề TOEIC.'); continue; }
            add('warn', esc(f.name) + ': PDF dạng ảnh chụp / scan, không có chữ để tách câu → mở bằng Luyện đề TOEIC (xem đúng trang đề gốc, tô phiếu trả lời).'); book.push(f); continue;
          }
          if (p.lines && p.lines.some(l => /^\s*LISTENING\s+TEST\b/i.test(l.text))) { add('ok', esc(f.name) + ': là <b>đề TOEIC nguyên bộ</b> (có phần LISTENING TEST) → mở bằng Luyện đề TOEIC.'); book.push(f); continue; }
          buf = p.buffer; extra = ' (đọc từ PDF — nên bấm “Xem / sửa đáp án” kiểm tra lại)';
        } else buf = await f.arrayBuffer();
        const r = await QuizDocx.parseDocx(buf, f.name.replace(/\.pdf$/i, '.docx'), { english: true });
        if (!r.questions.length) { add('bad', esc(f.name) + ': không nhận ra câu hỏi nào (cần dạng “Câu 1:” / “1.” với phương án A) B) C) D)).'); continue; }
        const b = { id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: r.name, file: f.name, addedAt: Date.now(), questions: r.questions, groups: r.groups || [] };
        inferParts(b); b.sig = bankSig(b);
        if (sigs.has(b.sig)) { dupN++; add('warn', esc(f.name) + ': bộ đề này <b>đã có</b> trong ngân hàng — bỏ qua, không nạp lại.'); continue; }
        sigs.add(b.sig); newN++;
        await DB.put('banks', b);
        let s = stats(b);
        if (s.noKey) {
          if (AI.gemini.getKey()) {
            add('info" data-wait="1', '🤖 ' + esc(f.name) + ': đề chưa có đáp án (' + s.noKey + ' câu) — đang nhờ Gemini tạo đáp án… <span data-prog></span>');
            const w = msg.querySelector('[data-wait]');
            try { const k = await aiKeyBank(b, (d, n) => { const pg = w && w.querySelector('[data-prog]'); if (pg) pg.textContent = d + '/' + n; }); extra += ' · 🤖 Gemini đã tạo đáp án cho ' + k + ' câu (nên bấm “Xem / sửa đáp án” xem lại)'; }
            catch (e) { extra += ' · ⚠ Chưa tạo được đáp án bằng AI: ' + esc(e.message === 'NOKEY' ? 'chưa có mã Gemini' : e.message) + ' — bấm nút “🤖 Tạo đáp án bằng AI” ở thẻ đề để thử lại'; }
            finally { if (w) w.remove(); }
            s = stats(b);
          } else extra += ' · Đề chưa có đáp án: thêm mã Gemini (tab 🤖 AI → ⚙️ Mã AI, miễn phí) rồi bấm “🤖 Tạo đáp án bằng AI” ở thẻ đề, hoặc tự đánh đáp án ở “Xem / sửa đáp án”';
        }
        add(s.noKey ? 'warn' : 'ok', esc(f.name) + ': nhận <b>' + s.n + ' câu</b>' + (!s.n && s.noKey ? ' làm được (đọc ra ' + s.noKey + ' câu trắc nghiệm nhưng chưa có đáp án)' : '') + (s.parts[5] + s.parts[6] + s.parts[7] ? ' (Part 5: ' + s.parts[5] + ', Part 6: ' + s.parts[6] + ', Part 7: ' + s.parts[7] + ')' : '') + (s.skip ? '; bỏ qua ' + s.skip + ' câu' + (s.noKey ? ', trong đó ' + s.noKey + ' câu chưa có đáp án' : '') : '') + extra + '.');
      } catch (e) { add('bad', esc(f.name) + ': ' + esc(e.message || e)); }
    }
    await loadBanks();
    if (dupN) add('info', 'Bỏ qua <b>' + dupN + '</b> bộ đề trùng (đã có sẵn trong ngân hàng).');
    if (TAB === 'banks' && !P && !document.body.classList.contains('exam')) renderBanks();
    else toast('✓ Đã nạp xong ' + newN + ' ngân hàng đề' + (dupN ? ' (bỏ qua ' + dupN + ' bộ trùng)' : '') + ' — xem ở mục 1. Ngân hàng đề');
    if (book.length) await toBook(book);
  }
  /** Đề TOEIC đánh số 101–200 mà không có dòng "Part": suy ra Part theo số câu chuẩn (101–130 = Part 5, 131–146 = Part 6, 147–200 = Part 7) */
  function inferParts(b) {
    b.questions.forEach(q => {
      if (q.part || q.skill === 'L' || q.skill === 'S' || q.skill === 'W') return;
      const n = parseInt(q.num, 10); if (!(n >= 101 && n <= 200)) return;
      q.part = n <= 130 ? 5 : n <= 146 ? 6 : 7;
    });
  }
  /** Chuyển file bộ đề TOEIC nguyên bộ sang trang Luyện đề TOEIC (lưu tạm trong máy rồi mở trang) */
  async function toBook(files) {
    const box = JOBBOX;
    const go = async () => {
      try {
        const db = await new Promise((res, rej) => { const r = indexedDB.open('td-handoff', 1); r.onupgradeneeded = () => r.result.createObjectStore('x'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        await new Promise((res, rej) => { const t = db.transaction('x', 'readwrite'); t.objectStore('x').put(files, 'files'); t.oncomplete = res; t.onerror = () => rej(t.error); });
        location.href = 'luyende.html#nap';
      } catch (e) { toast('Không chuyển được — mở Luyện đề TOEIC rồi chọn lại file'); }
    };
    if (box) {
      box.insertAdjacentHTML('beforeend', '<div class="msg info row"><span style="flex:1">' + files.map(f => esc(f.name)).join(', ') + ': bộ đề TOEIC nguyên bộ (đề có phần Nghe / PDF scan) — làm ở <b>Luyện đề TOEIC</b>.</span><button class="btn primary" id="toBook">Mở trong Luyện đề TOEIC →</button></div>');
      const bs = box.querySelectorAll('#toBook'); bs[bs.length - 1].onclick = go;
    } else go();
  }
  /** v2.4: đọc đề PDF scan bằng Gemini (ảnh từng trang) → ngân hàng câu hỏi có đáp án */
  async function aiOcrPdf(file, onProg) {
    const base = new URL('js/vendor/', location.href).href;
    const L = await import(base + 'pdf.min.mjs'); L.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    const task = L.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }); const doc = await task.promise;
    const imgs = [];
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        onProg && onProg('chuẩn bị trang ' + i + '/' + doc.numPages);
        const page = await doc.getPage(i), v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 1600 / v1.width });
        const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: c, viewport: vp }).promise;
        imgs.push(cv.toDataURL('image/jpeg', 0.82).split(',')[1]); page.cleanup();
      }
    } finally { try { task.destroy(); } catch (e) { /* bỏ qua */ } }
    const sys = 'You are an expert TOEIC teacher. You transcribe scanned English multiple-choice tests exactly and answer them correctly. Reply with JSON only, no markdown.';
    const ask = 'These images are pages of an English test (TOEIC Reading style). Transcribe EVERY multiple-choice question exactly as printed (keep "-------" blanks). For Part 6/7 texts, transcribe the full passage once. Then choose the correct answer for each question.\nReturn ONE JSON object:\n{"passages":[{"id":"P<number of the first question that refers to it>","title":"<e.g. Questions 131-134 refer to the following e-mail.>","text":"<full passage text, keep line breaks with \\n; write blanks as their question number like (131)>"}],\n "questions":[{"num":<printed number>,"passage":"<passage id or empty>","stem":"<question text>","options":["<A text>","<B text>","<C text>","<D text>"],"answer":"<letter>","why":"<giải thích rất ngắn bằng tiếng Việt, tối đa 25 từ>"}]}\nFor Part 6 blank questions with no question text, use stem "Choose the best answer for blank (<num>)." Skip directions and example items. Do not invent questions that are not on the pages.';
    const P = [], Q = [];
    for (let s0 = 0; s0 < imgs.length; s0 += 4) {
      onProg && onProg('Gemini đang đọc trang ' + (s0 + 1) + '–' + Math.min(imgs.length, s0 + 4) + '/' + imgs.length + '…');
      const parts = [{ text: ask + (Q.length ? '\nQuestions already read from earlier pages end at number ' + Q[Q.length - 1].num + '; if a passage started on an earlier page, reuse id "P' + (Q.length ? Q[Q.length - 1].num : '') + '" style ids.' : '') }].concat(imgs.slice(s0, s0 + 4).map(d => ({ inline_data: { mime_type: 'image/jpeg', data: d } })));
      const r = await aiAsk('gemini', sys, parts, () => {});
      const t = String(r.text || '').replace(/```(?:json)?/gi, '');
      let o = null; try { o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch (e) { o = null; }
      if (!o || !Array.isArray(o.questions)) throw new Error('Gemini trả lời không đúng dạng — thử lại sau ít phút.');
      (o.passages || []).forEach(x => { if (x && x.id && !P.some(y => y.id === x.id)) P.push(x); });
      o.questions.forEach(x => { if (x && Array.isArray(x.options) && x.options.length >= 2 && !Q.some(y => +y.num === +x.num)) Q.push(x); });
    }
    if (!Q.length) throw new Error('không thấy câu trắc nghiệm nào trên ảnh.');
    Q.sort((a, b) => (+a.num || 0) - (+b.num || 0));
    const groups = [], gi = {};
    const para = (t) => String(t || '').split(/\n+/).map(l => '<p>' + esc(l) + '</p>').join('');
    const questions = Q.map(x => {
      let g = null;
      if (x.passage && P.some(y => y.id === x.passage)) { if (gi[x.passage] == null) { const pp = P.find(y => y.id === x.passage); gi[x.passage] = groups.length; groups.push({ title: pp.title || 'Đoạn văn', stem: para(pp.text), skill: 'R' }); } g = gi[x.passage]; }
      const opts = x.options.map(o => String(o).replace(/^\s*\(?[A-D][).]\s*/, '').trim());
      const k = String(x.answer || '').trim().toUpperCase().charCodeAt(0) - 65;
      const q = { type: 'mc', num: x.num, stem: esc(x.stem || ''), text: String(x.stem || ''), options: opts.map(esc), optText: opts, correct: k >= 0 && k < opts.length ? [k] : [], skill: 'R', aiKey: true, aiOcr: true };
      if (g != null) q.g = g;
      if (x.why) q.aiWhy = String(x.why).slice(0, 300);
      if (!q.correct.length) q.warn = 'Chưa xác định được đáp án đúng';
      return q;
    });
    return { id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: file.name.replace(/\.pdf$/i, ''), file: file.name, addedAt: Date.now(), questions, groups, aiOcr: true };
  }
  function modal(html) { $('#modalBody').innerHTML = html; $('#modal').classList.add('on'); }
  function closeModal() { $('#modal').classList.remove('on'); $('#modalBody').innerHTML = ''; }
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

  function qHtml(b, q, i, opts) {
    opts = opts || {};
    const gr = q.g != null && b.groups ? b.groups[q.g] : null;
    const head = gr && (i === 0 || b.questions[i - 1].g !== q.g) ? '<div class="passage"><b>' + esc(gr.title || 'Đoạn văn') + '</b><div>' + (gr.stem || '') + '</div></div>' : '';
    let body = '';
    if (q.type === 'mc') body = '<ol class="vopts">' + q.options.map((o, k) => '<li class="' + ((q.correct || []).includes(k) ? 'ok' : '') + '"' + (opts.edit ? ' data-set="' + k + '"' : '') + '><b>' + LET[k] + '.</b> ' + o + '</li>').join('') + '</ol>';
    else if (q.type === 'fill') body = '<div class="hint">Đáp án: ' + q.blanks.map((x, k) => '(' + (k + 1) + ') ' + esc(x.join(' / '))).join('; ') + '</div>';
    else body = '<div class="hint">Câu ' + (q.skill === 'L' ? 'nghe' : q.type === 'essay' ? 'tự luận' : '') + ' — không dùng khi luyện ở đây.</div>';
    return head + '<div class="vq' + (usable(q) ? '' : ' off') + '" data-i="' + i + '"><div class="row" style="gap:6px"><b>Câu ' + (i + 1) + '</b>' + (q.num && String(q.num) !== String(i + 1) ? '<span class="hint" style="margin:0">(số trong file: ' + esc(q.num) + ')</span>' : '') + (q.part ? '<span class="pill">Part ' + q.part + '</span>' : '') + (q.warn ? '<span class="pill warn">' + esc(q.warn) + '</span>' : '') + (q.aiKey ? '<span class="pill">🤖 AI</span>' : '') + '</div><div class="vstem">' + q.stem + '</div>' + body + (q.aiWhy ? '<div class="hint aiwhy">🤖 ' + esc(q.aiWhy) + '</div>' : '') + '</div>';
  }
  function viewBank(b) {
    let edit = false;
    const draw = () => {
      modal('<div class="row"><h2 style="margin:0;flex:1;min-width:0">' + esc(b.name) + '</h2><button class="btn sm' + (edit ? ' primary' : '') + '" id="vEdit">' + (edit ? '✓ Xong sửa' : '✎ Sửa đáp án') + '</button><button class="btn sm" id="vClose">Đóng</button></div>' +
        (edit ? '<div class="msg info" style="margin:8px 0">Bấm vào phương án để đặt làm <b>đáp án đúng</b> (bấm lại để bỏ). Câu có nhiều đáp án đúng: bấm tất cả.</div>' : '<p class="hint">Phương án tô xanh là đáp án đúng. AI báo đáp án sai? Bấm <b>✎ Sửa đáp án</b>.</p>') +
        '<div class="vlist">' + b.questions.map((q, i) => qHtml(b, q, i, { edit })).join('') + '</div>');
      $('#vClose').onclick = closeModal;
      $('#vEdit').onclick = () => { edit = !edit; const y = $('#modalBody').scrollTop; draw(); $('#modalBody').scrollTop = y; };
      if (edit) $$('[data-set]').forEach(li => li.onclick = async () => {
        const qi = +li.closest('.vq').dataset.i, k = +li.dataset.set, q = b.questions[qi];
        const c = new Set(q.correct || []); c.has(k) ? c.delete(k) : c.add(k); q.correct = Array.from(c).sort();
        if (q.correct.length) delete q.warn; else q.warn = 'Chưa xác định được đáp án đúng';
        delete q.aiKey; delete q.aiWhy;   // em tự sửa thì không còn là đáp án AI
        await DB.put('banks', b);
        const y = $('#modalBody').scrollTop; draw(); $('#modalBody').scrollTop = y;
      });
    };
    draw();
  }

  /* ================================ 2. TẠO BÀI ================================ */
  function renderMake() {
    if (!BANKS.length) { shell('<div class="card empty"><div class="big">📚</div><b>Chưa có đề nào</b><div class="hint">Vào tab <b>1. Ngân hàng đề</b> để nạp file đề trước.</div></div>'); return; }
    const sv = jget('td.set', {});
    let pick = jget('td.pick', null); if (!pick || !pick.some(id => BANKS.some(b => b.id === id))) pick = [BANKS[BANKS.length - 1].id];
    pick = pick.filter(id => BANKS.some(b => b.id === id));
    const set = Object.assign({ scope: 'parts', parts: [5, 6, 7], cnt: {}, count: '', back: true, each: false, shuf: true, shufOpt: true, limit: true, mins: null }, sv);
    set.pm = Object.assign({ 5: STD[5].min, 6: STD[6].min, 7: STD[7].min }, set.pm || {});   // v2.4: phút chuẩn từng Part (sửa được)
    shell('<div class="card"><h2 style="margin:0 0 8px">Chọn đề</h2><div class="bkpick">' + BANKS.map(b => { const s = stats(b); return '<label class="check"><input type="checkbox" data-bk="' + b.id + '"' + (pick.includes(b.id) ? ' checked' : '') + '> ' + esc(b.name) + ' <span class="hint" style="margin:0">(' + s.n + ' câu)</span></label>'; }).join('') + '</div></div>' +
      '<div class="card"><h2 style="margin:0 0 8px">Phần luyện</h2><div class="row" style="gap:8px;margin:0 0 10px"><span class="hint" style="margin:0">Chọn nhanh:</span><button class="btn sm" data-pre="all">Cả bài Reading · 75 phút</button><button class="btn sm" data-pre="5">Part 5 · 10 phút</button><button class="btn sm" data-pre="6">Part 6 · 10 phút</button><button class="btn sm" data-pre="7">Part 7 · 55 phút</button></div><div class="seg" id="segScope"><button data-s="parts">Reading theo Part 5 / 6 / 7</button><button data-s="all">Tất cả câu trong đề</button></div><div id="scopeBox" style="margin-top:10px"></div></div>' +
      '<div class="card"><h2 style="margin:0 0 8px">Thời gian & cách làm</h2>' +
      '<label class="check"><input type="checkbox" id="oLimit"> Giới hạn thời gian</label><div class="row limrow" id="limRow"><input type="number" id="oMins" min="1" max="300" inputmode="numeric" style="width:96px"><span>phút</span><button class="btn sm" id="oStd" type="button">Giờ chuẩn TOEIC</button></div><div class="hint" id="limHint"></div>' +
      '<label class="check"><input type="checkbox" id="oBack"> Cho quay lại xem / sửa câu trước</label><div class="hint" style="margin:-2px 0 8px 26px">Bỏ chọn = như thi: làm xong câu nào sang câu đó, không quay lại.</div>' +
      '<label class="check"><input type="checkbox" id="oEach"> <span>Hiện đáp án <b>ngay sau mỗi câu</b> (ôn tập: chọn xong thấy đúng / sai và đáp án đúng, câu đã xem bị khóa)</span></label>' +
      '<label class="check"><input type="checkbox" id="oShuf"> Trộn thứ tự câu hỏi (câu cùng một đoạn văn luôn đi cùng nhau)</label>' +
      '<label class="check"><input type="checkbox" id="oShufOpt"> Trộn thứ tự phương án A/B/C/D</label></div>' +
      '<div class="card"><div id="sumBox" class="hint" style="margin:0 0 10px"></div><button class="btn primary big wide" id="oGo">▶ Bắt đầu làm bài</button></div>');
    const sel = () => pick.map(id => BANKS.find(b => b.id === id)).filter(Boolean);
    const avail = () => { const o = { 5: 0, 6: 0, 7: 0, all: 0 }; sel().forEach(b => b.questions.forEach(q => { if (!usable(q)) return; o.all++; if (o[q.part] != null) o[q.part]++; })); return o; };
    // phút cho n câu của Part p theo giờ chuẩn (đủ số câu chuẩn = đúng giờ chuẩn; ít / nhiều hơn thì chia theo tỉ lệ)
    const pMins = (p, n) => n ? set.pm[p] * n / STD[p].n : 0;
    const stdMins = () => {
      const a = avail();
      if (set.scope === 'all') {   // cả đề: câu có Part tính theo giờ chuẩn của Part đó, câu chưa rõ Part ~45 giây / câu
        const want = Math.min(a.all, +set.count || a.all), f = a.all ? want / a.all : 0;
        const m = (pMins(5, a[5]) + pMins(6, a[6]) + pMins(7, a[7]) + (a.all - a[5] - a[6] - a[7]) * 0.75) * f;
        return Math.max(1, Math.ceil(m));
      }
      let m = 0; set.parts.forEach(p => { m += pMins(p, Math.min(a[p], +set.cnt[p] || a[p])); }); return Math.max(1, Math.ceil(m));
    };
    const timeLine = () => {
      const a = avail();
      if (set.scope === 'all') return '';
      const ps = set.parts.filter(p => a[p]).map(p => { const n = Math.min(a[p], +set.cnt[p] || a[p]); return 'Part ' + p + ': ' + n + ' câu · ' + (Math.round(pMins(p, n) * 10) / 10).toString().replace('.', ',') + ' phút'; });
      return ps.length ? ps.join(' + ') + ' → làm tròn ' + stdMins() + ' phút' : '';
    };
    const save = () => { jset('td.set', set); jset('td.pick', pick); };
    const paint = () => {
      const a = avail();
      $$('#segScope button').forEach(b => b.classList.toggle('on', b.dataset.s === set.scope));
      if (set.scope === 'parts') {
        $('#scopeBox').innerHTML = (a[5] + a[6] + a[7] ? '' : '<div class="msg warn" style="margin:0 0 8px">Đề đã chọn chưa chia Part (trong file Word không có dòng tiêu đề “Part 5”, “Part 6”, “Part 7”). Chọn <b>Tất cả câu trong đề</b>, hoặc thêm dòng tiêu đề Part vào file rồi nạp lại.</div>') +
          '<div style="overflow-x:auto"><table class="ptbl"><tr><th></th><th>Part</th><th class="num">Có</th><th class="num">Số câu làm</th><th class="num">Giờ chuẩn (phút / số câu)</th></tr>' + [5, 6, 7].map(p => '<tr><td><input type="checkbox" data-p="' + p + '"' + (set.parts.includes(p) ? ' checked' : '') + (a[p] ? '' : ' disabled') + '></td><td><b>Part ' + p + '</b><div class="hint" style="margin:0">' + ({ 5: 'Điền câu', 6: 'Điền đoạn văn', 7: 'Đọc hiểu' })[p] + '</div></td><td class="num">' + a[p] + '</td><td class="num"><input type="number" min="1" data-c="' + p + '" value="' + esc(set.cnt[p] || '') + '" placeholder="tất cả" style="width:84px"></td><td class="num" style="white-space:nowrap"><input type="number" min="1" max="120" data-pm="' + p + '" value="' + set.pm[p] + '" style="width:64px"> / ' + STD[p].n + '</td></tr>').join('') + '</table></div>' +
          '<div class="msg info" id="timeLine" style="margin:8px 0 0"></div>' +
          '<div class="hint">Giờ chuẩn TOEIC Reading: <b>75 phút / 100 câu</b> = Part 5 (30 câu) 10 phút + Part 6 (16 câu) 10 phút + Part 7 (54 câu) 55 phút. Làm cả bài: chọn cả 3 Part. Làm từng phần: chỉ chọn Part đó. Đề có ít / nhiều câu hơn chuẩn thì thời gian chia theo tỉ lệ. Part 6, 7 lấy nguyên cả đoạn văn nên số câu có thể nhỉnh hơn số đã nhập.</div>';
      } else {
        $('#scopeBox').innerHTML = '<div class="row"><label style="margin:0">Số câu</label><input type="number" min="1" id="oCount" value="' + esc(set.count) + '" placeholder="tất cả (' + a.all + ')" style="width:120px"></div><div class="hint">Lấy ngẫu nhiên từ các đề đã chọn; để trống = lấy hết.</div>';
      }
      $$('[data-p]').forEach(c => c.onchange = () => { const p = +c.dataset.p; set.parts = set.parts.filter(x => x !== p); if (c.checked) set.parts.push(p); set.parts.sort(); set.mins = null; save(); paint(); });
      $$('[data-c]').forEach(c => c.oninput = () => { set.cnt[c.dataset.c] = c.value; set.mins = null; save(); paintTime(); });
      $$('[data-pm]').forEach(c => c.oninput = () => { const v = +c.value; if (v > 0) { set.pm[c.dataset.pm] = v; set.mins = null; save(); paintTime(); } });
      if ($('#oCount')) $('#oCount').oninput = (e) => { set.count = e.target.value; set.mins = null; save(); paintTime(); };
      paintTime();
    };
    const paintTime = () => {
      $('#oLimit').checked = set.limit; $('#limRow').classList.toggle('hide', !set.limit);
      $('#oMins').value = set.mins || stdMins();
      if ($('#timeLine')) { const tl = timeLine(); $('#timeLine').textContent = tl ? 'Giờ chuẩn: ' + tl + (set.mins ? ' (em đang đặt ' + set.mins + ' phút)' : '') : ''; $('#timeLine').classList.toggle('hide', !tl); }
      $('#limHint').textContent = set.limit ? 'Hết giờ tự nộp bài. Thoát giữa chừng thì đồng hồ dừng, làm tiếp chạy tiếp.' : 'Không giới hạn: đồng hồ đếm lên để em biết mình làm mất bao lâu.';
      const a = avail(), n = set.scope === 'all' ? Math.min(a.all, +set.count || a.all) : set.parts.reduce((s, p) => s + Math.min(a[p], +set.cnt[p] || a[p]), 0);
      $('#sumBox').innerHTML = 'Khoảng <b>' + n + ' câu</b>' + (set.limit ? ', <b>' + ($('#oMins').value || stdMins()) + ' phút</b>' : ', không giới hạn thời gian') + (set.back ? ', được quay lại' : ', không quay lại') + (set.each ? ', hiện đáp án sau mỗi câu' : '') + '.';
      $('#oGo').disabled = !n;
    };
    $$('[data-bk]').forEach(c => c.onchange = () => { pick = $$('[data-bk]').filter(x => x.checked).map(x => x.dataset.bk); set.mins = null; save(); paint(); });
    $$('#segScope button').forEach(b => b.onclick = () => { set.scope = b.dataset.s; set.mins = null; save(); paint(); });
    $$('[data-pre]').forEach(b => b.onclick = () => {   // chọn nhanh: cả bài Reading / từng Part, giờ chuẩn
      const v = b.dataset.pre; set.scope = 'parts'; set.cnt = {}; set.mins = null; set.limit = true;
      set.pm = { 5: STD[5].min, 6: STD[6].min, 7: STD[7].min };
      set.parts = v === 'all' ? [5, 6, 7] : [+v];
      const a = avail(); if (!set.parts.some(p => a[p])) toast('Đề đã chọn không có câu ' + (v === 'all' ? 'Part 5/6/7' : 'Part ' + v));
      save(); paint();
    });
    $('#oLimit').onchange = (e) => { set.limit = e.target.checked; save(); paintTime(); };
    $('#oMins').oninput = (e) => { set.mins = +e.target.value || null; save(); paintTime(); };
    $('#oStd').onclick = () => { set.mins = null; save(); paintTime(); };
    [['oBack', 'back'], ['oEach', 'each'], ['oShuf', 'shuf'], ['oShufOpt', 'shufOpt']].forEach(([id, k]) => { $('#' + id).checked = !!set[k]; $('#' + id).onchange = (e) => { set[k] = e.target.checked; save(); paintTime(); }; });
    $('#oGo').onclick = () => { if (!pick.length) return toast('Chọn ít nhất 1 đề'); start(sel(), set, +$('#oMins').value || stdMins()); };
    paint();
  }

  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  /** Gom câu thành "khối": các câu cùng một đoạn văn (g) đi liền nhau */
  function units(b, filter) {
    const out = [], byG = {};
    b.questions.forEach((q, i) => {
      if (!usable(q) || !filter(q)) return;
      if (q.g != null) { const k = q.g; if (!byG[k]) { byG[k] = []; out.push(byG[k]); } byG[k].push(i); }
      else out.push([i]);
    });
    return out.map(u => u.map(i => ({ b: b.id, q: i })));
  }
  function takeUnits(list, n) {
    if (!n) return list; const out = []; let c = 0;
    for (const u of list) { if (c >= n) break; out.push(u); c += u.length; }
    return out;
  }
  function start(banks, set, mins) {
    let blocks = [];
    if (set.scope === 'parts') {
      set.parts.forEach(p => {
        let us = []; banks.forEach(b => { us = us.concat(units(b, q => q.part === p)); });
        if (set.shuf) shuffle(us);
        blocks = blocks.concat(takeUnits(us, +set.cnt[p] || 0));
      });
    } else {
      let us = []; banks.forEach(b => { us = us.concat(units(b, () => true)); });
      if (set.shuf) shuffle(us);
      blocks = takeUnits(us, +set.count || 0);
    }
    const items = [].concat.apply([], blocks).map(it => {
      const q = banks.find(b => b.id === it.b).questions[it.q];
      if (q.type === 'mc') { let perm = q.options.map((_, k) => k); if (set.shufOpt) { const pin = q.pin || [], free = perm.filter(k => !pin[k]), sh = shuffle(free.slice()); let j = 0; perm = perm.map(k => pin[k] ? k : sh[j++]); } it.perm = perm; }
      return it;
    });
    if (!items.length) return toast('Không có câu nào phù hợp');
    const title = banks.map(b => b.name).join(' + ') + (set.scope === 'parts' ? ' · Part ' + set.parts.join(', ') : '');
    const st = { id: 'r' + Date.now().toString(36), title, banks: banks.map(b => b.id), items, ans: {}, locked: {}, i: 0, back: !!set.back, each: !!set.each, limit: set.limit ? mins : 0, left: set.limit ? mins * 60 : null, used: 0, started: Date.now(), scope: set.scope, parts: set.parts };
    jset('td.cur', st); play(st, banks);
  }
  function curInfo(c) { const n = c.items.length, a = c.items.filter((_, k) => { const x = c.ans[k]; return Array.isArray(x) ? x.some(v => v != null && String(v).trim() !== '') : x != null; }).length;
    return 'đã làm ' + a + '/' + n + ' câu, ' + (c.left != null ? 'còn ' + fmtSec(Math.max(0, c.left)) : 'đã làm ' + fmtSec(c.used || 0)); }
  /* v2.9: mở lại phần mềm mà còn bài làm dở → hỏi làm tiếp ngay */
  function askResumeOnOpen() {
    const c = jget('td.cur', null); if (!c || P) return;
    modal('<h2 style="margin-top:0">Làm tiếp bài đang dở?</h2><p><b>' + esc(c.title) + '</b><br>' + curInfo(c) + ' (câu đang làm: ' + ((c.i || 0) + 1) + ').</p>' +
      '<div class="row" style="justify-content:flex-end;flex-wrap:wrap;gap:8px"><button class="btn danger" id="mDrop">Bỏ bài này</button><button class="btn" id="mNo">Để sau</button><button class="btn primary" id="mYes">▶ Làm tiếp</button></div>');
    $('#mNo').onclick = closeModal;
    $('#mYes').onclick = () => { closeModal(); resume(); };
    $('#mDrop').onclick = () => { if (!confirm('Bỏ bài đang làm dở?')) return; jset('td.cur', null); closeModal(); render(); };
  }
  async function resume() {
    const st = jget('td.cur', null); if (!st) return;
    await loadBanks();
    const banks = st.banks.map(id => BANKS.find(b => b.id === id));
    if (banks.some(b => !b)) { jset('td.cur', null); toast('Đề của bài này đã bị xóa'); return render(); }
    play(st, banks);
  }

  /* ================================ LÀM BÀI ================================ */
  let P = null, tick = null;
  function play(st, banks) {
    P = { st, banks: {} }; banks.forEach(b => { P.banks[b.id] = b; });
    document.body.classList.add('exam');
    app.innerHTML = '<div class="qbar"><div class="wrap"><div class="tbox" id="tbox"><small id="tlab"></small><b id="tleft"></b></div><div style="min-width:0;flex:1"><div style="font-weight:700" id="qpos"></div><div class="muted ell" style="font-size:.84rem">' + esc(st.title) + '</div></div><button class="btn sm" id="xExit">Thoát</button><button class="btn sm primary" id="xSubmit">Nộp bài</button></div><div class="prog"><i id="progbar"></i></div></div>' +
      '<main class="wrap" style="padding-top:12px;padding-bottom:30px"><div id="qcard"></div><div class="row qnav"><button class="btn" id="xPrev">← Câu trước</button><span class="spacer"></span><button class="btn primary" id="xNext">Câu sau →</button></div>' +
      (window.QuizDich ? '<div class="card" id="vocCard"></div>' : '') + (st.back ? '<div class="card"><div class="row" style="margin-bottom:8px"><b>Bảng câu hỏi</b><span class="spacer"></span><span class="hint" style="margin:0"><span class="lg ans"></span> đã làm <span class="lg"></span> chưa làm</span></div><div class="pal" id="pal"></div></div>' : '<div class="msg info">Bài này <b>không quay lại</b> câu trước: bấm “Câu sau” là chuyển hẳn.</div>') + '</main>';
    $('#xExit').onclick = () => {
      const nA = st.items.filter((_, k) => answered(k)).length;
      modal('<h2 style="margin-top:0">Thoát bài đang làm?</h2><p>Em đã làm <b>' + nA + '/' + st.items.length + '</b> câu · ' + (st.left != null ? 'thời gian còn <b>' + fmtSec(Math.max(0, st.left)) + '</b>' : 'đã làm <b>' + fmtSec(st.used) + '</b>') + '.</p><p class="hint">Chọn <b>Lưu &amp; thoát</b>: lần sau mở lại phần mềm em làm tiếp đúng câu đang làm, đồng hồ chạy tiếp từ mức thời gian này.</p>' +
        '<div class="row" style="justify-content:flex-end;flex-wrap:wrap;gap:8px"><button class="btn" id="mNo">Ở lại làm bài</button><button class="btn danger" id="mDrop">Bỏ bài này</button><button class="btn primary" id="mYes">💾 Lưu &amp; thoát</button></div>');
      const out = () => { closeModal(); stopPlay(); TAB = 'banks'; lsSet('td.tab', TAB); render(); };
      $('#mNo').onclick = closeModal;
      $('#mYes').onclick = () => { saveCur(); out(); toast('Đã lưu bài làm dở'); };
      $('#mDrop').onclick = () => { if (!confirm('Bỏ bài đang làm? Các câu đã chọn sẽ mất.')) return; jset('td.cur', null); out(); };
    };
    $('#xSubmit').onclick = () => { const blank = st.items.filter((_, k) => !answered(k)).length; if (confirm((blank ? 'Còn ' + blank + ' câu chưa làm. ' : '') + 'Nộp bài?')) finish(''); };
    $('#xPrev').onclick = () => go(st.i - 1);
    $('#xNext').onclick = () => { if (st.i >= st.items.length - 1) { $('#xSubmit').click(); return; } if (!st.back && !answered(st.i) && !confirm('Câu này chưa chọn đáp án. Vẫn sang câu sau (không quay lại được)?')) return; go(st.i + 1); };
    clearInterval(tick); tick = setInterval(onTick, 1000);
    show(); onTick(true); vocabCard(st, P.banks, 'prefetch');
  }
  /* v2.6: tổng hợp từ vựng khó trong bài (đoạn văn + câu hỏi + đáp án) */
  function sessionText(st, banks) {
    const d = document.createElement('div'); const txt = (h) => { d.innerHTML = h || ''; return (d.innerText || d.textContent || '').replace(/\s+\n/g, '\n').trim(); };
    const seen = new Set(), out = [];
    st.items.forEach(it => { const b = banks[it.b]; if (!b) return; const q = b.questions[it.q]; if (!q) return;
      if (q.g != null && b.groups && b.groups[q.g] && !seen.has(it.b + ':' + q.g)) { seen.add(it.b + ':' + q.g); out.push(txt(b.groups[q.g].stem)); }
      out.push(txt(q.stem) + (q.type === 'mc' ? ' | ' + q.options.map(txt).join(' | ') : '')); });
    return out.join('\n');
  }
  function vocabCard(st, banks, auto) {
    const el = $('#vocCard'); if (!el || !window.QuizDich) return;
    const text = sessionText(st, banks);
    QuizDich.vocab({ el, auto, key: 'voc' + QuizDich.hash(text), getText: () => text, ask: (sys, pr, onWait) => aiAsk('gemini', sys, pr, null, onWait, true).then(r => r.text) });
  }
  function stopPlay() { clearInterval(tick); tick = null; P = null; document.body.classList.remove('exam'); }
  function saveCur() { if (P) jset('td.cur', P.st); }
  function onTick(noCount) {
    if (!P) return; const st = P.st;
    if (!noCount && !document.hidden) { st.used++; if (st.left != null) st.left--; }
    if (st.left != null) {
      $('#tlab').textContent = 'Còn lại'; $('#tleft').textContent = fmtSec(Math.max(0, st.left)); $('#tbox').classList.toggle('low', st.left <= 120);
      if (st.left <= 0) { finish('Hết giờ'); return; }
    } else { $('#tlab').textContent = 'Đã làm'; $('#tleft').textContent = fmtSec(st.used); }
    if (st.used % 5 === 0) saveCur();
  }
  const itemQ = (it) => P.banks[it.b].questions[it.q];
  function answered(k) { const a = P.st.ans[k]; return Array.isArray(a) ? a.some(x => x != null && String(x).trim() !== '') : a != null; }
  function isRight(it, a) {
    const q = itemQ(it);
    if (q.type === 'mc') { const ch = (Array.isArray(a) ? a : a == null ? [] : [a]).slice().sort(); const c = q.correct.slice().sort(); return ch.length === c.length && ch.every((x, j) => x === c[j]); }
    const g = Array.isArray(a) ? a : []; return q.blanks.every((alts, j) => alts.some(x => normAns(x) === normAns(g[j])));
  }
  function go(k) {
    const st = P.st; if (k < 0 || k >= st.items.length) return;
    if (k < st.i && !st.back) return;
    st.i = k; saveCur(); show(); window.scrollTo({ top: 0 });
  }
  function show() {
    const st = P.st, k = st.i, it = st.items[k], q = itemQ(it), b = P.banks[it.b];
    const gr = q.g != null && b.groups ? b.groups[q.g] : null;
    const multi = q.type === 'mc' && q.correct.length > 1;
    const lock = !!st.locked[k], a = st.ans[k];
    let body;
    if (q.type === 'mc') {
      body = '<div class="opts">' + it.perm.map((o, d) => {
        const sel = Array.isArray(a) ? a.includes(o) : a === o;
        let cls = sel ? ' sel' : ''; if (lock) { if (q.correct.includes(o)) cls += ' ok'; else if (sel) cls += ' bad'; }
        return '<button class="opt' + cls + '" data-o="' + o + '"' + (lock ? ' disabled' : '') + '><b>' + LET[d] + '</b><span>' + q.options[o] + '</span></button>';
      }).join('') + '</div>' + (multi ? '<div class="hint">Câu này có <b>' + q.correct.length + ' đáp án đúng</b> — chọn đủ.</div>' : '');
    } else {
      const g = Array.isArray(a) ? a : [];
      body = '<div class="fills">' + q.blanks.map((alts, j) => { const ok = lock ? alts.some(x => normAns(x) === normAns(g[j])) : null; return '<label class="fillrow">(' + (j + 1) + ')<input type="text" data-f="' + j + '" value="' + esc(g[j] || '') + '"' + (lock ? ' disabled' : '') + ' autocomplete="off" autocapitalize="off" spellcheck="false" class="' + (ok === true ? 'okf' : ok === false ? 'badf' : '') + '">' + (lock && !ok ? '<span class="hint" style="margin:0">→ ' + esc(alts.join(' / ')) + '</span>' : '') + '</label>'; }).join('') + '</div>';
    }
    const fb = lock && st.each ? '<div class="msg ' + (isRight(it, a) ? 'ok">✔ Đúng rồi!' : 'bad">✘ Chưa đúng. Đáp án đúng: <b>' + (q.type === 'mc' ? q.correct.map(o => LET[it.perm.indexOf(o)]).join(', ') : q.blanks.map(x => x[0]).join('; ')) + '</b>') + '</div>' : '';
    const check = st.each && !lock && (multi || q.type === 'fill') ? '<button class="btn" id="xCheck">Kiểm tra đáp án</button>' : '';
    const DCH = !!window.QuizDich;
    $('#qcard').innerHTML = (gr ? '<details class="card passage" open><summary><b>' + esc(gr.title || 'Đoạn văn') + '</b> <span class="hint" style="margin:0">(bấm để thu gọn)</span></summary><div class="ptext">' + (gr.stem || '') + '</div>' +
        (DCH ? '<div class="trbar"><button class="btn sm" id="trP"></button><button class="btn sm" id="trPh" hidden>🖍 Tô từ mới</button></div><div class="trbox" id="trPbox" hidden></div>' : '') + '</details>' : '') +
      '<div class="card qc"><div class="row" style="gap:6px;margin-bottom:6px"><b>Câu ' + (k + 1) + ' / ' + st.items.length + '</b>' + (q.part ? '<span class="pill">Part ' + q.part + '</span>' : '') + '<span class="spacer"></span><button class="btn sm flbtn' + (st.flag && st.flag[k] ? ' on' : '') + '" id="xFlag" title="Đánh dấu câu chưa chắc để xem lại">' + (st.flag && st.flag[k] ? '⭐ Đã đánh dấu' : '☆ Chưa chắc') + '</button></div><div class="qstem">' + q.stem + '</div>' + body + check + fb +
      (DCH ? '<div class="trbar"><button class="btn sm" id="trQ"></button><button class="btn sm" id="trQh" hidden>🖍 Tô từ mới</button></div><div class="trbox" id="trQbox" hidden></div>' : '') + '</div>';
    if (DCH) {
      const ask = (sys, pr, onWait) => aiAsk('gemini', sys, pr, null, onWait).then(r => r.text);
      if (gr) QuizDich.bind({ kind: 'p', btn: $('#trP'), hlBtn: $('#trPh'), box: $('#trPbox'), textEl: $('#qcard .passage .ptext'), key: 'p' + QuizDich.hash(gr.stem || ''), getText: () => $('#qcard .passage .ptext').innerText, ask });
      const qText = () => { const d = document.createElement('div'); d.innerHTML = q.stem; let t = d.innerText || d.textContent || ''; if (q.type === 'mc') t += '\n' + it.perm.map((o, i) => { d.innerHTML = q.options[o]; return LET[i] + '. ' + (d.innerText || d.textContent || ''); }).join('\n'); return t; };
      QuizDich.bind({ kind: 'q', label: q.type === 'mc' ? '🇻🇳 Dịch câu hỏi & đáp án' : '🇻🇳 Dịch câu hỏi', btn: $('#trQ'), hlBtn: $('#trQh'), box: $('#trQbox'), textEl: $('#qcard .qstem'), key: 'q2' + QuizDich.hash(qText()), getText: qText, ask, optEls: () => $$('#qcard .opt > span') });
    }
    $$('.opt').forEach(btn => btn.onclick = () => {
      const o = +btn.dataset.o;
      if (multi) { const cur = new Set(Array.isArray(st.ans[k]) ? st.ans[k] : []); cur.has(o) ? cur.delete(o) : cur.add(o); st.ans[k] = Array.from(cur); }
      else { st.ans[k] = o; if (st.each) st.locked[k] = true; }
      saveCur(); show(); paintPal();
    });
    $('#xFlag').onclick = () => { st.flag = st.flag || {}; if (st.flag[k]) delete st.flag[k]; else st.flag[k] = 1; saveCur(); show(); };
    $$('[data-f]').forEach(inp => inp.oninput = () => { const g = Array.isArray(st.ans[k]) ? st.ans[k] : []; g[+inp.dataset.f] = inp.value; st.ans[k] = g; saveCur(); paintPal(); });
    if ($('#xCheck')) $('#xCheck').onclick = () => { if (!answered(k)) return toast('Em chưa trả lời câu này'); st.locked[k] = true; saveCur(); show(); };
    $('#xPrev').disabled = !st.back || k === 0;
    $('#xPrev').classList.toggle('hide', !st.back);
    $('#xNext').textContent = k >= st.items.length - 1 ? 'Nộp bài ✓' : 'Câu sau →';
    const n = st.items.length, c = st.items.filter((_, j) => answered(j)).length;
    $('#qpos').textContent = 'Đã làm ' + c + '/' + n; $('#progbar').style.width = (c / n * 100) + '%';
    paintPal();
  }
  function paintPal() {
    const el = $('#pal'); if (!el || !P) return; const st = P.st;
    el.innerHTML = st.items.map((it, j) => { let cls = answered(j) ? ' ans' : ''; if (st.locked[j]) cls = isRight(it, st.ans[j]) ? ' ok' : ' bad'; return '<button class="pb' + cls + (j === st.i ? ' cur' : '') + (st.flag && st.flag[j] ? ' flg' : '') + '" data-j="' + j + '">' + (j + 1) + '</button>'; }).join('');
    $$('.pb', el).forEach(b => b.onclick = () => go(+b.dataset.j));
    const n = st.items.length, c = st.items.filter((_, j) => answered(j)).length; $('#qpos').textContent = 'Đã làm ' + c + '/' + n; $('#progbar').style.width = (c / n * 100) + '%';
  }
  async function finish(reason) {
    if (!P) return; const st = P.st;
    const res = { c: 0, n: st.items.length, blank: 0, parts: {} };
    const det = st.items.map((it, j) => {
      const q = itemQ(it), a = st.ans[j], ok = answered(j) && isRight(it, a);
      if (!answered(j)) res.blank++; if (ok) res.c++;
      const pk = q.part ? 'Part ' + q.part : 'Câu';
      const p = res.parts[pk] || (res.parts[pk] = { c: 0, n: 0 }); p.n++; if (ok) p.c++;
      return ok ? 1 : answered(j) ? 0 : -1;
    });
    const rec = { id: st.id, title: st.title, at: Date.now(), used: st.used, reason, st, det, c: res.c, n: res.n, blank: res.blank, parts: res.parts, score: Math.round(res.c / res.n * 100) / 10 };
    try { await DB.put('hist', rec); } catch (e) { toast('Không lưu được kết quả'); }
    jset('td.cur', null);
    if (window.QP) { try {
      QP.hit(st.items.filter((_, j) => answered(j)).length);
      st.items.forEach((it, j) => {
        const q = itemQ(it), b = P.banks[it.b]; if (!q || q.type !== 'mc' || q.correct.length !== 1) return;
        const id = 'td:' + it.b + ':' + it.q;
        if (det[j] === 1) { QP.right(id); return; }
        const gr = q.g != null && b && b.groups ? b.groups[q.g] : null;
        QP.addWrong({ id, src: 'Trộn đề · ' + (b ? b.name : '') + (q.part ? ' · Part ' + q.part : ''), q: q.text || strip(q.stem), ctx: gr ? (gr.title ? gr.title + '\n\n' : '') + strip(gr.stem).slice(0, 4000) : '', opts: (q.optText || q.options.map(strip)).slice(), a: q.correct[0], e: '' });
      });
    } catch (e) { /* bỏ qua */ } }
    const banks = Object.values(P.banks); stopPlay();
    showResult(rec, banks);
  }

  /* ================================ KẾT QUẢ ================================ */
  function showResult(rec, banks) {
    TAB = 'hist'; lsSet('td.tab', TAB);
    const B = {}; banks.forEach(b => { B[b.id] = b; });
    const st = rec.st; let filt = 'all'; RES = { rec, B };
    const draw = () => {
      const list = st.items.map((it, j) => ({ it, j, d: rec.det[j] })).filter(x => filt === 'all' || (filt === 'wrong' && x.d === 0) || (filt === 'blank' && x.d === -1) || (filt === 'bad' && x.d !== 1) || (filt === 'flag' && st.flag && st.flag[x.j]));
      shell('<div class="card done"><div class="muted">' + esc(rec.title) + ' · ' + fmtTime(rec.at) + ' · làm trong ' + fmtSec(rec.used) + (rec.reason ? ' · ' + esc(rec.reason) : '') + '</div><div class="bigscore">' + rec.score.toFixed(1).replace('.', ',') + '<small>/10</small></div><div class="muted">Đúng <b>' + rec.c + '</b> · Sai <b>' + (rec.n - rec.c - rec.blank) + '</b> · Bỏ trống <b>' + rec.blank + '</b> / ' + rec.n + ' câu</div>' +
        '<div class="ptags">' + Object.keys(rec.parts).sort().map(k => { const p = rec.parts[k], r = p.c / p.n; return '<span class="pill ' + (r >= 0.7 ? 'ok' : r >= 0.5 ? 'warn' : 'bad') + '">' + k + ': ' + p.c + '/' + p.n + '</span>'; }).join('') + '</div>' +
        (st.flag && Object.keys(st.flag).length ? (() => { const fj = Object.keys(st.flag).map(Number), okN = fj.filter(j => rec.det[j] === 1).length; return '<div class="msg info" style="margin-top:10px">⭐ Em đánh dấu <b>' + fj.length + '</b> câu chưa chắc: đúng <b>' + okN + '</b>, sai / bỏ trống <b>' + (fj.length - okN) + '</b>. <a href="#" id="rFlag">Xem các câu này</a></div>'; })() : '') +
        (window.QP && rec.n - rec.c ? '<div class="hint" style="margin-top:8px">📒 Câu sai đã vào <a href="onsai.html">Sổ câu sai</a> để ôn lại đúng lúc sắp quên.</div>' : '') +
        '<div class="acts" style="margin-top:12px"><button class="btn primary" id="rAgain">↻ Làm lại (trộn mới)</button><button class="btn" id="rBack">Về ngân hàng đề</button></div></div>' +
        (rec.n - rec.c ? '<div class="card"><div class="row"><h3 style="margin:0;flex:1">🤖 Chữa &amp; phân tích câu sai</h3><button class="btn primary" id="rAI">' + (rec.aiReview ? '↻ Phân tích lại' : 'Nhờ AI chữa ' + (rec.n - rec.c) + ' câu sai / bỏ trống') + '</button></div><div class="hint" style="margin:6px 0 0">AI giải thích từng câu: đáp án đúng, vì sao em chọn sai, kiến thức cần nhớ — rồi tổng kết điểm yếu và cách ôn. Dùng mã Gemini miễn phí.</div><div id="rAIOut">' + (rec.aiReview ? '<div class="aians" style="margin-top:10px">' + md(rec.aiReview.text) + '</div><div class="aimeta">Đã lưu · ' + fmtTime(rec.aiReview.at) + ' · <button class="btn sm" id="rAICopy">Sao chép</button></div>' : '') + '</div></div>' : '') +
        (window.QuizDich ? '<div class="card" id="vocCard"></div>' : '') + '<div class="card"><div class="row"><h3 style="margin:0;flex:1">Xem lại đề và đáp án</h3><select id="rFilt"><option value="all">Tất cả câu</option><option value="bad">Câu sai + bỏ trống</option><option value="wrong">Chỉ câu sai</option><option value="blank">Chỉ câu bỏ trống</option>' + (st.flag && Object.keys(st.flag).length ? '<option value="flag">⭐ Câu đánh dấu chưa chắc (' + Object.keys(st.flag).length + ')</option>' : '') + '</select></div>' +
        '<div class="rvlist">' + (list.length ? list.map(x => reviewHtml(B, st, x.it, x.j, x.d)).join('') : '<div class="hint">Không có câu nào.</div>') + '</div></div>');
      $('#rFilt').value = filt; $('#rFilt').onchange = (e) => { filt = e.target.value; draw(); };
      if ($('#rFlag')) $('#rFlag').onclick = (e) => { e.preventDefault(); filt = 'flag'; draw(); const f = $('#rFilt'); if (f) f.scrollIntoView({ behavior: 'smooth' }); };
      $('#rAgain').onclick = () => { TAB = 'make'; lsSet('td.tab', TAB); jset('td.pick', st.banks); render(); };
      $('#rBack').onclick = () => { TAB = 'banks'; lsSet('td.tab', TAB); render(); };
      if ($('#rAI')) $('#rAI').onclick = () => aiWrong(rec, B);
      vocabCard(st, B, 'show');
      if ($('#rAICopy')) $('#rAICopy').onclick = () => copy(rec.aiReview.text);
    };
    draw(); window.scrollTo(0, 0);
  }
  /** v2.4: một câu (đã làm) thành chữ cho AI: đề, phương án theo đúng thứ tự em thấy, em chọn gì, đáp án đúng */
  function itemText(B, st, it, j, d, seenG) {
    const b = B[it.b], q = b && b.questions[it.q]; if (!q) return '';
    let s = '';
    const gk = q.g != null ? it.b + ':' + q.g : null;
    if (gk && !seenG.has(gk) && b.groups && b.groups[q.g]) { seenG.add(gk); s += '[' + (b.groups[q.g].title || 'Đoạn văn') + ']\n' + strip(b.groups[q.g].stem).slice(0, 4000) + '\n\n'; }
    s += 'Câu ' + (j + 1) + (q.part ? ' (Part ' + q.part + ')' : '') + ': ' + (q.text || strip(q.stem));
    const a = st.ans[j];
    if (q.type === 'mc') {
      const ot = q.optText || q.options.map(strip);
      s += '\n' + it.perm.map((o, k) => LET[k] + '. ' + ot[o]).join('\n');
      const L = (o) => LET[it.perm.indexOf(o)];
      s += '\nEm chọn: ' + (a == null || (Array.isArray(a) && !a.length) ? '(bỏ trống)' : (Array.isArray(a) ? a.map(L).join(', ') : L(a))) + ' · Đáp án đúng: ' + q.correct.map(L).join(', ');
    } else s += '\nEm điền: ' + q.blanks.map((x, k) => '(' + (k + 1) + ') ' + ((Array.isArray(a) ? a[k] : '') || '—')).join('; ') + ' · Đáp án đúng: ' + q.blanks.map((x, k) => '(' + (k + 1) + ') ' + x.join(' / ')).join('; ');
    return s;
  }
  const WRONG_P = (txt) => 'Đây là các câu sinh viên làm SAI hoặc BỎ TRỐNG trong bài luyện TOEIC Reading. Chữa từng câu, theo đúng thứ tự, mỗi câu một mục:\n### Câu <số> (Part <p>) — Đáp án đúng: <chữ cái>\n- **Vì sao đúng:** …\n- **Vì sao em chọn sai:** (bỏ trống thì ghi mẹo nhận ra đáp án)\n- **Cần nhớ:** điểm ngữ pháp / từ vựng / mẹo, ngắn gọn\n- **Dịch:** câu hỏi (và đáp án đúng) sang tiếng Việt\nNếu thấy đáp án ghi trong đề có vẻ sai, nói rõ. Không lặp lại đề.\n\nCÁC CÂU:\n' + txt;
  const SUM_P = (txt) => 'Dưới đây là danh sách lỗi của sinh viên trong một bài luyện TOEIC (mỗi dòng: câu, Part, dạng câu hỏi, em chọn / đáp án đúng). Hãy tổng kết ngắn gọn:\n### Tổng kết điểm yếu\nBảng | Điểm kiến thức / dạng câu | Số câu sai | Ghi chú |\n### Kế hoạch ôn tập\n3–5 việc cụ thể nên làm trong tuần tới (kèm số câu / thời gian luyện).\n\nDANH SÁCH:\n' + txt;
  async function aiWrong(rec, B) {
    const st = rec.st, out = $('#rAIOut'), btn = $('#rAI'); if (!out) return;
    const list = st.items.map((it, j) => ({ it, j, d: rec.det[j] })).filter(x => x.d !== 1);
    if (!list.length) return;
    btn.disabled = true; out.dataset.live = '1';
    out.innerHTML = '<div class="aians" style="margin-top:10px" id="rAITx"><span class="muted aicur">AI đang chữa bài</span></div><div class="aimeta" id="rAIMeta"></div>';
    const tx = () => $('#rAITx'), meta = () => $('#rAIMeta');
    const N = 12, batches = []; for (let k = 0; k < list.length; k += N) batches.push(list.slice(k, k + N));
    let all = ''; const t0 = Date.now(); let model = '';
    const wait = (w) => { const el = tx(); if (el) el.innerHTML = (all ? md(all) : '') + '<p class="muted aicur">' + esc(w) + '</p>'; };
    try {
      for (let k = 0; k < batches.length; k++) {
        const seen = new Set(), txt = batches[k].map(x => itemText(B, st, x.it, x.j, x.d, seen)).filter(Boolean).join('\n\n');
        if (meta()) meta().textContent = batches.length > 1 ? 'Đang chữa lượt ' + (k + 1) + '/' + batches.length + '…' : '';
        const prefix = all;
        const r = await aiAsk('gemini', SYS, WRONG_P(txt), t => { const el = tx(); if (el) el.innerHTML = md(prefix + t) + '<span class="aicur"></span>'; }, wait);
        all = prefix + r.text + '\n\n'; model = r.model;
      }
      if (meta()) meta().textContent = 'Đang tổng kết…';
      const brief = list.map(x => { const b = B[x.it.b], q = b && b.questions[x.it.q]; if (!q) return ''; const a = st.ans[x.j]; const L = (o) => LET[x.it.perm.indexOf(o)] || '?'; return 'Câu ' + (x.j + 1) + (q.part ? ' Part ' + q.part : '') + ': ' + (q.text || strip(q.stem)).slice(0, 140) + (q.type === 'mc' ? ' | em: ' + (a == null ? 'bỏ trống' : Array.isArray(a) ? a.map(L).join(',') : L(a)) + ' / đúng: ' + q.correct.map(L).join(',') + ' (' + q.correct.map(o => (q.optText || q.options.map(strip))[o]).join(', ').slice(0, 60) + ')' : ''); }).filter(Boolean).join('\n');
      const prefix = all;
      const r2 = await aiAsk('gemini', SYS, SUM_P(brief), t => { const el = tx(); if (el) el.innerHTML = md(prefix + t) + '<span class="aicur"></span>'; }, wait);
      all = prefix + r2.text;
      tx().innerHTML = md(all);
      rec.aiReview = { at: Date.now(), text: all.slice(0, 120000), model };
      try { await DB.put('hist', rec); } catch (e) { /* bỏ qua */ }
      meta().innerHTML = esc(model) + ' · ' + ((Date.now() - t0) / 1000).toFixed(0) + ' giây · đã lưu cùng kết quả · <button class="btn sm" id="rAICopy2">Sao chép</button>';
      $('#rAICopy2').onclick = () => copy(all);
      btn.textContent = '↻ Phân tích lại';
    } catch (e) {
      if (e.name === 'AbortError') return; const el = tx(); if (!el) return;
      if (e.message === 'NOKEY') el.innerHTML = '<div class="msg warn" style="margin:0">Chưa có mã Google Gemini (miễn phí). Vào tab <b>🤖 AI phân tích đề</b> → mục <b>⚙️ Mã AI</b> để thêm mã.</div>';
      else { el.innerHTML = (all ? md(all) : '') + '<div class="msg bad row" style="margin:8px 0 0"><span style="flex:1;min-width:0">' + esc(e.message) + '</span><button class="btn sm primary" id="rAIRetry">↻ Thử lại</button></div>'; $('#rAIRetry').onclick = () => aiWrong(rec, B); }
      if (meta()) meta().textContent = '';
    } finally { btn.disabled = false; }
  }
  function reviewHtml(B, st, it, j, d) {
    const b = B[it.b]; if (!b) return '';
    const q = b.questions[it.q]; if (!q) return '';
    const gr = q.g != null && b.groups ? b.groups[q.g] : null, a = st.ans[j];
    let body;
    if (q.type === 'mc') body = '<ol class="vopts">' + it.perm.map((o, k) => { const sel = Array.isArray(a) ? a.includes(o) : a === o; return '<li class="' + (q.correct.includes(o) ? 'ok' : sel ? 'bad' : '') + '"><b>' + LET[k] + '.</b> ' + q.options[o] + (sel ? ' <i class="hint" style="margin:0">← em chọn</i>' : '') + '</li>'; }).join('') + '</ol>';
    else body = '<div>' + q.blanks.map((alts, k) => '(' + (k + 1) + ') em: <b>' + esc((Array.isArray(a) ? a[k] : '') || '—') + '</b> · đúng: ' + esc(alts.join(' / '))).join('<br>') + '</div>';
    return '<div class="rvq ' + (d === 1 ? 'r1' : d === 0 ? 'r0' : 'r2') + '" data-j="' + j + '">' + (st.flag && st.flag[j] ? '<div class="hint" style="margin:0 0 4px">⭐ Em đánh dấu chưa chắc</div>' : '') + (gr ? '<details><summary class="hint" style="margin:0">Xem đoạn văn: ' + esc(gr.title || '') + '</summary><div class="ptext">' + (gr.stem || '') + '</div></details>' : '') + '<div class="row" style="gap:6px"><b>Câu ' + (j + 1) + '</b>' + (q.part ? '<span class="pill">Part ' + q.part + '</span>' : '') + '<span class="pill ' + (d === 1 ? 'ok">✔ Đúng' : d === 0 ? 'bad">✘ Sai' : 'warn">Bỏ trống') + '</span><span class="spacer"></span><button class="btn sm" data-ask="' + esc(b.id + ':' + it.q) + '">🤖 Hỏi AI câu này</button></div><div class="qstem">' + q.stem + '</div>' + body + (q.aiWhy ? '<div class="hint aiwhy">🤖 Gợi ý (AI): ' + esc(q.aiWhy) + '</div>' : '') + '</div>';
  }
  async function renderHist() {
    let hs = []; try { hs = (await DB.all('hist')).sort((a, b) => b.at - a.at); } catch (e) { /* bỏ qua */ }
    const pts = hs.slice(0, 30).reverse().map(h => ({ t: h.at, v: Math.round(h.score * 10) / 10, label: h.title }));
    const chartC = window.QP && pts.length >= 2 ? '<div class="card"><h2 style="margin:0 0 4px">📈 Điểm các lần làm bài</h2><div class="hint" style="margin:0 0 6px">Thang 10 · ' + pts.length + ' bài gần nhất · cao nhất <b>' + Math.max(...pts.map(p => p.v)) + '</b> · trung bình <b>' + (pts.reduce((a, p) => a + p.v, 0) / pts.length).toFixed(1) + '</b></div>' + QP.chart(pts, { min: 0, max: 10, title: 'Điểm các lần làm bài' }) + '</div>' : '';
    shell(chartC + (hs.length ? '<div class="card"><h2 style="margin:0 0 8px">Các bài đã làm</h2><div style="overflow:auto"><table class="tbl"><tr><th>Ngày</th><th>Bài</th><th class="num">Đúng</th><th class="num">Điểm</th><th></th></tr>' + hs.slice(0, 100).map(h => '<tr><td>' + fmtTime(h.at) + '</td><td>' + esc(h.title) + '</td><td class="num">' + h.c + '/' + h.n + '</td><td class="num"><b>' + h.score.toFixed(1).replace('.', ',') + '</b></td><td><button class="btn sm" data-h="' + h.id + '">Xem</button><button class="btn sm danger" data-hd="' + h.id + '" title="Xóa">✕</button></td></tr>').join('') + '</table></div></div>'
      : '<div class="card empty"><div class="big">📝</div><b>Chưa có bài nào</b><div class="hint">Làm bài ở tab <b>2. Làm bài</b>, kết quả lưu ở đây.</div></div>'));
    $$('[data-h]').forEach(btn => btn.onclick = () => { const h = hs.find(x => x.id === btn.dataset.h); const banks = h.st.banks.map(id => BANKS.find(b => b.id === id)).filter(Boolean); if (banks.length < h.st.banks.length) toast('Một số đề của bài này đã bị xóa'); showResult(h, banks); });
    $$('[data-hd]').forEach(btn => btn.onclick = async () => { if (confirm('Xóa kết quả này?')) { await DB.del('hist', btn.dataset.hd); render(); } });
  }
  /** v2.4: "Hỏi AI câu này" ở trang kết quả: trả lời ngay dưới câu đó (kèm em chọn gì), có nút Thử lại */
  let RES = null;
  async function askInline(box, B, st, it, j, d) {
    let out = box.querySelector('.inask'); if (!out) { out = document.createElement('div'); out.className = 'inask card'; out.style.cssText = 'margin:10px 0 0;background:var(--soft)'; box.appendChild(out); }
    out.innerHTML = '<div class="aians"><span class="muted aicur">AI đang giải thích</span></div>';
    const tx = out.firstChild;
    try {
      const r = await aiAsk('gemini', SYS, WRONG_P(itemText(B, st, it, j, d, new Set())).replace('Đây là các câu sinh viên làm SAI hoặc BỎ TRỐNG', 'Đây là một câu trong bài luyện của sinh viên (có thể đúng, sai hoặc bỏ trống)'), t => { tx.innerHTML = md(t) + '<span class="aicur"></span>'; }, w => { tx.innerHTML = '<span class="muted aicur">' + esc(w) + '</span>'; });
      tx.innerHTML = md(r.text);
    } catch (e) {
      if (e.name === 'AbortError') return;
      tx.innerHTML = e.message === 'NOKEY' ? '<div class="msg warn" style="margin:0">Chưa có mã Google Gemini (miễn phí). Vào tab <b>🤖 AI phân tích đề</b> → mục <b>⚙️ Mã AI</b> để thêm mã.</div>' : '<div class="msg bad row" style="margin:0"><span style="flex:1;min-width:0">' + esc(e.message) + '</span><button class="btn sm primary">↻ Thử lại</button></div>';
      const rb = tx.querySelector('button'); if (rb) rb.onclick = () => askInline(box, B, st, it, j, d);
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ask]'); if (!b) return;
    const box = b.closest('.rvq');
    if (box && RES) { const j = +box.dataset.j; askInline(box, RES.B, RES.rec.st, RES.rec.st.items[j], j, RES.rec.det[j]); return; }
    const [bid, qi] = b.dataset.ask.split(':'); lsSet('td.aiBank', bid); jset('td.aiAskQ', { b: bid, q: +qi }); TAB = 'ai'; lsSet('td.tab', TAB); render(); window.scrollTo(0, 0);
  });

  /* ================================ AI ================================ */
  const AI = {
    gemini: { name: 'Google Gemini', free: true, keyK: 'td.key.gemini', getKey: () => lsGet('td.key.gemini') || lsGet('aiKey') || '', link: 'https://aistudio.google.com/apikey', ph: 'Dán mã AI của Google (bắt đầu bằng AQ. hoặc AIza)' }
  };
  const GEM = 'https://generativelanguage.googleapis.com/v1beta/';
  async function gemModels(key) {
    const FB = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
    try { const c = jget('td.gemModels', null); if (c && c.k === key.slice(-6) && Date.now() - c.t < 5 * 864e5 && c.m.length) return c.m; } catch (e) { /* bỏ qua */ }
    try {
      const r = await fetch(GEM + 'models?pageSize=300', { headers: { 'x-goog-api-key': key } }); if (!r.ok) throw 0; const j = await r.json();
      const ver = n => { const m = n.match(/gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
      const list = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''))
        .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/(image|tts|live|audio|embed|exp|computer|native|robotics)/.test(n))
        .map(n => ({ n, s: ver(n) * 10 - (/lite/.test(n) ? 5 : 0) - (/preview/.test(n) ? 50 : 0) - (/\d{2,}$/.test(n) ? 3 : 0) })).sort((a, b) => b.s - a.s).map(x => x.n);
      const m = Array.from(new Set(list.slice(0, 3).concat(FB))); jset('td.gemModels', { k: key.slice(-6), t: Date.now(), m }); return m;
    } catch (e) { return FB; }
  }
  function aiErr(p, st, txt) {
    if (st === 401 || (st === 400 && /API_KEY_INVALID|API key not valid|Authentication/i.test(txt))) return 'Mã ' + AI[p].name + ' không đúng. Kiểm tra lại mã trong mục ⚙️ Mã AI.';
    if (st === 403) return 'Mã bị chặn hoặc chưa bật dịch vụ cho mã này. Thử tạo mã mới.';
    if (st === 429) return 'Hỏi nhiều quá, đã hết lượt tạm thời. Đợi một lát rồi thử lại.';
    if (st >= 500) return 'Máy chủ AI đang bận, thử lại sau ít giây.';
    return 'Không gọi được AI (lỗi ' + st + ').';
  }
  let aiCtl = null;
  async function aiAsk(p, sys, prompt, onText, onWait, own) {
    const key = AI[p].getKey(); if (!key) throw new Error('NOKEY');
    let ctl; if (own) ctl = new AbortController(); else { if (aiCtl) aiCtl.abort(); ctl = aiCtl = new AbortController(); }   // own: chạy nền riêng (tổng hợp từ vựng), không bị lượt hỏi khác cắt ngang
    const readSSE = async (r, pick) => {
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', out = '';
      while (true) {
        const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line.startsWith('data:')) continue; const d = line.slice(5).trim(); if (d === '[DONE]') continue; try { const t = pick(JSON.parse(d)); if (t) { out += t; onText(out); } } catch (e) { /* bỏ qua */ } }
      }
      return out;
    };
    const net = (e) => { if (e.name === 'AbortError') throw e; throw new Error('Không kết nối được ' + AI[p].name + ' (mất mạng, hoặc dịch vụ không cho gọi từ trình duyệt).'); };
    const models = await gemModels(key); let last = '';
    const pref = lsGet('td.gemModel'); const order = pref && models.includes(pref) ? [pref].concat(models.filter(m => m !== pref)) : models;
    // v2.4: máy chủ bận (lỗi 5xx / 429) → thử mẫu AI khác, rồi tự đợi và hỏi lại (tối đa 3 vòng)
    for (let round = 0; round < 3; round++) {
    let busy = false;
    if (round) { onWait && onWait('Máy chủ AI đang bận — tự thử lại lần ' + (round + 1) + '/3…'); await new Promise((res, rej) => { const tm = setTimeout(res, round * 4000); ctl.signal.addEventListener('abort', () => { clearTimeout(tm); rej(Object.assign(new Error('abort'), { name: 'AbortError' })); }, { once: true }); }); }
    for (const m of order) {
      for (const think of (lsGet('td.gemNoThink') === '1' ? [false] : [true, false])) {
        const gc = { temperature: 0.3, maxOutputTokens: Array.isArray(prompt) ? 32768 : 8192 }; if (think) gc.thinkingConfig = { thinkingLevel: 'low' };
        let r; try { r = await fetch(GEM + 'models/' + m + ':streamGenerateContent?alt=sse', { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: Array.isArray(prompt) ? prompt : [{ text: prompt }] }], generationConfig: gc }) }); } catch (e) { net(e); }
        if (!r.ok) {
          const t = await r.text().catch(() => ''); last = aiErr(p, r.status, t);
          if (r.status === 400 && think && /thinking/i.test(t)) { lsSet('td.gemNoThink', '1'); continue; }
          if (r.status === 404 || (r.status === 400 && /model/i.test(t) && !/API key/i.test(t))) break;
          if (r.status >= 500 || r.status === 429) { busy = true; break; }   // mẫu này đang bận → thử mẫu khác
          throw new Error(last);
        }
        lsSet('td.gemModel', m);
        const out = await readSSE(r, j => { const c = ((j.candidates || [])[0] || {}).content; return c && c.parts ? c.parts.filter(x => !x.thought).map(x => x.text || '').join('') : ''; });
        if (!out) throw new Error('AI không trả lời (có thể nội dung bị chặn). Thử lại.');
        return { text: out, model: m };
      }
    }
    if (!busy) break;
    }
    throw new Error(last || 'Không tìm thấy mẫu AI phù hợp cho mã này.');
  }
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
  /** Chuyển đề thành chữ để gửi AI */
  function bankText(b, from, to, withKey) {
    const out = []; let lastG = null;
    b.questions.forEach((q, i) => {
      const n = i + 1; if (n < from || n > to) return;
      if (q.g != null && q.g !== lastG && b.groups && b.groups[q.g]) out.push('\n[' + (b.groups[q.g].title || 'Đoạn văn') + ']\n' + strip(b.groups[q.g].stem).slice(0, 4000));
      lastG = q.g;
      let s = 'Câu ' + n + (q.part ? ' (Part ' + q.part + ')' : '') + ': ' + (q.text || strip(q.stem));
      if (q.type === 'mc') { s += '\n' + (q.optText || q.options.map(strip)).map((o, k) => LET[k] + '. ' + o).join('\n'); if (withKey) s += '\nĐáp án trong đề: ' + ((q.correct || []).map(k => LET[k]).join(', ') || '(chưa có)'); }
      else if (q.type === 'fill' && withKey) s += '\nĐáp án trong đề: ' + q.blanks.map(x => x.join(' / ')).join('; ');
      out.push(s);
    });
    return out.join('\n\n');
  }
  const SYS = 'Bạn là giáo viên tiếng Anh, chuyên luyện thi TOEIC cho sinh viên cao đẳng Việt Nam (trình độ A2–B1). Luôn trả lời bằng tiếng Việt, rõ ràng, dùng Markdown đơn giản (### tiêu đề, gạch đầu dòng, bảng | khi cần, **in đậm**). Không bịa: không chắc thì nói rõ là không chắc.';
  const ACTS = {
    analyze: { t: '📊 Phân tích đề', batch: 0, key: true, p: (txt) => 'Phân tích đề trắc nghiệm sau:\n1. Tổng quan: số câu, các dạng câu / Part, chủ đề, mức độ khó chung (dễ / trung bình / khó, ước tính band điểm TOEIC tương ứng).\n2. Bảng thống kê các điểm ngữ pháp và dạng câu hỏi được kiểm tra (cột: Điểm kiến thức | Các câu | Ghi chú).\n3. Những câu khó nhất (tối đa 8 câu): vì sao khó, mẹo làm.\n4. Lời khuyên ôn tập cụ thể cho sinh viên trước khi làm đề này.\n\nĐỀ:\n' + txt },
    fix: { t: '🛠 Sửa đề', batch: 30, key: true, p: (txt) => 'Kiểm tra kỹ từng câu của đề trắc nghiệm sau như một người biên tập đề:\n- Đáp án ghi trong đề có đúng không? Nếu sai, nêu đáp án đúng và giải thích ngắn.\n- Lỗi chính tả, lỗi ngữ pháp, câu hỏi mơ hồ, có 2 đáp án cùng đúng, phương án bị trùng, thiếu phương án.\n\nTrình bày:\n### Các câu cần sửa\nBảng | Câu | Vấn đề | Đề xuất sửa | (chỉ liệt kê câu có vấn đề; đáp án sai thì ghi rõ “Đáp án đúng: X”).\n### Kết luận\n1–2 câu: đề dùng được chưa, bao nhiêu câu cần sửa. Nếu không có câu nào sai, nói rõ “Không thấy lỗi”.\n\nĐỀ:\n' + txt },
    vocab: { t: '📚 Từ vựng khó', batch: 60, key: false, p: (txt) => 'Tìm các từ vựng / cụm từ KHÓ hoặc quan trọng cho TOEIC trong đề sau (bỏ qua từ quá cơ bản; tối đa 30 từ). Trình bày một bảng:\n| Từ / cụm từ | Phiên âm IPA | Loại từ | Nghĩa tiếng Việt (theo ngữ cảnh trong đề) | Câu |\nSau bảng, thêm mục ### Cụm từ cố định hay gặp (collocation) — tối đa 10 cụm kèm nghĩa.\n\nĐỀ:\n' + txt },
    ask: { t: '💬 Hỏi về câu này', batch: 0, key: true, p: (txt) => 'Giải thích câu hỏi sau cho sinh viên: đáp án đúng là gì và vì sao, vì sao các phương án khác sai, điểm ngữ pháp / từ vựng cần nhớ, dịch câu sang tiếng Việt. Nếu đáp án ghi trong đề có vẻ sai, nói rõ.\n\n' + txt }
  };
  /** Đề chưa có đáp án → nhờ Gemini chọn đáp án (từng lượt 25 câu), ghi vào ngân hàng, đánh dấu q.aiKey */
  async function aiKeyBank(b, onProg) {
    const todo = b.questions.map((q, i) => i).filter(i => { const q = b.questions[i]; return q.type === 'mc' && q.skill !== 'L' && q.skill !== 'S' && q.options && q.options.length >= 2 && (!q.correct || !q.correct.length); });
    if (!todo.length) return 0;
    const sys = 'You are an expert TOEIC test writer. Answer each multiple-choice question correctly. Reply with JSON only, no markdown.';
    let done = 0, got = 0; onProg && onProg(0, todo.length);
    for (let s0 = 0; s0 < todo.length; s0 += 25) {
      const part = todo.slice(s0, s0 + 25); let lastG = null; const lines = [];
      part.forEach(i => {
        const q = b.questions[i];
        if (q.g != null && q.g !== lastG && b.groups && b.groups[q.g]) lines.push('\n[PASSAGE: ' + (b.groups[q.g].title || '') + ']\n' + strip(b.groups[q.g].stem).slice(0, 5000) + '\n[/PASSAGE]');
        lastG = q.g;
        lines.push('ID ' + i + ': ' + (q.text || strip(q.stem)) + '\n' + (q.optText || q.options.map(strip)).map((o, k) => LET[k] + '. ' + o).join('\n'));
      });
      const prompt = 'Choose the single correct option for every question below (TOEIC Reading). Return a JSON array, one object per question, in this exact shape:\n[{"id": <ID number>, "answer": "<letter>", "why": "<giải thích rất ngắn bằng tiếng Việt, tối đa 25 từ>"}]\n\n' + lines.join('\n\n');
      const r = await aiAsk('gemini', sys, prompt, () => {});
      let arr = null; const t = String(r.text || '').replace(/```(?:json)?/gi, '');
      try { arr = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1)); } catch (e) { arr = null; }
      if (!Array.isArray(arr)) throw new Error('Gemini trả lời không đúng dạng — thử lại sau ít phút.');
      arr.forEach(o => {
        const i = parseInt(o && o.id, 10), q = b.questions[i]; if (!q || !part.includes(i)) return;
        const k = String(o.answer || '').trim().toUpperCase().charCodeAt(0) - 65;
        if (!(k >= 0 && k < q.options.length)) return;
        q.correct = [k]; q.aiKey = true; if (o.why) q.aiWhy = String(o.why).slice(0, 300); delete q.warn; got++;
      });
      done += part.length; onProg && onProg(done, todo.length);
      await DB.put('banks', b);
    }
    return got;
  }
  function renderAI() {
    if (!BANKS.length) { shell('<div class="card empty"><div class="big">🤖</div><b>Chưa có đề nào</b><div class="hint">Nạp đề ở tab <b>1. Ngân hàng đề</b>, rồi quay lại đây để AI phân tích, sửa đề, tìm từ khó.</div></div>' + aiKeyBoxHtml()); bindKeyBox(); return; }
    let bid = lsGet('td.aiBank'); if (!BANKS.some(b => b.id === bid)) bid = BANKS[BANKS.length - 1].id;
    const prov = 'gemini';
    const askQ = jget('td.aiAskQ', null); jset('td.aiAskQ', null);
    shell('<div class="card"><h2 style="margin:0 0 8px">AI phân tích đề</h2>' +
      '<div class="grid g2"><div><label>Đề</label><select id="aBank">' + BANKS.map(b => '<option value="' + b.id + '"' + (b.id === bid ? ' selected' : '') + '>' + esc(b.name) + ' (' + b.questions.length + ' câu)</option>').join('') + '</select></div>' +
      '<div><label>AI</label><div class="hint" style="margin:6px 0 0">🤖 <b>Google Gemini</b> — miễn phí</div></div></div>' +
      '<div class="row" style="margin-top:10px"><label style="margin:0">Câu từ</label><input type="number" id="aFrom" min="1" value="1" style="width:80px"><label style="margin:0">đến</label><input type="number" id="aTo" min="1" style="width:80px"><span class="hint" style="margin:0" id="aRangeHint"></span></div>' +
      '<div class="acts aiacts">' + ['analyze', 'fix', 'vocab'].map(k => '<button class="btn primary" data-act="' + k + '">' + ACTS[k].t + '</button>').join('') + '</div>' +
      '<div class="hint">• <b>Phân tích đề</b>: dạng câu, điểm ngữ pháp, độ khó, câu khó nhất. • <b>Sửa đề</b>: dò đáp án sai, lỗi chính tả, câu mơ hồ (đề dài được chia nhiều lượt). • <b>Từ vựng khó</b>: bảng từ, phiên âm, nghĩa theo ngữ cảnh. AI có thể nhầm — câu AI báo sai, em kiểm tra lại rồi sửa ở <b>Xem / sửa đáp án</b>.</div></div>' +
      '<div id="aOut"></div>' + aiKeyBoxHtml());
    bindKeyBox();
    const B = () => BANKS.find(b => b.id === $('#aBank').value);
    const paint = () => {
      const b = B(); $('#aTo').max = $('#aFrom').max = b.questions.length; if (!$('#aTo').value || +$('#aTo').value > b.questions.length) $('#aTo').value = b.questions.length;
      $('#aRangeHint').textContent = '(đề có ' + b.questions.length + ' câu)';
      const saved = jget('td.ai.' + b.id, null);
      if (saved && !$('#aOut').dataset.live) $('#aOut').innerHTML = '<div class="card aians">' + '<div class="aimeta" style="margin:0 0 6px">Lần trước: ' + esc(saved.t) + ' · ' + fmtTime(saved.at) + ' · ' + esc(saved.model) + '</div>' + md(saved.text) + '<div class="aimeta"><button class="btn sm" id="aCopy">Sao chép</button></div></div>';
      else if (!saved && !$('#aOut').dataset.live) $('#aOut').innerHTML = '';
      if ($('#aCopy')) $('#aCopy').onclick = () => copy(saved.text);
    };
    $('#aBank').onchange = () => { lsSet('td.aiBank', $('#aBank').value); $('#aTo').value = ''; delete $('#aOut').dataset.live; paint(); };
    $$('[data-act]').forEach(btn => btn.onclick = () => runAct(btn.dataset.act));
    const runAct = async (act, oneQ) => {
      const b = B(), A = ACTS[act];
      const from = oneQ != null ? oneQ + 1 : Math.max(1, +$('#aFrom').value || 1), to = oneQ != null ? oneQ + 1 : Math.min(b.questions.length, +$('#aTo').value || b.questions.length);
      if (to < from) return toast('Khoảng câu không đúng');
      const out = $('#aOut'); out.dataset.live = '1';
      const batches = []; if (A.batch && to - from + 1 > A.batch) { for (let s = from; s <= to; s += A.batch) batches.push([s, Math.min(to, s + A.batch - 1)]); } else batches.push([from, to]);
      let all = '', model = '';
      out.innerHTML = '<div class="card aians"><div class="aimeta" style="margin:0 0 6px"><b>' + A.t + '</b> · ' + esc(b.name) + (oneQ != null ? ' · câu ' + (oneQ + 1) : ' · câu ' + from + '–' + to) + ' · ' + AI[prov].name + '</div><div id="aTx"><span class="muted aicur">AI đang đọc đề</span></div><div class="aimeta" id="aMeta"></div></div>';
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const t0 = Date.now();
      try {
        for (let k = 0; k < batches.length; k++) {
          const [s, e] = batches[k]; let txt = bankText(b, s, e, A.key);
          if (act === 'analyze' && txt.length > 60000) { txt = txt.slice(0, 60000); all += '> Đề dài, AI chỉ đọc phần đầu (khoảng 60.000 ký tự).\n\n'; }
          const head = batches.length > 1 ? '\n\n## Câu ' + s + '–' + e + '\n\n' : '';
          const prefix = all + head;
          const r = await aiAsk(prov, SYS, A.p(txt), t => { const el = $('#aTx'); if (el) el.innerHTML = md(prefix + t) + '<span class="aicur"></span>'; }, w => { const el = $('#aTx'); if (el) el.innerHTML = (prefix ? md(prefix) : '') + '<span class="muted aicur">' + esc(w) + '</span>'; });
          all = prefix + r.text; model = r.model;
          if (batches.length > 1 && $('#aMeta')) $('#aMeta').textContent = 'Xong ' + (k + 1) + '/' + batches.length + ' lượt…';
        }
        $('#aTx').innerHTML = md(all);
        $('#aMeta').innerHTML = esc(model) + ' · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' giây · <button class="btn sm" id="aCopy2">Sao chép</button>';
        $('#aCopy2').onclick = () => copy(all);
        if (oneQ == null) jset('td.ai.' + b.id, { t: A.t, at: Date.now(), model, text: all.slice(0, 60000) });
      } catch (e) {
        if (e.name === 'AbortError') return; const el = $('#aTx'); if (!el) return;
        if (e.message === 'NOKEY') { el.innerHTML = '<div class="msg warn" style="margin:0">Chưa có mã ' + AI[prov].name + '. Mở mục <b>⚙️ Mã AI</b> bên dưới để thêm mã.</div>'; const s = $('#aiset'); if (s) { s.open = true; s.scrollIntoView({ behavior: 'smooth' }); } }
        else {
          el.innerHTML = (all ? md(all) : '') + '<div class="msg bad row" style="margin:8px 0 0"><span style="flex:1;min-width:0">' + esc(e.message) + '</span><button class="btn sm primary" id="aRetry">↻ Thử lại</button></div>';
          $('#aRetry').onclick = () => runAct(act, oneQ);   // v2.4: hỏi lại ngay, khỏi quay về bài làm
        }
      }
    };
    paint(); renderKeyState();
    if (askQ && askQ.b === $('#aBank').value) runAct('ask', askQ.q);
  }
  function copy(t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Đã sao chép'), () => toast('Không sao chép được')); }
  function aiKeyBoxHtml() {
    return '<details class="card aiset" id="aiset"><summary><b>⚙️ Mã AI</b> <span class="hint" style="margin:0" id="kSum"></span></summary>' + Object.keys(AI).map(k => {
      const A = AI[k];
      return '<div class="kbox" data-k="' + k + '"><div class="row"><b style="flex:1">' + A.name + (A.free ? ' — miễn phí' : ' — trả phí theo lượng dùng') + '</b><span class="kst" data-st="' + k + '"></span></div>' +
        ('<ol class="steps"><li>Mở <a href="' + A.link + '" target="_blank" rel="noopener">aistudio.google.com/apikey ↗</a>, đăng nhập Gmail.</li><li>Bấm <b>Create API key</b>, rồi <b>Copy</b>.</li><li>Dán vào ô dưới, bấm <b>Lưu</b>. (Đã có mã AI ở Sổ từ vựng thì dùng luôn, không cần dán lại.)</li></ol>'
          ) +
        '<form class="aikey" data-f="' + k + '"><input type="password" placeholder="' + esc(A.ph) + '" autocomplete="off" spellcheck="false"><button class="btn primary" type="submit">Lưu</button><button class="btn" type="button" data-del="' + k + '">Xóa</button></form></div>';
    }).join('') + '<p class="hint" style="margin:6px 0 0">Mã lưu trên máy này, chỉ gửi tới Google khi em bấm hỏi AI. Đề gửi cho AI để phân tích. Claude không dùng được ở đây (gói Claude Pro không kèm quyền dùng trong phần mềm khác).</p></details>';
  }
  function renderKeyState() {
    Object.keys(AI).forEach(k => { const el = document.querySelector('[data-st="' + k + '"]'); if (el) el.innerHTML = AI[k].getKey() ? '<span class="pill ok">đã có mã</span>' : '<span class="pill">chưa có mã</span>'; });
    const s = $('#kSum'); if (s) s.textContent = Object.keys(AI).filter(k => AI[k].getKey()).map(k => AI[k].name).join(', ') ? '(đã có: ' + Object.keys(AI).filter(k => AI[k].getKey()).map(k => AI[k].name).join(', ') + ')' : '(chưa có mã nào)';
    const set = $('#aiset'); if (set && !Object.keys(AI).some(k => AI[k].getKey())) set.open = true;
  }
  function bindKeyBox() {
    $$('.aikey').forEach(f => f.onsubmit = (e) => {
      e.preventDefault(); const k = f.dataset.f, v = f.querySelector('input').value.trim();
      if (!/^[A-Za-z0-9._\-]{20,}$/.test(v)) return toast('Mã không đúng dạng');
      lsSet(AI[k].keyK, v); if (k === 'gemini') lsSet('td.gemModels', null); f.querySelector('input').value = ''; toast('Đã lưu mã ' + AI[k].name); renderKeyState();
    });
    $$('[data-del]').forEach(b => b.onclick = () => { lsSet(AI[b.dataset.del].keyK, null); toast('Đã xóa mã'); renderKeyState(); });
    renderKeyState();
  }

  window.addEventListener('pagehide', saveCur);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveCur(); });
  window.__td = { DB, stats, bankText, md };
  render().then(askResumeOnOpen);
})();
