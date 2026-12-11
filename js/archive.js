/* =====================================================================
 * archive.js — v3.3: đọc file nén .zip và .rar ngay trên trình duyệt
 * (máy tính, điện thoại) để nạp cả bộ câu hỏi một lần.
 *  - ZIP: dùng QuizDocx.readZip (có sẵn).
 *  - RAR: bộ giải nén RAR5 viết riêng (không cần cài WinRAR), có kiểm CRC32,
 *    hỗ trợ RAR "solid". RAR đời cũ (RAR4) và RAR có mật khẩu: báo lại.
 * Phần mềm: Lê Duy Nam — Giảng viên Trường Cao đẳng Dầu khí
 * ===================================================================== */
(function (root) {
  'use strict';
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  /* ----------------------------- RAR5 ----------------------------- */
  const NC = 306, DC = 64, LDC = 16, RC = 44, BC = 20;
  function mkdec(len) {
    const t = { lenT: new Uint32Array(16), pos: new Uint32Array(16), num: new Uint16Array(len.length), max: len.length };
    const cnt = new Uint32Array(16);
    for (let i = 0; i < len.length; i++) cnt[len[i] & 15]++;
    cnt[0] = 0;
    let upper = 0;
    for (let i = 1; i < 16; i++) { upper += cnt[i]; t.lenT[i] = upper << (16 - i); upper *= 2; t.pos[i] = t.pos[i - 1] + cnt[i - 1]; }
    const cp = t.pos.slice();
    for (let i = 0; i < len.length; i++) { const l = len[i] & 15; if (l) t.num[cp[l]++] = i; }
    return t;
  }
  class Bits {
    constructor(b) { this.b = b; this.a = 0; this.bit = 0; }
    by(i) { return i < this.b.length ? this.b[i] : 0; }
    get16() { const v = (this.by(this.a) << 16) | (this.by(this.a + 1) << 8) | this.by(this.a + 2); return (v >>> (8 - this.bit)) & 0xffff; }
    get32() { const v = ((this.by(this.a) << 24) | (this.by(this.a + 1) << 16) | (this.by(this.a + 2) << 8) | this.by(this.a + 3)) >>> 0; return ((v << this.bit) | (this.by(this.a + 4) >>> (8 - this.bit))) >>> 0; }
    add(n) { n += this.bit; this.a += n >>> 3; this.bit = n & 7; }
    dec(t) {
      const bf = this.get16() & 0xfffe; let bits = 15;
      for (let i = 1; i < 15; i++) if (bf < t.lenT[i]) { bits = i; break; }
      this.add(bits);
      let p = t.pos[bits] + ((bf - t.lenT[bits - 1]) >>> (16 - bits));
      if (p >= t.max) p = 0;
      return t.num[p];
    }
  }
  function slotLen(inp, slot) {
    let lb = 0, len = 2;
    if (slot < 8) len += slot; else { lb = (slot >>> 2) - 1; len += (4 | (slot & 3)) << lb; }
    if (lb > 0) { len += inp.get16() >>> (16 - lb); inp.add(lb); }
    return len;
  }
  // st: trạng thái giữ qua các file khi RAR "solid"
  function newState() { return { win: new Uint8Array(1 << 20), n: 0, old: [0, 0, 0, 0], lastLen: 0, ld: null, dd: null, ldd: null, rd: null }; }
  function push(st, b) { if (st.n >= st.win.length) { const w = new Uint8Array(st.win.length * 2); w.set(st.win); st.win = w; } st.win[st.n++] = b; }
  function unpack5(src, size, st) {
    const inp = new Bits(src), start = st.n, filters = [];
    const need = start + size + 16;
    if (st.win.length < need) { let L = st.win.length; while (L < need) L *= 2; const w = new Uint8Array(L); w.set(st.win.subarray(0, st.n)); st.win = w; }
    const copy = (len, dist) => {
      let p = st.n - dist;
      for (let k = 0; k < len; k++, p++) push(st, p >= 0 ? st.win[p] : 0);
    };
    for (;;) {
      inp.add((8 - inp.bit) & 7);
      const flags = inp.get16() >>> 8; inp.add(8);
      const bc = ((flags >>> 3) & 3) + 1;
      if (bc === 4) throw new Error('RAR hỏng (khối dữ liệu)');
      const bitSize = (flags & 7) + 1;
      inp.add(8);
      let bsize = 0;
      for (let i = 0; i < bc; i++) { bsize += (inp.get16() >>> 8) * Math.pow(256, i); inp.add(8); }
      const bstart = inp.a, last = (flags & 0x40) !== 0;
      if (flags & 0x80) {
        const bl = new Uint8Array(BC);
        for (let i = 0; i < BC; i++) {
          const l = inp.get16() >>> 12; inp.add(4);
          if (l === 15) {
            let z = inp.get16() >>> 12; inp.add(4);
            if (z === 0) bl[i] = 15;
            else { z += 2; while (z-- > 0 && i < BC) bl[i++] = 0; i--; }
          } else bl[i] = l;
        }
        const bd = mkdec(bl), tb = new Uint8Array(NC + DC + LDC + RC);
        for (let i = 0; i < tb.length;) {
          const n = inp.dec(bd);
          if (n < 16) tb[i++] = n;
          else if (n < 18) {
            let c; if (n === 16) { c = (inp.get16() >>> 13) + 3; inp.add(3); } else { c = (inp.get16() >>> 9) + 11; inp.add(7); }
            if (i === 0) throw new Error('RAR hỏng (bảng mã)');
            while (c-- > 0 && i < tb.length) { tb[i] = tb[i - 1]; i++; }
          } else {
            let c; if (n === 18) { c = (inp.get16() >>> 13) + 3; inp.add(3); } else { c = (inp.get16() >>> 9) + 11; inp.add(7); }
            while (c-- > 0 && i < tb.length) tb[i++] = 0;
          }
        }
        st.ld = mkdec(tb.subarray(0, NC)); st.dd = mkdec(tb.subarray(NC, NC + DC));
        st.ldd = mkdec(tb.subarray(NC + DC, NC + DC + LDC)); st.rd = mkdec(tb.subarray(NC + DC + LDC));
      }
      if (!st.ld) throw new Error('RAR hỏng (thiếu bảng mã)');
      const bend = bstart + bsize - 1;
      while (!(inp.a > bend || (inp.a === bend && inp.bit >= bitSize))) {
        if (st.n - start > size + 4096) throw new Error('RAR hỏng (dữ liệu vượt kích thước)');
        const ms = inp.dec(st.ld);
        if (ms < 256) { push(st, ms); continue; }
        if (ms >= 262) {
          let len = slotLen(inp, ms - 262);
          const ds = inp.dec(st.dd);
          let dist = 1, db = 0;
          if (ds < 4) dist += ds; else { db = (ds >>> 1) - 1; dist += (2 | (ds & 1)) * Math.pow(2, db); }
          if (db > 0) {
            if (db >= 4) {
              if (db > 4) { dist += (inp.get32() >>> (36 - db)) * 16; inp.add(db - 4); }
              dist += inp.dec(st.ldd);
            } else { dist += inp.get32() >>> (32 - db); inp.add(db); }
          }
          if (dist > 0x100) { len++; if (dist > 0x2000) { len++; if (dist > 0x40000) len++; } }
          st.old = [dist, st.old[0], st.old[1], st.old[2]];
          st.lastLen = len; copy(len, dist); continue;
        }
        if (ms === 256) {
          const fd = () => { const n = (inp.get16() >>> 14) + 1; inp.add(2); let v = 0; for (let i = 0; i < n; i++) { v += (inp.get16() >>> 8) * Math.pow(256, i); inp.add(8); } return v; };
          const f = { start: fd() + st.n, length: fd(), type: inp.get16() >>> 13, ch: 0 }; inp.add(3);
          if (f.type === 0) { f.ch = (inp.get16() >>> 11) + 1; inp.add(5); }
          filters.push(f); continue;
        }
        if (ms === 257) { if (st.lastLen) copy(st.lastLen, st.old[0]); continue; }
        const dn = ms - 258, dist = st.old[dn];
        for (let i = dn; i > 0; i--) st.old[i] = st.old[i - 1];
        st.old[0] = dist;
        const len = slotLen(inp, inp.dec(st.rd));
        st.lastLen = len; copy(len, dist);
      }
      if (last) break;
    }
    const raw = st.win.subarray(start, st.n), out = new Uint8Array(raw);
    filters.forEach(f => {
      const s = f.start - start; let n = f.length;
      if (s < 0) return;
      if (s + n > out.length) n = out.length - s;
      if (n <= 0) return;
      const d = raw.subarray(s, s + n), o = out.subarray(s, s + n);
      if (f.type === 0) { let sp = 0; for (let c = 0; c < f.ch; c++) { let prev = 0; for (let i = c; i < n; i += f.ch) { prev = (prev - d[sp++]) & 255; o[i] = prev; } } }
      else if (f.type === 1 || f.type === 2) {
        const b = new Uint8Array(d), cmp2 = f.type === 2 ? 0xe9 : 0xe8, FS = 0x1000000;
        for (let cur = 0; cur + 4 < n;) {
          const by = b[cur++];
          if (by === 0xe8 || by === cmp2) {
            const off = (cur + s) % FS, a = (b[cur] | (b[cur + 1] << 8) | (b[cur + 2] << 16) | (b[cur + 3] << 24)) >>> 0;
            let w = null;
            if (a & 0x80000000) { if (((a + off) & 0x80000000) === 0) w = (a + FS) >>> 0; }
            else if (((a - FS) & 0x80000000) !== 0) w = (a - off) >>> 0;
            if (w != null) { b[cur] = w & 255; b[cur + 1] = (w >>> 8) & 255; b[cur + 2] = (w >>> 16) & 255; b[cur + 3] = (w >>> 24) & 255; }
            cur += 4;
          }
        }
        o.set(b);
      } else if (f.type === 3) {
        for (let cur = 0; cur + 3 < n; cur += 4) if (d[cur + 3] === 0xeb) {
          let v = d[cur] | (d[cur + 1] << 8) | (d[cur + 2] << 16); v = (v - Math.floor((s + cur) / 4)) >>> 0;
          o[cur] = v & 255; o[cur + 1] = (v >>> 8) & 255; o[cur + 2] = (v >>> 16) & 255;
        }
      }
    });
    if (st.n > (160 << 20)) { const keep = 64 << 20, w = new Uint8Array(keep * 2); w.set(st.win.subarray(st.n - keep, st.n)); st.win = w; st.n = keep; }
    return out;
  }
  function readRar(buf) {
    const d = new Uint8Array(buf);
    const sig5 = [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x01, 0x00], sig4 = [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x00];
    if (sig4.every((x, i) => d[i] === x)) throw new Error('File RAR đời cũ (RAR4). Hãy nén lại bằng ZIP (hoặc WinRAR chọn định dạng RAR5) rồi chọn lại.');
    if (!sig5.every((x, i) => d[i] === x)) throw new Error('Không phải file RAR hợp lệ');
    const vint = (p) => { let r = 0, mul = 1, b; do { b = d[p++]; r += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80); return [r, p]; };
    const td = new TextDecoder('utf-8');
    const entries = []; let pos = 8, solidSeen = false;
    while (pos < d.length) {
      let p = pos + 4, hsize, htype, hflags, extra = 0, dsz = 0;
      [hsize, p] = vint(p); const hs = p;
      [htype, p] = vint(p); [hflags, p] = vint(p);
      if (hflags & 1) [extra, p] = vint(p);
      if (hflags & 2) [dsz, p] = vint(p);
      const dataStart = hs + hsize;
      if (htype === 4) throw new Error('File RAR có đặt mật khẩu — hãy giải nén rồi chọn các file bên trong');
      if (htype === 2) {
        let ff, us, crc = null, comp, nl;
        [ff, p] = vint(p); [us, p] = vint(p); [, p] = vint(p);
        if (ff & 2) p += 4;
        if (ff & 4) { crc = (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0; p += 4; }
        [comp, p] = vint(p); [, p] = vint(p); [nl, p] = vint(p);
        const name = td.decode(d.subarray(p, p + nl));
        // vùng extra nằm cuối header: tìm bản ghi mã hóa (loại 1)
        let enc = false;
        if (extra) { let q = dataStart - extra; while (q < dataStart) { let rs, rt; [rs, q] = vint(q); const q0 = q; [rt] = vint(q); if (rt === 1) enc = true; q = q0 + rs; } }
        const solid = ((comp >>> 6) & 1) === 1; if (solid) solidSeen = true;
        if (!(ff & 1)) entries.push({ name, size: us, crc, method: (comp >>> 7) & 7, solid, enc, off: dataStart, len: dsz, split: (hflags & 0x18) !== 0 });
      }
      if (htype === 5) break;
      pos = dataStart + dsz;
    }
    let st = newState();
    // Các file phải giải theo thứ tự (RAR solid dùng dữ liệu của file trước) → giải hết ngay khi đọc
    const out = [];
    for (const e of entries) {
      if (e.enc) throw new Error('File RAR có đặt mật khẩu — hãy giải nén rồi chọn các file bên trong');
      if (e.split) throw new Error('File RAR chia nhiều phần (part1, part2…) chưa hỗ trợ — hãy nén thành 1 file');
      let data;
      const raw = d.subarray(e.off, e.off + e.len);
      if (e.method === 0) data = new Uint8Array(raw);
      else { if (!e.solid) st = newState(); data = unpack5(raw, e.size, st); }
      if (e.crc != null && crc32(data) !== e.crc) throw new Error('Giải nén ' + e.name + ' bị sai (CRC) — file RAR có thể bị hỏng');
      out.push({ name: e.name, size: e.size, data });
    }
    void solidSeen;
    return out;
  }

  /* ----------------------------- chung ----------------------------- */
  /** Trả về [{name, size, get(): Promise<Uint8Array>}] */
  async function list(file) {
    const buf = await file.arrayBuffer();
    if (/\.rar$/i.test(file.name) || (new Uint8Array(buf.slice(0, 4))).join(',') === '82,97,114,33') {
      return readRar(buf).map(e => ({ name: e.name, size: e.size, get: async () => e.data }));
    }
    if (!root.QuizDocx || !root.QuizDocx.readZip) throw new Error('Thiếu js/docx.js');
    const z = await root.QuizDocx.readZip(buf);
    return z.names.filter(n => !n.endsWith('/')).map(n => ({ name: n, size: 0, get: () => z.get(n) }));
  }
  const MIME = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', txt: 'text/plain', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', zip: 'application/zip' };
  /** Giải nén thành danh sách File (bỏ thư mục rác của Mac, file tạm của Word) */
  async function extract(file, filter) {
    const es = await list(file), out = [];
    for (const e of es) {
      const base = e.name.replace(/\\/g, '/').split('/').pop();
      if (!base || /(^|\/)__MACOSX\//.test(e.name) || /^\._/.test(base) || /^~\$/.test(base) || /^\.DS_Store$/i.test(base) || /^thumbs\.db$/i.test(base)) continue;
      if (filter && !filter(base)) continue;
      const data = await e.get(), ext = (base.split('.').pop() || '').toLowerCase();
      let f;
      try { f = new File([data], base, { type: MIME[ext] || 'application/octet-stream' }); } catch (x) { f = new Blob([data], { type: MIME[ext] || '' }); f.name = base; }
      try { Object.defineProperty(f, 'relPath', { value: e.name }); } catch (x) { /* bỏ qua */ }
      out.push(f);
    }
    return out;
  }
  root.QuizArchive = { list, extract, readRar };
})(window);
