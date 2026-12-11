/* =====================================================================
 * convert.js — Tab "Chuyển đổi Form" (thay cho file Chuyen_doi_Form_TN_LDN.xlsm)
 * Chạy hoàn toàn trong trình duyệt, không cần Microsoft Word / PDFill:
 *   Azota_Old Form : Chuyển Form cũ   (bảng câu hỏi thứ 1 → "Câu n:" + A) B) C) D), đáp án gạch chân đỏ)
 *   Azota_New Form : Chuyển Form mới  (bảng câu hỏi thứ 2)
 *   Azota_AI       : Chuyển AI sang TestPro (Excel của AI → bảng Word TestPro "Câu 0.n")
 *                    Chuyển Form của AI     (Excel của AI → bảng TestPro "Câu n" → file Azota)
 *   Kết hợp File   : Ghép PDF mỗi Folder con / cả 1 Folder (có bookmark từng file)
 *                    Kết hợp nhiều File câu hỏi Azota (form cũ) / Azota_New (form mới)
 * Phần mềm: Lê Duy Nam — Giảng viên Trường Cao đẳng Dầu khí
 * ===================================================================== */
(function () {
  'use strict';
  const QA = window.QA || {};
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = QA.esc || (s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const toast = QA.toast || ((m) => alert(m));
  const download = QA.download || function (blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); };

  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const CTNS = 'http://schemas.openxmlformats.org/package/2006/content-types';
  const XMLNS = 'http://www.w3.org/XML/1998/namespace';
  const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const FONT = 'Times New Roman';
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8');

  /* ------------------------------ ZIP ghi (deflate) ------------------------------ */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function deflate(u8) {
    if (typeof CompressionStream === 'undefined') return null;
    try { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); } catch (e) { return null; }
  }
  // files: [{name, data(Uint8Array|string)}]
  async function zipWrite(files, mime) {
    const parts = [], central = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(raw);
      let data = raw, method = 0;
      if (raw.length > 64 && !/\.(png|jpe?g|gif|zip|mp3|mp4|wdp)$/i.test(f.name)) { const z = await deflate(raw); if (z && z.length < raw.length) { data = z; method = 8; } }
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, method, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, raw.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, method, true);
      ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, raw.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), name);
      off += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: mime || 'application/zip' });
  }

  /* ------------------------------ Gói Office (docx / xlsx) ------------------------------ */
  function parseXml(s) {
    const d = new DOMParser().parseFromString(s, 'application/xml');
    if (d.getElementsByTagName('parsererror').length) throw new Error('File XML bị lỗi');
    return d;
  }
  function serXml(d) {
    const s = new XMLSerializer().serializeToString(d).replace(/^<\?xml[^>]*\?>\s*/, '');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + s;
  }
  async function openPkg(file) {
    if (/\.doc$/i.test(file.name)) throw new Error('File .doc (Word 97-2003) — mở bằng Word, chọn Lưu thành .docx rồi chọn lại');
    if (/\.xls$/i.test(file.name)) throw new Error('File .xls (Excel 97-2003) — mở bằng Excel, chọn Lưu thành .xlsx rồi chọn lại');
    if (!window.QuizDocx) throw new Error('Thiếu js/docx.js');
    const zip = await window.QuizDocx.readZip(await file.arrayBuffer());
    const files = {};
    for (const n of zip.names) { if (!n.endsWith('/')) files[n] = await zip.get(n); }
    const doms = {};
    const pkg = {
      name: file.name, files,
      has: (n) => n in files,
      text: (n) => files[n] ? dec.decode(files[n]) : null,
      dom(n) { if (!doms[n]) { const t = pkg.text(n); if (t == null) return null; doms[n] = parseXml(t); } return doms[n]; },
      async blob(mime) {
        for (const n in doms) files[n] = enc.encode(serXml(doms[n]));
        const order = Object.keys(files).sort((a, b) => (a === '[Content_Types].xml' ? -1 : b === '[Content_Types].xml' ? 1 : 0));
        return zipWrite(order.map(n => ({ name: n, data: files[n] })), mime);
      }
    };
    return pkg;
  }
  function relsPathOf(part) { const i = part.lastIndexOf('/'); return part.slice(0, i + 1) + '_rels/' + part.slice(i + 1) + '.rels'; }
  function resolvePart(base, target) {
    if (target.startsWith('/')) return target.slice(1);
    const dir = base.slice(0, base.lastIndexOf('/') + 1).split('/').filter(Boolean);
    for (const seg of target.split('/')) { if (seg === '..') dir.pop(); else if (seg !== '.' && seg) dir.push(seg); }
    return dir.join('/');
  }
  function mainDocPart(pkg) {
    const r = pkg.dom('_rels/.rels');
    if (r) for (const e of Array.from(r.getElementsByTagNameNS(PR, 'Relationship'))) if (/\/officeDocument$/.test(e.getAttribute('Type'))) return resolvePart('', e.getAttribute('Target'));
    return pkg.has('word/document.xml') ? 'word/document.xml' : null;
  }

  /* ------------------------------ tiện ích WordprocessingML ------------------------------ */
  const isW = (n, name) => n && n.nodeType === 1 && n.namespaceURI === W && (!name || n.localName === name);
  const kids = (el, name) => Array.from(el.childNodes).filter(n => isW(n, name));
  const kid = (el, name) => kids(el, name)[0] || null;
  function wEl(doc, name, attrs) { const e = doc.createElementNS(W, 'w:' + name); if (attrs) for (const k in attrs) e.setAttributeNS(W, 'w:' + k, attrs[k]); return e; }
  function textOf(el) {
    let s = '';
    (function walk(n) { for (const c of Array.from(n.childNodes)) { if (c.nodeType !== 1) continue; if (c.namespaceURI === W && c.localName === 't') s += c.textContent; else if (c.namespaceURI === W && (c.localName === 'tab' || c.localName === 'br')) s += ' '; else walk(c); } })(el);
    return s;
  }
  const RPR_ORDER = ['ins', 'del', 'moveFrom', 'moveTo', 'rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'];
  const PPR_ORDER = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
  function setProp(pr, name, attrs, order) {
    let e = kid(pr, name);
    if (!e) {
      e = wEl(pr.ownerDocument, name);
      const idx = order.indexOf(name); let ref = null;
      for (const c of Array.from(pr.childNodes)) { if (isW(c) && order.indexOf(c.localName) > idx) { ref = c; break; } }
      pr.insertBefore(e, ref);
    }
    Array.from(e.attributes).forEach(a => e.removeAttributeNode(a));
    if (attrs) for (const k in attrs) e.setAttributeNS(W, 'w:' + k, attrs[k]);
    return e;
  }
  function getPr(el, prName) {
    let pr = kid(el, prName);
    if (!pr) { pr = wEl(el.ownerDocument, prName); el.insertBefore(pr, el.firstChild); }
    return pr;
  }
  function runsOf(el) { return Array.from(el.getElementsByTagNameNS(W, 'r')); }
  function fmtRun(rPr, f) { for (const k in f) setProp(rPr, k, f[k], RPR_ORDER); }
  function cellContent(tc) { return Array.from(tc.childNodes).filter(n => n.nodeType === 1 && !isW(n, 'tcPr')); }
  function clearCell(tc) { cellContent(tc).forEach(n => n.remove()); tc.appendChild(wEl(tc.ownerDocument, 'p')); }
  function tRun(doc, text, rPr) {
    const r = wEl(doc, 'r'); if (rPr) r.appendChild(rPr);
    const t = wEl(doc, 't'); t.setAttributeNS(XMLNS, 'xml:space', 'preserve'); t.textContent = text; r.appendChild(t); return r;
  }
  function setCellText(tc, text, extra) {
    const doc = tc.ownerDocument;
    let p = cellContent(tc).find(n => isW(n, 'p'));
    const r0 = p && runsOf(p)[0];
    const rPr = r0 && kid(r0, 'rPr') ? kid(r0, 'rPr').cloneNode(true) : wEl(doc, 'rPr');
    if (!p) p = wEl(doc, 'p');
    cellContent(tc).forEach(n => { if (n !== p) n.remove(); });
    Array.from(p.childNodes).forEach(n => { if (!isW(n, 'pPr')) n.remove(); });
    if (extra) fmtRun(rPr, extra);
    p.appendChild(tRun(doc, text, rPr));
    if (!p.parentNode) tc.appendChild(p);
  }
  // Bảng → văn bản, mỗi hàng 1 đoạn, các ô nối bằng dấu cách (như Word ConvertToText Separator:=" ")
  function tableToText(tbl) {
    const doc = tbl.ownerDocument, out = [];
    for (const tr of kids(tbl, 'tr')) {
      const paras = [];
      kids(tr, 'tc').forEach((tc, ci) => {
        const content = cellContent(tc);
        if (ci === 0 || !paras.length) { paras.push(...content); return; }
        const last = paras[paras.length - 1], first = content[0];
        if (isW(last, 'p') && isW(first, 'p')) {
          last.appendChild(tRun(doc, ' '));
          Array.from(first.childNodes).forEach(n => { if (!isW(n, 'pPr')) last.appendChild(n); });
          paras.push(...content.slice(1));
        } else paras.push(...content);
      });
      out.push(...paras);
    }
    tbl.replaceWith(...out);
  }
  function bodyTables(doc) { const body = doc.getElementsByTagNameNS(W, 'body')[0]; return body ? kids(body, 'tbl') : []; }

  /* ---------------------- nhận dạng & đánh dấu bảng câu hỏi Azota ---------------------- */
  const reOpt = /^\s*([A-Ha-h])\s*[).:\]]?\s*$/;
  const reAns = /^\s*(đáp\s*án|dap\s*an|đ\/a|answer|key)\b/i;
  function tableBlocks(tbl) {
    const blocks = []; let cur = null;
    for (const tr of kids(tbl, 'tr')) {
      const tcs = kids(tr, 'tc'); if (!tcs.length) continue;
      const c1 = textOf(tcs[0]).trim(), c2 = tcs[1] ? textOf(tcs[1]).trim() : '';
      if (reAns.test(c1)) { if (cur) { cur.ans = { tr, tcs, val: c2 }; cur = null; } continue; }
      const m = c1.match(reOpt);
      if (m && cur) { cur.opts.push({ tr, tcs, L: m[1].toUpperCase() }); continue; }
      if (!c1 && !c2 && !tcs.slice(2).some(t => textOf(t).trim())) continue;
      cur = { q: { tr, tcs }, opts: [], ans: null }; blocks.push(cur);
    }
    return blocks.filter(b => b.opts.length);
  }
  // Đánh số "Câu n:" + gạch chân & tô đỏ nhãn đáp án đúng, xóa hàng "Đáp án"
  function markAzota(tbl, warns, nameTag) {
    const blocks = tableBlocks(tbl); let n = 0;
    blocks.forEach(b => {
      n++;
      setCellText(b.q.tcs[0], 'Câu ' + n + ':');
      const a = b.ans && (b.ans.val.match(/[A-Ha-h]/) || [])[0];
      const A = a ? a.toUpperCase() : null;
      let hit = false;
      b.opts.forEach(o => {
        runsOf(o.tcs[0]).forEach(r => {
          const rPr = getPr(r, 'rPr');
          fmtRun(rPr, { b: { val: '0' }, bCs: { val: '0' } });
          if (o.L === A) { fmtRun(rPr, { color: { val: 'FF0000' }, u: { val: 'single' } }); fmtRun(rPr, { rFonts: { ascii: FONT, hAnsi: FONT, cs: FONT, eastAsia: FONT } }); }
        });
        if (o.L === A) hit = true;
      });
      if (hit) { b.ans.tcs.forEach(clearCell); }
      else warns.push((nameTag ? nameTag + ' — ' : '') + 'Câu ' + n + ': ' + (b.ans ? 'đáp án "' + b.ans.val + '" không khớp phương án nào' : 'không có hàng "Đáp án"'));
    });
    return n;
  }
  const SYMBOL_FONTS = /^(symbol|wingdings|webdings|mt extra|euclid)/i;
  // Toàn bộ tài liệu: Times New Roman 13, bỏ in nghiêng, giãn dòng đơn, khoảng cách đoạn 0
  function formatDoc(doc) {
    for (const r of Array.from(doc.getElementsByTagNameNS(W, 'r'))) {
      const rPr = getPr(r, 'rPr');
      const rf = kid(rPr, 'rFonts');
      const keep = rf && SYMBOL_FONTS.test(rf.getAttributeNS(W, 'ascii') || rf.getAttribute('w:ascii') || '');
      const f = { i: { val: '0' }, iCs: { val: '0' }, sz: { val: '26' }, szCs: { val: '26' } };
      if (!keep) f.rFonts = { ascii: FONT, hAnsi: FONT, cs: FONT, eastAsia: FONT };
      fmtRun(rPr, f);
    }
    for (const p of Array.from(doc.getElementsByTagNameNS(W, 'p'))) {
      const pPr = getPr(p, 'pPr');
      setProp(pPr, 'spacing', { before: '0', after: '0', line: '240', lineRule: 'auto' }, PPR_ORDER);
      const mark = kid(pPr, 'rPr') || setProp(pPr, 'rPr', null, PPR_ORDER);
      fmtRun(mark, { rFonts: { ascii: FONT, hAnsi: FONT, cs: FONT, eastAsia: FONT }, i: { val: '0' }, sz: { val: '26' }, szCs: { val: '26' } });
    }
  }
  function renumberDocPr(doc) {
    let id = 1;
    for (const e of Array.from(doc.getElementsByTagName('*'))) if (e.localName === 'docPr' && e.hasAttribute('id')) e.setAttribute('id', String(id++));
  }
  // Chọn bảng câu hỏi: bảng thứ `idx` (1 = form cũ, 2 = form mới); không có câu nào thì tìm bảng khác có câu hỏi
  function pickTable(doc, idx, warns, tag) {
    const tbls = bodyTables(doc);
    const t = tbls[idx - 1];
    if (t && tableBlocks(t).length) return t;
    let best = null, bn = 0;
    tbls.forEach(x => { const k = tableBlocks(x).length; if (k > bn) { bn = k; best = x; } });
    if (!best) throw new Error('Không thấy bảng câu hỏi (cột 1: "1." / "A)" … / "Đáp án") trong file' + (tag ? ' ' + tag : ''));
    const which = tbls.indexOf(best) + 1;
    warns.push((tag ? tag + ' — ' : '') + 'Không có bảng câu hỏi thứ ' + idx + ', đã dùng bảng thứ ' + which + (which === 1 ? ' (đây là Form cũ)' : ''));
    return best;
  }

  /* ---------------------- sao chép ảnh / công thức khi ghép file ---------------------- */
  function makeRelCopier(base, src) {
    const basePart = mainDocPart(base), srcPart = mainDocPart(src);
    const bRels = base.dom(relsPathOf(basePart)), sRels = src.dom(relsPathOf(srcPart));
    const bCT = base.dom('[Content_Types].xml'), sCT = src.dom('[Content_Types].xml');
    const map = {};
    const relEls = (d) => d ? Array.from(d.getElementsByTagNameNS(PR, 'Relationship')) : [];
    const used = new Set(relEls(bRels).map(e => e.getAttribute('Id')));
    let k = 0;
    function newId() { let id; do { id = 'rIdM' + (++k); } while (used.has(id)); used.add(id); return id; }
    function ensureCT(oldPart, newPart) {
      const ov = Array.from(sCT.getElementsByTagNameNS(CTNS, 'Override')).find(e => e.getAttribute('PartName').toLowerCase() === '/' + oldPart.toLowerCase());
      if (ov) { const e = bCT.createElementNS(CTNS, 'Override'); e.setAttribute('PartName', '/' + newPart); e.setAttribute('ContentType', ov.getAttribute('ContentType')); bCT.documentElement.appendChild(e); return; }
      const ext = (newPart.split('.').pop() || '').toLowerCase();
      const has = Array.from(bCT.getElementsByTagNameNS(CTNS, 'Default')).some(e => e.getAttribute('Extension').toLowerCase() === ext);
      if (has) return;
      const sd = Array.from(sCT.getElementsByTagNameNS(CTNS, 'Default')).find(e => e.getAttribute('Extension').toLowerCase() === ext);
      const e = bCT.createElementNS(CTNS, 'Default'); e.setAttribute('Extension', ext);
      e.setAttribute('ContentType', sd ? sd.getAttribute('ContentType') : 'application/octet-stream');
      bCT.documentElement.insertBefore(e, bCT.documentElement.firstChild);
    }
    let fileNo = 0;
    function copy(id) {
      if (map[id]) return map[id];
      const rel = relEls(sRels).find(e => e.getAttribute('Id') === id);
      if (!rel) return id;
      const nid = newId();
      const e = bRels.createElementNS(PR, 'Relationship');
      e.setAttribute('Id', nid); e.setAttribute('Type', rel.getAttribute('Type'));
      if (rel.getAttribute('TargetMode') === 'External') { e.setAttribute('Target', rel.getAttribute('Target')); e.setAttribute('TargetMode', 'External'); }
      else {
        const oldP = resolvePart(srcPart, rel.getAttribute('Target'));
        if (!src.has(oldP)) return id;
        const dir = oldP.slice(0, oldP.lastIndexOf('/') + 1), fn = oldP.slice(oldP.lastIndexOf('/') + 1);
        let np; do { np = dir + 'g' + (++fileNo) + '_' + fn; } while (base.has(np));
        base.files[np] = src.files[oldP];
        ensureCT(oldP, np);
        const bdir = basePart.slice(0, basePart.lastIndexOf('/') + 1);
        e.setAttribute('Target', np.startsWith(bdir) ? np.slice(bdir.length) : '/' + np);
      }
      bRels.documentElement.appendChild(e);
      return (map[id] = nid);
    }
    return function remap(node) {
      for (const el of [node, ...Array.from(node.getElementsByTagName('*'))]) {
        for (const a of Array.from(el.attributes || [])) if (a.namespaceURI === RNS) a.value = copy(a.value);
      }
    };
  }

  /* ------------------------------ Đọc Excel / CSV ------------------------------ */
  function colIdx(ref) { const m = /^([A-Z]+)/.exec(ref || ''); if (!m) return -1; let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
  function byLocal(el, name) { return Array.from(el.getElementsByTagName('*')).filter(e => e.localName === name); }
  function siText(si) { return byLocal(si, 't').filter(t => !t.parentNode || t.parentNode.localName !== 'rPh').map(t => t.textContent).join(''); }
  async function readSheetRows(file) {
    if (/\.(csv|txt|tsv)$/i.test(file.name)) return parseCsv((await file.text()).replace(/^﻿/, ''));
    const pkg = await openPkg(file);
    const wb = pkg.dom('xl/workbook.xml'); if (!wb) throw new Error('Không phải file Excel .xlsx');
    const sh = byLocal(wb, 'sheet')[0]; if (!sh) throw new Error('File Excel không có trang tính');
    const rid = sh.getAttributeNS(RNS, 'id');
    let part = 'xl/worksheets/sheet1.xml';
    const rels = pkg.dom('xl/_rels/workbook.xml.rels');
    if (rels) { const r = Array.from(rels.getElementsByTagNameNS(PR, 'Relationship')).find(e => e.getAttribute('Id') === rid); if (r) part = resolvePart('xl/workbook.xml', r.getAttribute('Target')); }
    const ssd = pkg.dom('xl/sharedStrings.xml');
    const ss = ssd ? byLocal(ssd, 'si').map(siText) : [];
    const sd = pkg.dom(part); if (!sd) throw new Error('Không đọc được trang tính đầu tiên');
    const rows = [];
    byLocal(sd, 'row').forEach((row, ri) => {
      const r = (parseInt(row.getAttribute('r'), 10) || ri + 1) - 1, arr = [];
      byLocal(row, 'c').forEach((c, ci) => {
        const ix = c.getAttribute('r') ? colIdx(c.getAttribute('r')) : ci, t = c.getAttribute('t');
        const v = byLocal(c, 'v')[0]; let val = '';
        if (t === 's') val = v ? (ss[parseInt(v.textContent, 10)] || '') : '';
        else if (t === 'inlineStr') { const is = byLocal(c, 'is')[0]; val = is ? siText(is) : ''; }
        else if (t === 'b') val = v && v.textContent === '1' ? 'TRUE' : 'FALSE';
        else val = v ? v.textContent : '';
        arr[ix] = val;
      });
      rows[r] = arr;
    });
    return rows.map(r => r || []);
  }
  function parseCsv(s) {
    const first = s.split(/\r?\n/)[0] || '';
    const d = [['\t', (first.match(/\t/g) || []).length], [';', (first.match(/;/g) || []).length], [',', (first.match(/,/g) || []).length]].sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
      if (ch === '"') q = true; else if (ch === d) { row.push(f); f = ''; } else if (ch === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; } else f += ch;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  // Excel của AI: hàng 1 tiêu đề; cột B câu hỏi, C–F phương án A–D, G đáp án (như macro AIP / AIZ)
  function aiQuestions(rows) {
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i] || [], g = k => String(r[k] == null ? '' : r[k]).trim();
      if (!g(1) && !g(2) && !g(3)) continue;
      out.push({ q: g(1), o: [g(2), g(3), g(4), g(5)], a: g(6) });
    }
    return out;
  }

  /* ------------------------------ Tạo file Word TestPro ------------------------------ */
  const xe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  function runsXml(text, bold) {
    const rpr = '<w:rPr><w:rFonts w:ascii="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '" w:eastAsia="' + FONT + '"/>' + (bold ? '<w:b/><w:bCs/>' : '') + '<w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr>';
    return String(text).split(/\r?\n/).map((ln, i) => (i ? '<w:r>' + rpr + '<w:br/></w:r>' : '') + '<w:r>' + rpr + '<w:t xml:space="preserve">' + xe(ln) + '</w:t></w:r>').join('');
  }
  function cellXml(text, w, opt) {
    opt = opt || {};
    return '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + (opt.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + opt.fill + '"/>' : '') + '</w:tcPr>' +
      '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="276" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>' + runsXml(text, opt.bold) + '</w:p></w:tc>';
  }
  function testProDocx(qs, testPro) {
    const W1 = 1240, W2 = 8398, FILL = 'DEEAF6';
    let rows = '';
    qs.forEach((x, k) => {
      const lab = testPro ? 'Câu 0.' + (k + 1) : 'Câu ' + (k + 1);
      rows += '<w:tr>' + cellXml(lab, W1, { fill: FILL, bold: testPro }) + cellXml(x.q, W2, { fill: FILL }) + '</w:tr>';
      ['A)', 'B)', 'C)', 'D)'].forEach((L, j) => { rows += '<w:tr>' + cellXml(L, W1) + cellXml(x.o[j], W2) + '</w:tr>'; });
      rows += '<w:tr>' + cellXml('Đáp án', W1) + cellXml(x.a, W2) + '</w:tr>';
    });
    const b = (n, sz) => '<w:' + n + ' w:val="single" w:sz="' + sz + '" w:space="0" w:color="auto"/>';
    const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<w:document xmlns:w="' + W + '" xmlns:r="' + RNS + '"><w:body>' +
      '<w:tbl><w:tblPr><w:tblW w:w="' + (W1 + W2) + '" w:type="dxa"/><w:tblBorders>' + b('top', 4) + b('left', 4) + b('bottom', 4) + b('right', 4) + b('insideH', 2) + b('insideV', 4) + '</w:tblBorders>' +
      '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>' +
      '<w:tblGrid><w:gridCol w:w="' + W1 + '"/><w:gridCol w:w="' + W2 + '"/></w:tblGrid>' + rows + '</w:tbl>' +
      '<w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>';
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<w:styles xmlns:w="' + W + '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '" w:eastAsia="' + FONT + '"/><w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>';
    const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Types xmlns="' + CTNS + '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>';
    const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="' + PR + '"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
    const drels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="' + PR + '"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    return zipWrite([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rels }, { name: 'word/document.xml', data: doc }, { name: 'word/_rels/document.xml.rels', data: drels }, { name: 'word/styles.xml', data: styles }], DOCX_MIME);
  }

  /* ------------------------------ Các chức năng chính ------------------------------ */
  const baseName = (n) => String(n || 'De').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const asFile = (blob, name) => { try { return new File([blob], name, { type: blob.type }); } catch (e) { blob.name = name; return blob; } };

  // Chuyển Form cũ (idx 1) / Form mới (idx 2) → "<tên>_Azota.docx"
  async function convertAzota(file, idx, outName) {
    const pkg = await openPkg(file), warns = [];
    const part = mainDocPart(pkg); const doc = pkg.dom(part);
    const tbl = pickTable(doc, idx, warns);
    const n = markAzota(tbl, warns);
    formatDoc(doc); tableToText(tbl); renumberDocPr(doc);
    return { name: outName || baseName(file.name) + '_Azota.docx', blob: await pkg.blob(DOCX_MIME), n, warns, azota: true };
  }
  // Kết hợp nhiều file: bảng thứ idx của các file sau được nối vào cuối bảng của file đầu
  async function combineAzota(files, idx, outName) {
    const warns = [];
    const base = await openPkg(files[0]);
    const bpart = mainDocPart(base), bdoc = base.dom(bpart);
    const target = pickTable(bdoc, idx, warns, files[0].name);
    for (const f of files.slice(1)) {
      const src = await openPkg(f);
      const sdoc = src.dom(mainDocPart(src));
      const stbl = pickTable(sdoc, idx, warns, f.name);
      const remap = makeRelCopier(base, src);
      for (const tr of kids(stbl, 'tr')) { const nn = bdoc.importNode(tr, true); remap(nn); target.appendChild(nn); }
    }
    const n = markAzota(target, warns);
    formatDoc(bdoc); tableToText(target); renumberDocPr(bdoc);
    return { name: outName, blob: await base.blob(DOCX_MIME), n, warns, azota: true };
  }
  // Excel của AI → TestPro (testPro=true: "Câu 0.n" in đậm) ; testPro=false: "Câu n" rồi chuyển tiếp Azota
  async function convertAI(file, testPro, name) {
    const rows = await readSheetRows(file);
    const qs = aiQuestions(rows);
    if (!qs.length) throw new Error('Không thấy câu hỏi (hàng 1 là tiêu đề; cột B câu hỏi, C–F phương án A–D, G đáp án)');
    const warns = [];
    qs.forEach((x, i) => { if (!/^[A-Da-d]/.test(x.a)) warns.push('Câu ' + (i + 1) + ': cột G (đáp án) là "' + x.a + '" — chưa phải A/B/C/D'); });
    const nm = (name || baseName(file.name)) + '_TestPro.docx';
    const blob = await testProDocx(qs, testPro);
    const out = [{ name: nm, blob, n: qs.length, warns, testpro: true }];
    if (!testPro) {
      const az = await convertAzota(asFile(blob, nm), 1, baseName(nm) + '_Azota.docx');
      out.push(az);
    }
    return out;
  }

  /* ------------------------------ Ghép PDF ------------------------------ */
  let pdfLibP = null;
  function loadPdfLib() {
    if (window.PDFLib) return Promise.resolve();
    if (!pdfLibP) pdfLibP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'js/vendor/pdf-lib.min.js'; s.onload = res; s.onerror = () => { pdfLibP = null; rej(new Error('Không tải được thư viện ghép PDF (js/vendor/pdf-lib.min.js)')); }; document.head.appendChild(s); });
    return pdfLibP;
  }
  const natCmp = (a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
  async function mergePdfs(items, outName, onProg) {
    await loadPdfLib();
    const { PDFDocument, PDFName, PDFHexString } = window.PDFLib;
    const out = await PDFDocument.create(); const marks = [], warns = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i]; if (onProg) onProg(i, items.length, it.title);
      try {
        const src = await PDFDocument.load(await it.file.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false });
        if (src.isEncrypted) warns.push(it.title + ': file có đặt mật khẩu — trang ghép có thể bị trắng');
        const pages = await out.copyPages(src, src.getPageIndices());
        if (!pages.length) continue;
        marks.push({ title: it.title, page: out.getPageCount() });
        pages.forEach(p => out.addPage(p));
      } catch (e) { warns.push(it.title + ': không đọc được (' + (e.message || e) + ') — đã bỏ qua'); }
    }
    if (!marks.length) throw new Error('Không ghép được file PDF nào');
    const ctx = out.context, outRef = ctx.nextRef(), refs = marks.map(() => ctx.nextRef()), n = marks.length;
    marks.forEach((m, i) => {
      const d = ctx.obj({ Title: PDFHexString.fromText(m.title), Parent: outRef, Dest: [out.getPage(m.page).ref, 'XYZ', null, null, null] });
      if (i > 0) d.set(PDFName.of('Prev'), refs[i - 1]);
      if (i < n - 1) d.set(PDFName.of('Next'), refs[i + 1]);
      ctx.assign(refs[i], d);
    });
    ctx.assign(outRef, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[n - 1], Count: n }));
    out.catalog.set(PDFName.of('Outlines'), outRef);
    out.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
    out.setTitle(baseName(outName));
    const bytes = await out.save();
    return { name: outName, blob: new Blob([bytes], { type: 'application/pdf' }), n: out.getPageCount(), files: marks.length, warns, pdf: true };
  }
  const relPath = (f) => (f.webkitRelativePath || f.relPath || f.name).replace(/\\/g, '/');
  // mode 'sub': mỗi Folder con (kể cả thư mục sâu bên trong) → 1 file "<Folder con>.pdf"
  // mode 'one': các file PDF trong Folder gốc → 1 file "<Folder gốc>.pdf"
  function groupPdfs(files, mode) {
    const pdfs = files.filter(f => /\.pdf$/i.test(f.name) && !/(^|\/)\._/.test(relPath(f)));
    const root = (relPath(pdfs[0] || files[0] || { name: '' }).split('/')[0]) || 'KetHop';
    if (mode === 'sub') {
      const g = new Map();
      pdfs.forEach(f => { const p = relPath(f).split('/'); if (p.length < 3) return; const k = p[1]; if (!g.has(k)) g.set(k, []); g.get(k).push(f); });
      return { root, groups: Array.from(g.keys()).sort(natCmp).map(k => ({ name: k, files: g.get(k).sort((a, b) => natCmp(relPath(a), relPath(b))) })), skipped: pdfs.filter(f => relPath(f).split('/').length < 3).length };
    }
    const direct = pdfs.filter(f => relPath(f).split('/').length <= 2);
    return { root, groups: [{ name: pdfs.some(f => f.webkitRelativePath) ? root : 'KetHop_PDF', files: (direct.length ? direct : pdfs).sort((a, b) => natCmp(relPath(a), relPath(b))) }], skipped: direct.length ? pdfs.length - direct.length : 0 };
  }

  /* ------------------------------ Giao diện ------------------------------ */
  const TOOLS = [
    { id: 'azo', grp: 'Azota_Old Form', label: 'Chuyển Form cũ', icon: 'az', kind: 'docx', idx: 1,
      desc: 'Chọn 1 hoặc nhiều file Word câu hỏi trắc nghiệm <b>dạng bảng Form cũ</b> (bảng thứ 1: “1.” | câu hỏi, “A)” | phương án …, “Đáp án” | A). Phần mềm đánh số <b>Câu 1:</b>, <b>gạch chân + tô đỏ</b> nhãn đáp án đúng, xóa hàng Đáp án, đổi bảng thành văn bản, chữ Times New Roman 13, bỏ nghiêng, giãn dòng đơn → file <b>&lt;tên&gt;_Azota.docx</b>.' },
    { id: 'azn', grp: 'Azota_New Form', label: 'Chuyển Form mới', icon: 'az', kind: 'docx', idx: 2,
      desc: 'Như Form cũ nhưng lấy <b>bảng thứ 2</b> trong file (Form mới: bảng 1 là phần thông tin, bảng 2 là câu hỏi) → <b>&lt;tên&gt;_Azota.docx</b>.' },
    { id: 'aip', grp: 'Azota_AI', label: 'Chuyển AI sang TestPro', icon: 'ai', kind: 'xlsx', testPro: true,
      desc: 'Chọn file Excel câu hỏi do AI tạo (<b>hàng 1 là tiêu đề</b>; cột <b>B</b> câu hỏi, <b>C, D, E, F</b> phương án A–D, <b>G</b> đáp án; nhận cả .csv). Phần mềm tạo bảng Word theo định dạng <b>TestPro</b> (“Câu 0.1” in đậm, hàng câu hỏi tô nền) → <b>&lt;tên&gt;_TestPro.docx</b>.' },
    { id: 'aiz', grp: 'Azota_AI', label: 'Chuyển Form của AI', icon: 'ai', kind: 'xlsx', testPro: false,
      desc: 'File Excel của AI (cùng cột như trên) → bảng Word “Câu 1”, “Câu 2”… (<b>&lt;tên&gt;_TestPro.docx</b>) rồi chuyển tiếp sang Azota (<b>&lt;tên&gt;_TestPro_Azota.docx</b>) — làm 1 lần, ra cả 2 file.' },
    { id: 'caf', grp: 'Kết hợp File', label: 'Kết hợp File trong nhiều Folder con', icon: 'caf', kind: 'folder', mode: 'sub',
      desc: 'Chọn <b>Folder gốc</b>. Mỗi <b>Folder con</b> (gồm cả các thư mục bên trong nó) được ghép tất cả file PDF thành 1 file <b>&lt;tên Folder con&gt;.pdf</b>, mỗi file gốc là 1 <b>bookmark</b>. File xếp theo tên (1, 2, … 10).' },
    { id: 'cf1', grp: 'Kết hợp File', label: 'Kết hợp File trong 1 Folder', icon: 'c1f', kind: 'folder', mode: 'one',
      desc: 'Chọn 1 <b>Folder</b> (hoặc chọn thẳng nhiều file PDF). Tất cả file PDF trong Folder được ghép thành 1 file <b>&lt;tên Folder&gt;.pdf</b>, có bookmark từng file, xếp theo tên.' },
    { id: 'cfaz', grp: 'Kết hợp File', label: 'Kết hợp nhiều File câu hỏi Azota', icon: 'az', kind: 'combine', idx: 1, suffix: '_Azota.docx',
      desc: 'Chọn nhiều file Word câu hỏi <b>Form cũ</b> (bảng thứ 1). Bảng câu hỏi của các file sau được nối vào cuối bảng của <b>file đầu tiên</b> (giữ ảnh, công thức), đánh số lại từ Câu 1 và chuyển sang Azota → <b>&lt;tên nhập&gt;_Azota.docx</b>.' },
    { id: 'cfazn', grp: 'Kết hợp File', label: 'Kết hợp nhiều File Azota_New', icon: 'az', kind: 'combine', idx: 2, suffix: '.docx',
      desc: 'Như trên nhưng với file <b>Form mới</b> (bảng thứ 2) → <b>&lt;tên nhập&gt;.docx</b>.' }
  ];
  const ACCEPT = { docx: '.docx,.doc', xlsx: '.xlsx,.xlsm,.xls,.csv', combine: '.docx,.doc', folder: '.pdf' };

  const CSS = `
  .cvrib { display:flex; flex-wrap:wrap; gap:10px; }
  .cvgrp { border:1px solid var(--line); border-radius:12px; background:var(--soft); padding:8px 8px 4px; display:flex; flex-direction:column; min-width:0; }
  .cvgrp .btns { display:flex; gap:6px; flex-wrap:wrap; flex:1; }
  .cvgrp .gl { text-align:center; font-size:.74rem; color:var(--muted); border-top:1px solid var(--line); margin-top:6px; padding-top:3px; }
  .cvbtn { width:112px; border:1px solid transparent; background:transparent; border-radius:10px; padding:6px 4px; cursor:pointer; color:var(--ink); font:inherit; font-size:.8rem; line-height:1.25; display:flex; flex-direction:column; align-items:center; gap:4px; }
  .cvbtn img { width:40px; height:40px; object-fit:contain; }
  .cvbtn:hover { background:var(--card); border-color:var(--line); }
  .cvbtn.on { background:var(--card); border-color:var(--brand-2); box-shadow:0 0 0 2px rgba(15,90,133,.15); }
  .cvlist { list-style:none; margin:8px 0 0; padding:0; }
  .cvlist li { display:flex; align-items:center; gap:8px; padding:6px 8px; border:1px solid var(--line); border-radius:9px; margin-bottom:5px; min-width:0; }
  .cvlist li .fn { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .cvlist li .tag { font-size:.72rem; padding:1px 7px; border-radius:20px; background:var(--ok-bg); color:var(--ok); white-space:nowrap; }
  .cvres { display:flex; flex-wrap:wrap; align-items:center; gap:8px 10px; padding:10px; border:1px solid var(--line); border-radius:11px; margin-top:8px; }
  .cvres .nm { flex:1 1 240px; min-width:0; word-break:break-word; }
  .cvres ul { margin:4px 0 0; padding-left:18px; color:var(--warn); font-size:.82rem; flex-basis:100%; }
  @media (max-width:600px) { .cvbtn { width:96px; } }
  `;

  function buildUI() {
    const tabs = document.getElementById('tabs'), setupSec = document.getElementById('sec-setup');
    if (!tabs || !setupSec || document.getElementById('sec-convert')) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const tb = document.createElement('button'); tb.className = 'tab'; tb.dataset.tab = 'convert'; tb.textContent = '4. Chuyển đổi Form';
    tabs.insertBefore(tb, tabs.querySelector('[data-tab="setup"]'));
    const groups = []; TOOLS.forEach(t => { let g = groups.find(x => x.name === t.grp); if (!g) groups.push(g = { name: t.grp, tools: [] }); g.tools.push(t); });
    const sec = document.createElement('section'); sec.className = 'section'; sec.id = 'sec-convert';
    sec.innerHTML = `
      <div class="card">
        <h2>Chuyển đổi Form đề thi (Azota · TestPro) &amp; Kết hợp File</h2>
        <p class="muted" style="margin-top:0">Các nút giống file Excel <b>Chuyen_doi_Form_TN</b> nhưng chạy ngay trên trình duyệt / phần mềm (Windows, Mac) — không cần mở Word, Excel hay PDFill. File của thầy/cô không gửi đi đâu cả.</p>
        <div class="cvrib">${groups.map(g => `<div class="cvgrp"><div class="btns">${g.tools.map(t => `<button class="cvbtn" data-cv="${t.id}" type="button"><img src="img/cv/${t.icon}.png" alt="">${esc(t.label)}</button>`).join('')}</div><div class="gl">${esc(g.name)}</div></div>`).join('')}</div>
      </div>
      <div class="card hide" id="cvPanel"></div>`;
    setupSec.parentNode.insertBefore(sec, setupSec);
    sec.querySelectorAll('.cvbtn').forEach(b => b.onclick = () => openTool(b.dataset.cv));
  }

  let cur = null, picked = [];
  function openTool(id) {
    const t = TOOLS.find(x => x.id === id); if (!t) return;
    cur = t; picked = [];
    document.querySelectorAll('.cvbtn').forEach(b => b.classList.toggle('on', b.dataset.cv === id));
    const P = $('#cvPanel'); P.classList.remove('hide');
    const folder = t.kind === 'folder';
    P.innerHTML = `
      <div class="row" style="gap:10px;align-items:center"><img src="img/cv/${t.icon}.png" alt="" style="width:34px;height:34px;object-fit:contain"><h3 style="margin:0">${esc(t.label)}</h3><span class="pill" style="margin-left:4px">${esc(t.grp)}</span></div>
      <p class="muted" style="margin:8px 0 10px">${t.desc}</p>
      ${t.kind === 'combine' ? `<div style="max-width:420px;margin-bottom:10px"><label>Tên File muốn lưu</label><input type="text" id="cvName" placeholder="vd: De_tong_hop"></div>` : ''}
      ${t.kind === 'xlsx' ? `<div style="max-width:420px;margin-bottom:10px"><label>Tên File (để trống = lấy theo tên file Excel)</label><input type="text" id="cvName" placeholder="FileName"></div>` : ''}
      <label class="drop" id="cvDrop" for="cvIn"><b>${folder ? 'Bấm để chọn Folder' : 'Kéo thả file vào đây hoặc bấm để chọn'}</b>
        <div class="hint">${folder ? 'Trình duyệt sẽ hỏi “Tải lên … tệp?” — chỉ là cho phép phần mềm đọc file trên máy, không gửi lên mạng.' : 'Nhận ' + ACCEPT[t.kind].replace(/,/g, ', ') + (t.kind === 'combine' ? ' — chọn nhiều file, file đầu tiên là file gốc (sắp xếp lại bằng ↑ ↓).' : '')}</div></label>
      <input type="file" id="cvIn" class="hide" ${folder ? 'webkitdirectory directory multiple' : 'multiple accept="' + ACCEPT[t.kind] + '"'}>
      ${t.id === 'cf1' ? `<div class="row" style="margin-top:8px"><label class="btn sm" for="cvIn2">…hoặc chọn nhiều file PDF</label><input type="file" id="cvIn2" class="hide" multiple accept=".pdf"></div>` : ''}
      <ul class="cvlist" id="cvList"></ul>
      <div class="row" style="margin-top:8px" id="cvRunRow"><button class="btn primary" id="cvRun" disabled>${t.kind === 'combine' || folder ? 'Kết hợp' : 'Chuyển đổi'}</button><span id="cvMsg" class="muted"></span></div>
      <div id="cvOut"></div>`;
    const inp = $('#cvIn');
    inp.onchange = (e) => { setPicked(Array.from(e.target.files)); e.target.value = ''; };
    if ($('#cvIn2')) $('#cvIn2').onchange = (e) => { setPicked(Array.from(e.target.files)); e.target.value = ''; };
    const drop = $('#cvDrop');
    if (!folder) {
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); setPicked(Array.from(e.dataTransfer.files)); });
    }
    $('#cvRun').onclick = run;
    P.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function setPicked(files) {
    const t = cur;
    if (t.kind === 'combine') picked = picked.concat(files); else picked = files;
    if (t.kind === 'xlsx' && picked.length === 1 && $('#cvName') && !$('#cvName').value) $('#cvName').placeholder = baseName(picked[0].name);
    if (t.kind === 'combine' && $('#cvName') && !$('#cvName').value && picked[0]) $('#cvName').placeholder = baseName(picked[0].name) + '_KetHop';
    renderList();
    if ((t.kind === 'docx' || t.kind === 'xlsx') && picked.length) run();
  }

  function renderList() {
    const t = cur, L = $('#cvList');
    if (t.kind === 'folder') {
      const g = groupPdfs(picked, t.mode);
      L.innerHTML = g.groups.filter(x => x.files.length).map(x => `<li><span class="fn">📁 <b>${esc(x.name)}.pdf</b> — ghép ${x.files.length} file PDF</span></li>`).join('') ||
        (picked.length ? `<li><span class="fn">Không có file PDF ${t.mode === 'sub' ? 'trong các Folder con' : ''}</span></li>` : '');
      if (g.skipped) L.innerHTML += `<li><span class="fn hint" style="margin:0">${g.skipped} file PDF ${t.mode === 'sub' ? 'nằm ngay trong Folder gốc (không thuộc Folder con nào)' : 'trong Folder con'} — không ghép</span></li>`;
      $('#cvRun').disabled = !g.groups.some(x => x.files.length);
      return;
    }
    L.innerHTML = picked.map((f, i) => `<li><span class="fn">${t.kind === 'combine' ? '<b>' + (i + 1) + '.</b> ' : ''}${esc(f.name)}</span>${t.kind === 'combine' && i === 0 ? '<span class="tag">file gốc</span>' : ''}
      ${t.kind === 'combine' ? `<button class="btn sm" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-mv="${i}" data-d="1" ${i < picked.length - 1 ? '' : 'disabled'}>↓</button>` : ''}<button class="btn sm" data-rm="${i}" title="Bỏ file này">✕</button></li>`).join('');
    L.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const i = +b.dataset.mv, j = i + +b.dataset.d; [picked[i], picked[j]] = [picked[j], picked[i]]; renderList(); });
    L.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { picked.splice(+b.dataset.rm, 1); renderList(); });
    $('#cvRun').disabled = t.kind === 'combine' ? picked.length < 2 : !picked.length;
  }

  const fmtSize = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  let results = [];
  async function run() {
    const t = cur, msg = $('#cvMsg'), btn = $('#cvRun');
    const out = []; const errs = [];
    btn.disabled = true; msg.textContent = 'Đang xử lý…';
    const t0 = performance.now();
    try {
      if (t.kind === 'docx') {
        for (const f of picked) { try { msg.textContent = 'Đang chuyển ' + f.name + '…'; out.push(await convertAzota(f, t.idx)); } catch (e) { errs.push(f.name + ': ' + (e.message || e)); } }
      } else if (t.kind === 'xlsx') {
        const nm = ($('#cvName').value || '').trim().replace(/\.docx$/i, '');
        for (const f of picked) { try { msg.textContent = 'Đang chuyển ' + f.name + '…'; out.push(...await convertAI(f, t.testPro, picked.length === 1 ? nm : '')); } catch (e) { errs.push(f.name + ': ' + (e.message || e)); } }
      } else if (t.kind === 'combine') {
        let nm = ($('#cvName').value || '').trim().replace(/\.docx$/i, '');
        if (!nm) nm = $('#cvName').placeholder || 'KetHop';
        nm = nm.replace(/[\\/:*?"<>|]/g, '_');
        try { out.push(await combineAzota(picked, t.idx, nm + t.suffix)); } catch (e) { errs.push(e.message || String(e)); }
      } else if (t.kind === 'folder') {
        const g = groupPdfs(picked, t.mode);
        for (const grp of g.groups) {
          if (!grp.files.length) continue;
          try {
            out.push(await mergePdfs(grp.files.map(f => ({ file: f, title: baseName(f.name) })), grp.name.replace(/[\\/:*?"<>|]/g, '_') + '.pdf',
              (i, n, nm) => { msg.textContent = 'Đang ghép ' + grp.name + ' (' + (i + 1) + '/' + n + ') ' + nm + '…'; }));
          } catch (e) { errs.push(grp.name + ': ' + (e.message || e)); }
        }
      }
    } finally { btn.disabled = false; }
    results = out;
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    msg.textContent = out.length ? 'Xong ' + out.length + ' file trong ' + sec + ' giây.' : '';
    renderOut(errs);
    // v3.2: không tự tải về nữa (Chrome chặn tải nhiều file tự động) — thầy/cô bấm "Tải về"
    const fb = document.querySelector('#cvOut [data-dl]'); if (fb) fb.focus();
  }

  function renderOut(errs) {
    const O = $('#cvOut');
    O.innerHTML = (errs.length ? `<div class="msg bad" style="margin-top:8px">${errs.map(esc).join('<br>')}</div>` : '') +
      results.map((r, i) => `<div class="cvres"><div class="nm"><b>${esc(r.name)}</b> <span class="muted">· ${r.pdf ? r.files + ' file, ' + r.n + ' trang' : r.n + ' câu'} · ${fmtSize(r.blob.size)}</span></div>
        <button class="btn sm primary" data-dl="${i}">Tải về</button>${r.azota && document.getElementById('fileIn') ? `<button class="btn sm" data-bank="${i}" title="Nạp file này vào tab 1. Ngân hàng câu hỏi để trộn đề online">Nạp vào Ngân hàng</button>` : ''}
        ${r.warns && r.warns.length ? `<ul>${r.warns.slice(0, 30).map(w => '<li>' + esc(w) + '</li>').join('')}${r.warns.length > 30 ? '<li>… và ' + (r.warns.length - 30) + ' ghi chú khác</li>' : ''}</ul>` : ''}</div>`).join('') +
      (results.length > 1 ? `<div class="row" style="margin-top:8px"><button class="btn accent" id="cvZip">Tải tất cả (.zip)</button></div>` : '');
    O.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => { const r = results[+b.dataset.dl]; download(r.blob, r.name); });
    O.querySelectorAll('[data-bank]').forEach(b => b.onclick = () => toBank(results[+b.dataset.bank]));
    if ($('#cvZip')) $('#cvZip').onclick = async () => {
      const files = []; for (const r of results) files.push({ name: r.name, data: new Uint8Array(await r.blob.arrayBuffer()) });
      download(await zipWrite(files), (cur.kind === 'folder' ? 'KetHop_PDF' : 'ChuyenDoi_Form') + '.zip');
    };
  }

  function toBank(r) {
    const inp = document.getElementById('fileIn'); if (!inp) return;
    try {
      const dt = new DataTransfer(); dt.items.add(asFile(r.blob, r.name)); inp.files = dt.files;
      const tab = document.querySelector('.tab[data-tab="banks"]'); if (tab) tab.click();
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) { toast('Trình duyệt này chưa hỗ trợ nạp thẳng — hãy Tải về rồi nạp ở tab 1.', 'bad'); }
  }

  window.QuizConvert = { convertAzota, combineAzota, convertAI, mergePdfs, groupPdfs, readSheetRows, aiQuestions, zipWrite };
  // chạy ngay (script đặt cuối trang, trước teacher.js) để teacher.js gắn được sự kiện cho nút tab mới
  if (document.getElementById('tabs')) buildUI(); else document.addEventListener('DOMContentLoaded', buildUI);
})();
