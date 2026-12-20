/* Tự học TOEIC — v3.0: chuỗi ngày học, mục tiêu mỗi ngày, nhắc học, sổ câu sai (ôn lặp lại ngắt quãng), biểu đồ điểm.
   Dùng chung cho trang chủ, Sổ từ vựng, Trộn đề, Luyện đề. Lưu trên máy (localStorage, khóa "qp.*").
   Phần mềm: Lê Duy Nam — Giảng viên Trường Cao đẳng Dầu khí */
(function () {
  'use strict';
  const K = 'qp.';
  const get = (k, d) => { try { const v = localStorage.getItem(K + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) { /* đầy bộ nhớ */ } };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const day = (t) => { const d = t ? new Date(t) : new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return day(d); };
  const say = (m) => { try { if (typeof window.toast === 'function') return window.toast(m); if (window.QA && QA.toast) return QA.toast(m, 'ok'); } catch (e) { /* bỏ qua */ } };

  /* ------------------------------ chuỗi ngày & mục tiêu ------------------------------ */
  const days = () => get('days', {});
  const goal = () => Math.max(5, +get('goal', 20) || 20);
  const today = () => days()[day()] || 0;
  function streak() { const D = days(); let k = day(), s = 0; if (!(D[k] > 0)) k = addDays(k, -1); while (D[k] > 0) { s++; k = addDays(k, -1); } return s; }
  function bestStreak() { const ks = Object.keys(days()).filter((k) => days()[k] > 0).sort(); let b = 0, c = 0, prev = null; ks.forEach((k) => { c = prev && addDays(prev, 1) === k ? c + 1 : 1; b = Math.max(b, c); prev = k; }); return b; }
  function hit(n) {
    n = Math.max(0, Math.round(n || 1)); if (!n) return;
    const D = days(), k = day(), before = D[k] || 0; D[k] = before + n;
    const ks = Object.keys(D).sort(); while (ks.length > 400) delete D[ks.shift()];
    set('days', D);
    if (before < goal() && D[k] >= goal()) setTimeout(() => say('🎉 Tuyệt vời! Em đã đạt mục tiêu hôm nay (' + goal() + ' câu). Chuỗi ' + streak() + ' ngày 🔥'), 400);
    paint();
  }

  /* ------------------------------ nhắc học hằng ngày ------------------------------ */
  function nextAt(hh, mm) { const d = new Date(); d.setHours(hh, mm, 0, 0); if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1); return d; }
  function remind(timeStr) {
    const [hh, mm] = String(timeStr || '20:00').split(':').map((x) => +x || 0); set('remind', pad(hh) + ':' + pad(mm));
    const at = nextAt(hh, mm), title = '📚 Tự học TOEIC — học ' + goal() + ' câu hôm nay', desc = 'Giữ chuỗi ngày học! Mở app Tự học TOEIC: ' + location.origin + location.pathname.replace(/[^/]*$/, '').replace(/tuvung\/$/, '');
    // App Android: mở thẳng ứng dụng Lịch để thêm sự kiện lặp lại mỗi ngày
    try { if (window.AndroidTTS && typeof AndroidTTS.calendar === 'function' && AndroidTTS.calendar(at.getTime(), title, desc)) return true; } catch (e) { /* bỏ qua */ }
    const f = (d) => d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00';
    const now = new Date(), u = new Date(now.getTime() + now.getTimezoneOffset() * 60000);
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TuHocToeic//LeDuyNam//VI', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:tuhoctoeic-' + Date.now() + '@leduynam', 'DTSTAMP:' + f(u) + 'Z', 'DTSTART:' + f(at), 'DURATION:PT20M', 'RRULE:FREQ=DAILY', 'SUMMARY:' + title, 'DESCRIPTION:' + desc,
      'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Đến giờ học TOEIC rồi!', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' })); a.download = 'Nhac_hoc_TOEIC.ics'; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    return true;
  }
  /** Mở app mà đã qua giờ nhắc, chưa đạt mục tiêu → nhắc một lần trong ngày */
  function nudge() {
    const r = get('remind', null); if (!r) return;
    const [hh, mm] = r.split(':').map(Number), now = new Date();
    if (now.getHours() * 60 + now.getMinutes() < hh * 60 + mm || today() >= goal() || get('nudged', '') === day()) return;
    set('nudged', day()); setTimeout(() => say('⏰ Đến giờ học rồi! Hôm nay em mới làm ' + today() + '/' + goal() + ' câu — cố lên giữ chuỗi ' + streak() + ' ngày 🔥'), 1200);
  }

  /* ------------------------------ thẻ tiến độ ------------------------------ */
  function cardHtml() {
    const g = goal(), t = today(), s = streak(), D = days(), pct = Math.min(100, Math.round(t / g * 100));
    const wk = []; for (let i = 6; i >= 0; i--) { const k = addDays(day(), -i); wk.push({ k, v: D[k] || 0 }); }
    const mx = Math.max(g, ...wk.map((x) => x.v)), dn = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const due = dueList().length, wb = Object.keys(book()).length;
    return '<div class="qp"><div class="qp-top"><div class="qp-fire' + (t > 0 ? ' on' : '') + '">🔥<b>' + s + '</b><small>ngày liên tục</small></div>' +
      '<div class="qp-goal"><div class="qp-row"><b>Hôm nay: ' + t + '/' + g + ' câu</b><span class="qp-muted">' + (t >= g ? '✅ Đạt mục tiêu' : 'còn ' + (g - t) + ' câu') + '</span></div><div class="qp-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="qp-week">' + wk.map((x) => '<span title="' + x.k + ': ' + x.v + ' câu"><i style="height:' + Math.max(3, Math.round(x.v / mx * 34)) + 'px" class="' + (x.v >= g ? 'ok' : x.v ? 'mid' : '') + '"></i><small>' + dn[new Date(x.k + 'T12:00:00').getDay()] + '</small></span>').join('') + '</div></div></div>' +
      '<div class="qp-acts"><button class="btn sm" data-qp="goal">🎯 Mục tiêu: ' + g + ' câu/ngày</button><button class="btn sm" data-qp="remind">⏰ ' + (get('remind', null) ? 'Nhắc lúc ' + get('remind') : 'Đặt giờ nhắc học') + '</button>' +
      '<a class="btn sm' + (due ? ' primary' : '') + '" data-qp="book" href="' + bookUrl() + '">📒 Sổ câu sai' + (wb ? ' (' + (due ? due + ' câu cần ôn' : wb + ' câu') + ')' : '') + '</a></div>' +
      '<div class="qp-muted" style="margin-top:6px">Kỷ lục: ' + bestStreak() + ' ngày liên tục · Mỗi câu em làm (từ vựng, ngữ pháp, đọc hiểu, đề TOEIC) đều được tính.</div>' +
      '<div class="qp-rm" hidden><label>Giờ nhắc mỗi ngày <input type="time" value="' + (get('remind', '20:00')) + '"></label><button class="btn sm primary" data-qp="rmok">Thêm vào Lịch điện thoại</button><div class="qp-muted">Phần mềm tạo sự kiện lặp lại mỗi ngày trong ứng dụng Lịch (có chuông báo). iPhone: bấm <b>Thêm tất cả</b>; Android: chọn ứng dụng Lịch rồi Lưu.</div></div></div>';
  }
  const bookUrl = () => (/\/tuvung\//.test(location.pathname) ? '../onsai.html' : 'onsai.html');
  function bind(el) {
    el.querySelectorAll('[data-qp]').forEach((b) => b.onclick = (e) => {
      const a = b.dataset.qp;
      if (a === 'goal') { const v = prompt('Mục tiêu mỗi ngày (số câu / từ):', goal()); if (v && +v >= 5) { set('goal', Math.min(500, Math.round(+v))); paint(); } }
      else if (a === 'remind') { const r = el.querySelector('.qp-rm'); r.hidden = !r.hidden; }
      else if (a === 'rmok') { const t = el.querySelector('.qp-rm input').value || '20:00'; remind(t); say('Đã tạo lời nhắc học lúc ' + t + ' mỗi ngày'); paint(); }
    });
  }
  const mounts = new Set();
  function mount(el) { if (!el) return; mounts.add(el); el.innerHTML = cardHtml(); bind(el); }
  function paint() {
    mounts.forEach((el) => { if (!el.isConnected) { mounts.delete(el); return; } const open = el.querySelector('.qp-rm') && !el.querySelector('.qp-rm').hidden; el.innerHTML = cardHtml(); bind(el); if (open) el.querySelector('.qp-rm').hidden = false; });
    document.querySelectorAll('[data-qp-chip]').forEach((c) => { c.innerHTML = '🔥 ' + streak() + ' · ' + today() + '/' + goal(); c.title = 'Chuỗi ' + streak() + ' ngày · hôm nay ' + today() + '/' + goal() + ' câu'; });
  }

  /* ------------------------------ sổ câu sai (lặp lại ngắt quãng) ------------------------------ */
  const INT = [1, 3, 7, 14, 30]; // số ngày chờ sau mỗi lần ôn đúng (hộp 1 → 5); đúng ở hộp 5 = đã thuộc
  const book = () => get('wb', {});
  function addWrong(it) {
    if (!it || !it.id || !it.q || !Array.isArray(it.opts) || it.opts.length < 2 || !(it.a >= 0)) return;
    const B = book(), o = B[it.id];
    B[it.id] = Object.assign({}, o || {}, it, { box: 0, due: day(), n: ((o && o.n) || 0) + 1, at: (o && o.at) || Date.now(), done: false });
    const ks = Object.keys(B); if (ks.length > 1500) ks.sort((x, y) => (B[x].at || 0) - (B[y].at || 0)).slice(0, ks.length - 1500).forEach((k) => delete B[k]);
    set('wb', B); paint();
  }
  /** làm đúng lại một câu đang có trong sổ (ngoài lúc ôn) → coi như ôn đúng nếu đã đến hạn */
  function right(id) { const B = book(); if (B[id] && !B[id].done && B[id].due <= day()) { review(id, true); } }
  function review(id, ok) {
    const B = book(), o = B[id]; if (!o) return;
    if (ok) { o.box = (o.box || 0) + 1; if (o.box > INT.length) o.done = true; else o.due = addDays(day(), INT[o.box - 1]); }
    else { o.box = 0; o.due = day(); o.n = (o.n || 0) + 1; o.done = false; }
    o.last = Date.now(); set('wb', B); paint();
  }
  const dueList = () => Object.values(book()).filter((o) => !o.done && o.due <= day());
  function remove(id) { const B = book(); delete B[id]; set('wb', B); paint(); }
  function clearBook() { set('wb', {}); paint(); }

  /* ------------------------------ biểu đồ điểm (SVG) ------------------------------ */
  /** pts: [{t: thời điểm, v: điểm}], opt: {min, max, unit, color, title} */
  function chart(pts, opt) {
    opt = opt || {}; pts = (pts || []).slice(-30); if (!pts.length) return '';
    const W = 640, H = 210, L = 44, R = 14, T = 18, Bm = 34;
    const lo = opt.min != null ? opt.min : Math.min(...pts.map((p) => p.v)), hi = opt.max != null ? opt.max : Math.max(...pts.map((p) => p.v));
    const span = hi - lo || 1, x = (i) => L + (pts.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1)), y = (v) => T + (H - T - Bm) * (1 - (v - lo) / span);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => { const v = lo + span * f; return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#e3e9ef"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end" font-size="11" fill="#6b7c8c">' + Math.round(v) + '</text>'; }).join('');
    const c = opt.color || '#0f5a85', path = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ');
    const step = Math.ceil(pts.length / 7), d = (t) => { const z = new Date(t); return z.getDate() + '/' + (z.getMonth() + 1); };
    const best = Math.max(...pts.map((p) => p.v));
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' + esc(opt.title || 'Biểu đồ điểm') + '" style="max-width:100%;height:auto;display:block">' + grid +
      '<path d="' + path + ' L' + x(pts.length - 1).toFixed(1) + ' ' + (H - Bm) + ' L' + x(0).toFixed(1) + ' ' + (H - Bm) + ' Z" fill="' + c + '" opacity=".08"/>' +
      '<path d="' + path + '" fill="none" stroke="' + c + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' +
      pts.map((p, i) => '<circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="' + (p.v === best ? 5 : 3.5) + '" fill="' + (p.v === best ? '#e8a317' : c) + '"><title>' + d(p.t) + ': ' + p.v + (opt.unit || '') + (p.label ? ' · ' + esc(p.label) : '') + '</title></circle>' +
        ((i === pts.length - 1 || p.v === best) ? '<text x="' + x(i) + '" y="' + (y(p.v) - 9) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#1d2b38">' + p.v + '</text>' : '') +
        (i % step === 0 || i === pts.length - 1 ? '<text x="' + x(i) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="11" fill="#6b7c8c">' + d(p.t) + '</text>' : '')).join('') + '</svg>';
  }

  /* ------------------------------ CSS ------------------------------ */
  const css = '.qp{display:block}.qp-top{display:flex;gap:14px;align-items:center}.qp-fire{flex:none;width:86px;text-align:center;border-radius:14px;padding:8px 4px;background:#f3f5f7;color:#8a97a3;font-size:1.3rem;line-height:1.1}.qp-fire.on{background:linear-gradient(160deg,#fff2d6,#ffe0b0);color:#b85c00}.qp-fire b{display:block;font-size:1.6rem}.qp-fire small{font-size:.7rem;display:block}' +
    '.qp-goal{flex:1;min-width:0}.qp-row{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:.95rem}.qp-muted{color:#6b7c8c;font-size:.82rem}.qp-bar{height:10px;border-radius:99px;background:#e8eef3;overflow:hidden;margin:6px 0}.qp-bar i{display:block;height:100%;background:linear-gradient(90deg,#12a05c,#7cd16b);border-radius:99px;transition:width .4s}' +
    '.qp-week{display:flex;gap:6px;align-items:flex-end;height:52px}.qp-week span{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:2px}.qp-week i{display:block;width:100%;max-width:22px;border-radius:5px 5px 2px 2px;background:#dfe6ec}.qp-week i.mid{background:#9ccbe6}.qp-week i.ok{background:#12a05c}.qp-week small{font-size:.66rem;color:#6b7c8c}' +
    '.qp-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.qp-rm{margin-top:8px;padding:10px;border:1px dashed #cfd9e2;border-radius:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}.qp-rm[hidden]{display:none}.qp-rm input{margin-left:6px;padding:6px;border-radius:8px;border:1px solid #cfd9e2;font:inherit}';
  try { const st = document.createElement('style'); st.textContent = css; (document.head || document.documentElement).appendChild(st); } catch (e) { /* bỏ qua */ }

  window.QP = { hit, today, goal, streak, bestStreak, mount, paint, remind, nudge, addWrong, right, review, dueList, book, remove, clearBook, chart, day, esc };
  document.addEventListener('DOMContentLoaded', () => { paint(); nudge(); });
})();
