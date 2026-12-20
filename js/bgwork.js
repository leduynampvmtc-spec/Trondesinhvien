/* bgwork.js — v2.7: cho việc nạp đề chạy tiếp trong khi người học làm việc khác.
 * - Khi đang nạp: giữ màn hình sáng (Wake Lock), hiện thanh nhỏ "⏳ Đang nạp…" ở cuối màn hình.
 * - Nút "📖 Học từ vựng trong lúc chờ": mở Sổ từ vựng ngay trong trang (khung phủ) — việc nạp đề vẫn chạy bên dưới.
 * - Bấm link sang trang khác khi đang nạp: link Từ vựng → mở khung phủ; trang khác → hỏi lại (rời trang sẽ dừng việc nạp).
 * Phần mềm: Lê Duy Nam — GV Trường CĐ Dầu khí */
(function (root) {
  'use strict';
  let busy = 0, label = '', lock = null, bar = null, ov = null;
  const css = '#bgbar{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:9998;background:#0b3a5b;color:#fff;border-radius:999px;padding:8px 10px 8px 14px;display:flex;gap:8px;align-items:center;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:calc(100vw - 20px);font-size:.9rem}' +
    '#bgbar .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}#bgbar button{border:0;border-radius:999px;padding:6px 10px;background:#ffd54f;color:#1a1a1a;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}' +
    '#bgov{position:fixed;inset:0;z-index:9999;background:#fff;display:flex;flex-direction:column}#bgov .h{display:flex;gap:8px;align-items:center;padding:8px 10px;background:#0b3a5b;color:#fff;font-size:.9rem}' +
    '#bgov .h button{border:0;border-radius:8px;padding:6px 10px;background:#fff;color:#0b3a5b;font:inherit;font-weight:600;cursor:pointer}#bgov .h .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#bgov iframe{flex:1;border:0;width:100%}';
  function ensureCss() { if (document.getElementById('bgcss')) return; const s = document.createElement('style'); s.id = 'bgcss'; s.textContent = css; document.head.appendChild(s); }
  async function wake(on) {
    try {
      if (on && !lock && navigator.wakeLock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      if (!on && lock) { await lock.release(); lock = null; }
    } catch (e) { lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (busy && document.visibilityState === 'visible') wake(true); });
  function paint() {
    ensureCss();
    if (!busy) { if (bar) { bar.remove(); bar = null; } const h = ov && ov.querySelector('.t'); if (h) h.textContent = '✓ Đã nạp xong — bấm Quay lại để xem'; return; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'bgbar';
      bar.innerHTML = '<span class="t"></span><button type="button">📖 Học từ vựng trong lúc chờ</button>';
      bar.querySelector('button').onclick = () => openVocab();
      document.body.appendChild(bar);
    }
    bar.querySelector('.t').textContent = '⏳ ' + (label || 'Đang nạp đề…');
    bar.style.display = ov ? 'none' : '';
    const h = ov && ov.querySelector('.t'); if (h) h.textContent = '⏳ ' + (label || 'Đang nạp đề…') + ' (vẫn chạy)';
  }
  function openVocab(url) {
    ensureCss(); if (ov) return;
    ov = document.createElement('div'); ov.id = 'bgov';
    ov.innerHTML = '<div class="h"><button type="button">✕ Quay lại</button><span class="t"></span></div><iframe src="' + (url || 'tuvung/index.html') + '" title="Sổ từ vựng"></iframe>';
    ov.querySelector('button').onclick = () => { ov.remove(); ov = null; paint(); };
    document.body.appendChild(ov); paint();
  }
  root.addEventListener('beforeunload', (e) => { if (busy) { e.preventDefault(); e.returnValue = 'Đang nạp đề — rời trang sẽ dừng việc nạp.'; return e.returnValue; } });
  document.addEventListener('click', (e) => {
    if (!busy) return;
    const a = e.target.closest && e.target.closest('a[href]'); if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const h = a.getAttribute('href') || ''; if (!h || h[0] === '#' || /^(javascript|blob|data):/i.test(h)) return;
    e.preventDefault();
    if (/tuvung\//.test(h)) { openVocab(h); return; }
    if (confirm('Đang nạp đề: ' + (label || '') + '\nRời trang bây giờ sẽ DỪNG việc nạp. Vẫn rời trang?\n\n(Mẹo: bấm “📖 Học từ vựng trong lúc chờ” để học mà không dừng việc nạp.)')) { busy = 0; location.href = a.href; }
  }, true);
  root.QuizBG = {
    start(t) { busy++; label = t || label; wake(true); paint(); },
    set(t) { label = t || label; paint(); },
    done() { busy = Math.max(0, busy - 1); if (!busy) { label = ''; wake(false); } paint(); },
    get busy() { return busy > 0; },
    openVocab
  };
})(window);
