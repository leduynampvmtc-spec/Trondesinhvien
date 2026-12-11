/* =====================================================================
 * pdfin.js — v3.0: nạp đề thi từ file PDF (có lớp chữ) như file Word
 * Đọc chữ từng dòng của PDF (pdf.js), nhận chữ ĐẬM (theo tên phông) và chữ
 * GẠCH CHÂN (đường kẻ mảnh ngay dưới chữ), dựng lại thành một file .docx tạm
 * rồi đưa vào docx.js — nên dùng được đúng các kiểu đề như file Word:
 *   "Câu 1:" + A) B) C) D) (đáp án gạch chân / dấu * / dòng "Đáp án: B")…
 * PDF chụp/scan (không có chữ) thì báo lại; trang Tiếng Anh chuyển sang
 * "Đề TOEIC nguyên bộ".
 * Phần mềm: Lê Duy Nam — Giảng viên Trường Cao đẳng Dầu khí
 * ===================================================================== */
(function (root) {
  'use strict';
  let pdfjs = null;
  async function lib() {
    if (pdfjs) return pdfjs;
    const base = new URL('js/vendor/', location.href).href;
    pdfjs = await import(base + 'pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    return pdfjs;
  }
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  /** Đường kẻ ngang mảnh (gạch chân) trên trang, toạ độ PDF */
  function hLines(ops, OPS) {
    const out = []; let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
    let lw = 1;
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], a = ops.argsArray[i];
      if (fn === OPS.save) stack.push(ctm);
      else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
      else if (fn === OPS.transform) ctm = mul(ctm, a);
      else if (fn === OPS.setLineWidth) lw = +a[0] || 1;
      else if (fn === OPS.constructPath && a && a.length) {
        const mm = a[a.length - 1];
        if (!mm || mm.length < 4) continue;
        const p1 = apply(ctm, mm[0], mm[1]), p2 = apply(ctm, mm[2], mm[3]);
        const x0 = Math.min(p1[0], p2[0]), x1 = Math.max(p1[0], p2[0]), y0 = Math.min(p1[1], p2[1]), y1 = Math.max(p1[1], p2[1]);
        const h = Math.max(y1 - y0, Math.abs(lw * ctm[3]));
        if (x1 - x0 > 3 && h < 2.6) out.push({ x0, x1, y: (y0 + y1) / 2 });
      }
    }
    return out;
  }

  /** Đọc PDF → các dòng [{segs:[{s,b,u}]}] ; trả về cả số ký tự (0 = PDF scan) */
  async function readLines(file) {
    const L = await lib();
    const task = L.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise;
    const lines = []; let chars = 0, images = 0;
    try {
      for (let pi = 1; pi <= doc.numPages; pi++) {
        const page = await doc.getPage(pi);
        const vp = page.getViewport({ scale: 1 });
        let ops = null; try { ops = await page.getOperatorList(); } catch (e) { ops = null; }
        const under = ops ? hLines(ops, L.OPS) : [];
        if (ops) ops.fnArray.forEach(fn => { if (fn === L.OPS.paintImageXObject || fn === L.OPS.paintInlineImageXObject) images++; });
        const tc = await page.getTextContent();
        const items = [];
        tc.items.forEach(it => {
          if (!it.str) return;
          const t = it.transform, size = Math.hypot(t[2], t[3]) || Math.abs(t[3]) || 10;
          let fname = '';
          try { const fo = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName) : null; fname = (fo && (fo.name || fo.loadedName)) || ''; } catch (e) { fname = ''; }
          const st = tc.styles[it.fontName] || {};
          const bold = /bold|black|heavy|semibold|demi|,b$|-b$/i.test(fname + ' ' + (st.fontFamily || ''));
          const x = t[4], y = t[5], w = it.width || (it.str.length * size * 0.5);
          const u = it.str.trim() !== '' && under.some(l => l.x0 <= x + w * 0.6 && l.x1 >= x + Math.min(w, size) * 0.4 && l.y <= y + 1 && l.y >= y - size * 0.45);
          items.push({ s: it.str, x, y, w, size, b: bold, u });
          chars += it.str.replace(/\s/g, '').length;
        });
        // v2.4: trang chia 2 cột (đề dạng bảng 2 cột: 101–104 bên trái, 105–108 bên phải) → đọc hết cột trái rồi mới tới cột phải
        const split = colSplit(items, vp.width);
        const cols = split ? [items.filter(i => i.x < split), items.filter(i => i.x >= split)] : [items];
        const rows = [];
        cols.forEach((ci, col) => {
          ci.sort((p, q) => q.y - p.y || p.x - q.x);
          const rs = [];
          ci.forEach(it => {
            const r = rs.find(r0 => Math.abs(r0.y - it.y) < Math.max(2, it.size * 0.45));
            if (r) r.items.push(it); else rs.push({ y: it.y, items: [it], col: split ? col : null });
          });
          rs.sort((p, q) => q.y - p.y);
          rows.push.apply(rows, rs);
        });
        rows.forEach(r => {
          r.items.sort((p, q) => p.x - q.x);
          const text = r.items.map(i => i.s).join('').trim();
          const top = vp.height - r.y;
          if (/^(trang|page)?\s*\d{1,3}(\s*(\/|of)\s*\d{1,3})?$/i.test(text) && (top < vp.height * 0.07 || top > vp.height * 0.92)) return; // số trang
          const segs = []; let lastX = null;
          r.items.forEach(i => {
            let s = i.s;
            if (lastX != null && i.x - lastX > i.size * 0.18 && !/\s$/.test(segs.length ? segs[segs.length - 1].s : '') && !/^\s/.test(s)) s = ' ' + s;
            const prev = segs[segs.length - 1];
            if (prev && prev.b === i.b && prev.u === i.u) prev.s += s; else segs.push({ s, b: i.b, u: i.u });
            lastX = i.x + i.w;
          });
          const it0 = r.items[0], itN = r.items[r.items.length - 1];
          if (segs.some(sg => sg.s.trim())) lines.push({ segs, page: pi, col: r.col, x0: it0.x, x1: itN.x + itN.w, y: r.y, size: Math.max.apply(null, r.items.map(i => i.size)), top, ph: vp.height, text });
        });
        page.cleanup();
      }
    } finally { try { task.destroy(); } catch (e) { /* bỏ qua */ } }
    return { lines: tidy(lines, doc.numPages), chars, pages: doc.numPages, images };
  }
  /** Vị trí chia cột: có ≥ 3 dòng "101." / "(A)" bắt đầu ở nửa phải trang và ≥ 3 dòng như vậy ở lề trái */
  const ITEM_START = /^\s*(\d{1,3}\s*[.)]\s|\(?[A-D]\)\s|[A-D]\.\s)/;
  function colSplit(items, W) {
    const xs = items.filter(i => ITEM_START.test(i.s)).map(i => i.x);
    if (xs.length < 6) return 0;
    const minX = Math.min.apply(null, xs);
    const right = xs.filter(x => x > minX + W * 0.3), left = xs.filter(x => x <= minX + W * 0.1);
    if (right.length < 3 || left.length < 3) return 0;
    const rx = Math.min.apply(null, right);
    // không có chữ nào của cột trái chạy quá vạch chia → mới coi là 2 cột
    const cut = rx - 2;
    const cross = items.filter(i => i.x < cut && i.x + i.w > cut + 4 && i.s.trim()).length;
    return cross <= Math.max(2, items.length * 0.03) ? cut : 0;
  }
  /** v3.0: bỏ dòng tiêu đề / chân trang lặp lại; ghép dòng bị xuống hàng (dòng trước chạy tới lề phải) thành 1 đoạn như trong Word */
  const NEW_ITEM = /^\s*(\*?\s*\(?[A-Ha-h]\s*[).]|câu\s*\d|cau\s*\d|question\s*\d|bài\s*\d|part\s*\d|phần\s|phan\s|section\s|\[|đáp\s*án|dap\s*an|hướng\s*dẫn|answer\s*:|[•▪●◦\-–]\s|\d{1,3}\s*[.)]\s|(hội\s*thoại|bài\s*nghe|đoạn\s*văn|passage|conversation|talk|text|questions?)\s*\d)/i;
  function tidy(lines, nPages) {
    if (nPages > 1) {
      const key = l => l.text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
      const cnt = {};
      const edge = l => (l.top < l.ph * 0.08 || l.top > l.ph * 0.92) && !NEW_ITEM.test(l.text);   // không bỏ dòng câu hỏi / phương án
      lines.forEach(l => { if (edge(l)) { const k = key(l); (cnt[k] = cnt[k] || new Set()).add(l.page); } });
      const need = Math.max(2, Math.ceil(nPages / 2));
      lines = lines.filter(l => !(edge(l) && cnt[key(l)] && cnt[key(l)].size >= need));
    }
    const right = {};
    const rk = l => l.page + '|' + (l.col || 0);
    lines.forEach(l => { right[rk(l)] = Math.max(right[rk(l)] || 0, l.x1); });
    const out = [];
    lines.forEach(l => {
      const p = out[out.length - 1];
      const gap = p ? p.y - l.y : 0;
      const wrapped = p && p.page === l.page && (p.col || 0) === (l.col || 0) && gap > 0 && gap < Math.max(p.size, l.size) * 1.75 && (l.col != null || p.x1 >= right[rk(l)] - Math.max(p.size, l.size) * 3.2) && !NEW_ITEM.test(l.text) && l.x0 <= p.x0 + p.size * 2.5;
      if (wrapped) {
        const last = p.segs[p.segs.length - 1];
        if (!/\s$/.test(last.s) && !/^\s/.test(l.segs[0].s)) last.s += ' ';
        p.segs = p.segs.concat(l.segs); p.x1 = l.x1; p.y = l.y; p.text += ' ' + l.text;
      } else out.push(Object.assign({}, l));
    });
    return out;
  }

  const xe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  async function linesToDocx(lines) {
    const body = lines.map(l => '<w:p>' + l.segs.map(sg => {
      // tách khoảng trắng đầu/cuối ra khỏi phần gạch chân để nhãn "A)" vẫn nhận đúng
      const m = sg.s.match(/^(\s*)([\s\S]*?)(\s*)$/);
      const run = (t, f) => t ? '<w:r>' + (f.b || f.u ? '<w:rPr>' + (f.b ? '<w:b/>' : '') + (f.u ? '<w:u w:val="single"/>' : '') + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + xe(t) + '</w:t></w:r>' : '';
      return run(m[1], {}) + run(m[2], sg) + run(m[3], {});
    }).join('') + '</w:p>').join('');
    const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="' + W + '"><w:body>' + body + '</w:body></w:document>';
    const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
    const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
    if (!root.QuizConvert || !root.QuizConvert.zipWrite) throw new Error('Thiếu js/convert.js');
    const blob = await root.QuizConvert.zipWrite([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rels }, { name: 'word/document.xml', data: doc }]);
    return blob.arrayBuffer();
  }
  /** Đề soạn theo mẫu của phần mềm (Câu 1: / Question 1: / bảng 1. A) Đáp án…)? */
  function looksLikeForm(lines) {
    const t = lines.map(l => l.segs.map(s => s.s).join('')).join('\n');
    const q = (t.match(/(^|\n)\s*(câu|question|bài)\s*\d{1,3}\s*[:.)]/gi) || []).length;
    const o = (t.match(/(^|\n)\s*\*?\s*[A-D]\s*[).]\s*\S/g) || []).length;
    return q >= 2 && o >= 4;
  }
  /** PDF → { buffer (docx tạm) | null, chars, form, images } */
  async function toDocx(file) {
    const r = await readLines(file);
    if (r.chars < 20) return { buffer: null, chars: r.chars, form: false, pages: r.pages, images: r.images };
    return { buffer: await linesToDocx(r.lines), chars: r.chars, form: looksLikeForm(r.lines), pages: r.pages, images: r.images, lines: r.lines };
  }
  root.QuizPdfIn = { toDocx, readLines, looksLikeForm };
})(window);
