// views.js — server-rendered HTML (Vietnamese UI, mobile-first).
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtVND(n) {
  return Number(n || 0).toLocaleString('vi-VN') + 'đ';
}

function fmtDate(d) {
  if (!d) return '';
  const dt = new Date(d);
  return dt.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
:root{--purple:#7c3aed;--purple2:#a855f7;--dark:#2e1065;--ink:#1e1b2e;--muted:#6b7280;--line:#e5e7eb;--bg:#f6f3fb;--green:#16a34a;--amber:#d97706;--red:#dc2626}
body{font-family:'Be Vietnam Pro',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:var(--bg);color:var(--ink);line-height:1.55}
a{color:var(--purple);text-decoration:none}
.container{max-width:960px;margin:0 auto;padding:0 16px}
header{background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20}
.nav{display:flex;align-items:center;gap:16px;height:56px}
.logo{font-weight:800;font-size:18px;color:var(--dark)}
.logo span{color:var(--purple)}
.nav-links{margin-left:auto;display:flex;gap:14px;align-items:center;font-size:14px}
.nav-links a{color:var(--ink)}
.btn{display:inline-block;background:linear-gradient(135deg,var(--purple),var(--purple2));color:#fff;border:none;border-radius:12px;padding:12px 20px;font-size:15px;font-weight:700;cursor:pointer;text-align:center}
.btn:hover{opacity:.92}
.btn.ghost{background:#fff;color:var(--purple);border:1.5px solid var(--purple)}
.btn.small{padding:8px 14px;font-size:13px;border-radius:9px}
.btn.block{width:100%}
.btn:disabled{opacity:.5;cursor:not-allowed}
.hero{background:linear-gradient(160deg,#ede9fe,#f5f3ff 55%,#fff);padding:36px 0 28px;text-align:center}
.hero h1{font-size:28px;line-height:1.3;color:var(--dark);margin-bottom:10px}
.hero p{color:var(--muted);max-width:560px;margin:0 auto 18px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:18px;margin:16px 0}
.card h2{font-size:18px;margin-bottom:12px}
.card h3{font-size:16px;margin:14px 0 8px}
label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px}
input,select,textarea{width:100%;border:1.5px solid var(--line);border-radius:10px;padding:11px 12px;font-size:15px;font-family:inherit;background:#fff}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--purple)}
.hint{font-size:13px;color:var(--muted);margin-top:6px}
.error{background:#fef2f2;border:1px solid #fecaca;color:var(--red);border-radius:10px;padding:10px 12px;font-size:14px;margin:12px 0}
.okmsg{background:#f0fdf4;border:1px solid #bbf7d0;color:var(--green);border-radius:10px;padding:10px 12px;font-size:14px;margin:12px 0}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:8px}
.step{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px;text-align:center}
.step .n{width:34px;height:34px;border-radius:50%;background:var(--purple);color:#fff;font-weight:800;display:inline-flex;align-items:center;justify-content:center;margin-bottom:8px}
.step p{font-size:14px;color:var(--muted)}
.deal{border:1px solid var(--line);border-radius:14px;padding:14px;margin:10px 0;display:flex;gap:12px;align-items:center}
.deal img{width:72px;height:72px;object-fit:cover;border-radius:10px;background:#eee}
.deal .t{font-weight:700}
.deal .p{font-size:13px;color:var(--muted)}
.wallet{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0}
.wbox{background:#fff;border:1.5px solid var(--line);border-radius:14px;padding:14px 10px;text-align:center}
.wbox .v{font-size:19px;font-weight:800;color:var(--dark)}
.wbox .l{font-size:12.5px;color:var(--muted);margin-top:2px}
.wbox.hot{border-color:var(--purple);background:#faf5ff}
.progress{height:10px;background:#ede9fe;border-radius:99px;overflow:hidden;margin:8px 0}
.progress i{display:block;height:100%;background:linear-gradient(90deg,var(--purple),var(--purple2))}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0}
.tabs a{padding:9px 14px;border-radius:99px;border:1.5px solid var(--line);background:#fff;font-size:14px;color:var(--ink)}
.tabs a.on{background:var(--purple);color:#fff;border-color:var(--purple)}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:9px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{color:var(--muted);font-size:12.5px;text-transform:uppercase}
.badge{display:inline-block;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:700}
.b-pending{background:#fef3c7;color:#92400e}
.b-holding{background:#dbeafe;color:#1e40af}
.b-available{background:#dcfce7;color:#166534}
.b-rejected{background:#fee2e2;color:#991b1b}
.b-paid{background:#dcfce7;color:#166534}
.tracker{display:flex;gap:0;margin:14px 0}
.tstep{flex:1;text-align:center;font-size:12.5px;color:var(--muted);position:relative;padding-top:26px}
.tstep::before{content:'';position:absolute;top:8px;left:50%;transform:translateX(-50%);width:16px;height:16px;border-radius:50%;background:#d1d5db;border:2px solid #fff;box-shadow:0 0 0 2px #d1d5db}
.tstep::after{content:'';position:absolute;top:15px;left:calc(-50% + 10px);right:calc(50% + 10px);height:2px;background:#d1d5db}
.tstep:first-child::after{display:none}
.tstep.done{color:var(--green);font-weight:700}
.tstep.done::before{background:var(--green);box-shadow:0 0 0 2px var(--green)}
.tstep.done::after{background:var(--green)}
.tstep.now{color:var(--purple);font-weight:700}
.tstep.now::before{background:var(--purple);box-shadow:0 0 0 2px var(--purple)}
.statgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}
.stat{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px;text-align:center}
.stat .v{font-size:20px;font-weight:800;color:var(--dark)}
.stat .l{font-size:12.5px;color:var(--muted)}
.avatar{width:44px;height:44px;border-radius:50%;object-fit:cover;background:#ede9fe}
.row{display:flex;gap:12px;align-items:center}
.muted{color:var(--muted);font-size:14px}
.mt{margin-top:12px}.mb{margin-bottom:12px}
footer{padding:28px 0 40px;color:var(--muted);font-size:13px;text-align:center}
.result-box{background:#faf5ff;border:1.5px solid #ddd6fe;border-radius:12px;padding:12px;margin-top:12px;word-break:break-all;font-size:14px}
@media(max-width:640px){
  .hero h1{font-size:23px}
  .steps{grid-template-columns:1fr}
  .wallet{grid-template-columns:repeat(2,1fr)}
  .statgrid{grid-template-columns:repeat(2,1fr)}
  table{font-size:13px}
}
`;

function layout({ title, user, body, settings }) {
  const nav = user
    ? `<a href="/tai-khoan">Tài khoản</a><a href="/dang-xuat">Đăng xuất</a>`
    : `<a href="/dang-nhap">Đăng nhập</a><a class="btn small" href="/dang-nhap" style="color:#fff">Đăng ký</a>`;
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="zalo-platform-site-verification" content="QyUx1kdH2oupfjuBzBTB8GEt_pdlmYrdCpSn" />
<title>${esc(title)} — Hoàn Tiền Shopee</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style></head>
<body>
<header><div class="container nav"><a class="logo" href="/">Hoàn Tiền <span>Shopee</span></a>
<div class="nav-links">${nav}</div></div></header>
${body}
<footer><div class="container">Hoàn Tiền Shopee — Mua sắm qua link hoàn tiền, nhận lại tiền thật vào ví.<br>Mua trên Shopee như thường, gửi mã đơn để nhận hoàn tiền.</div></footer>
</body></html>`;
}

function converterBox(settings) {
  return `<div class="card">
  <h2>Công cụ đổi link hoàn tiền</h2>
  <p class="muted">Dán link Shopee vào đây, nhận link hoàn tiền ngay.</p>
  <form id="convForm">
    <label for="shopeeLink">Link sản phẩm Shopee</label>
    <input id="shopeeLink" name="url" type="url" placeholder="https://shopee.vn/..." required>
    <div class="mt"><button class="btn block" type="submit">Đổi link</button></div>
  </form>
  <div id="convResult"></div>
  <p class="hint">Link sau khi đổi vẫn dẫn đúng sản phẩm bạn chọn, chỉ thêm mã hoàn tiền của shop. Mua xong bạn gửi mã đơn để nhận hoàn.</p>
</div>
<script>
document.getElementById('convForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const box = document.getElementById('convResult');
  const url = document.getElementById('shopeeLink').value.trim();
  box.innerHTML = '<p class="hint">Đang đổi link…</p>';
  try {
    const r = await fetch('/api/convert', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({url}) });
    const d = await r.json();
    if (!d.ok) { box.innerHTML = '<div class="error">' + d.error + '</div>'; return; }
    box.innerHTML = '<div class="result-box"><b>Link hoàn tiền của bạn:</b><br><a href="' + d.affiliate_url + '" target="_blank" rel="noopener">' + d.affiliate_url + '</a></div>'
      + '<div class="mt"><button class="btn block" type="button" onclick="navigator.clipboard.writeText(' + JSON.stringify(d.affiliate_url) + ').then(()=>{this.textContent='Đã chép link ✓'})">Chép link</button></div>'
      + '<div class="mt"><a class="btn ghost block" href="' + d.affiliate_url + '" target="_blank" rel="noopener">Mua ngay</a></div>';
  } catch (err) {
    box.innerHTML = '<div class="error">Không đổi được link lúc này, bạn thử lại sau nhé.</div>';
  }
});
</script>`;
}

function dealCard(d, user) {
  const rate = d.cashback_percent != null ? Number(d.cashback_percent) : null;
  return `<div class="deal">
  ${d.image_url ? `<img src="${esc(d.image_url)}" alt="">` : ''}
  <div style="flex:1"><div class="t">${esc(d.title)}</div>
  <div class="p">Hoàn ${rate != null ? rate + '%' : 'theo tỉ lệ mặc định'} giá trị đơn · ${d.clicks || 0} lượt bấm</div></div>
  <button class="btn small" onclick="dealClick(${d.id})">Lấy deal</button>
</div>`;
}

function homePage({ settings, deals, user }) {
  const rate = Number(settings.default_cashback_percent || 5);
  const hold = Number(settings.hold_days || 15);
  const minW = Number(settings.min_withdrawal || 20000);
  const dealsHtml = deals.length
    ? deals.map((d) => dealCard(d, user)).join('')
    : '<p class="muted">Chưa có deal nào được đăng…</p>';
  return layout({
    title: 'Trang chủ',
    user,
    settings,
    body: `<section class="hero"><div class="container">
  <h1>Mua Shopee, nhận lại tiền thật vào ví</h1>
  <p>Hoàn mặc định ${rate}% giá trị đơn (deal riêng có tỉ lệ riêng), tiền hoàn về ví sau ${hold} ngày giữ, rút về ngân hàng / MoMo / ZaloPay từ ${fmtVND(minW)}.</p>
  ${user ? `<a class="btn" href="/tai-khoan">Vào ví của bạn</a>` : `<a class="btn" href="/dang-nhap">Đăng ký nhận hoàn tiền</a>`}
  </div></section>
  <main class="container">
  ${converterBox(settings)}
  <div class="card"><h2>Cách nhận hoàn tiền — 3 bước</h2>
    <div class="steps">
      <div class="step"><div class="n">1</div><p><b>Đổi link hoặc chọn deal</b><br>Dán link Shopee hoặc bấm lấy deal bên dưới.</p></div>
      <div class="step"><div class="n">2</div><p><b>Mua trên Shopee như thường</b><br>Đặt hàng và thanh toán bình thường.</p></div>
      <div class="step"><div class="n">3</div><p><b>Gửi mã đơn, nhận tiền hoàn</b><br>Admin duyệt đơn, tiền về ví sau ${hold} ngày giữ.</p></div>
    </div>
  </div>
  <div class="card"><h2>Deal hoàn tiền hôm nay</h2>${dealsHtml}</div>
  </main>
  <script>
  async function dealClick(id){
    const r = await fetch('/api/track-click', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({deal_id:id}) });
    const d = await r.json();
    if (d.ok && d.affiliate_url) window.open(d.affiliate_url, '_blank');
  }
  </script>`,
  });
}

function authPage({ settings, tab = 'zalo', error = '', msg = '' }) {
  const zaloReady = settings.zalo_oauth_ready;
  const tabs = [
    ['zalo', 'Bằng Zalo'],
    ['register', 'Đăng ký'],
    ['login', 'Đăng nhập'],
  ];
  const tabsHtml = tabs
    .map(([k, label]) => `<a href="/dang-nhap?tab=${k}" class="${tab === k ? 'on' : ''}">${label}</a>`)
    .join('');
  let body = '';
  if (tab === 'zalo') {
    body = `<p class="muted">Đăng nhập bằng tài khoản Zalo của bạn. Web chỉ lấy tên và ảnh đại diện từ Zalo, không cần mật khẩu.</p>
    ${zaloReady
      ? `<div class="mt"><a class="btn block" href="/auth/zalo">Đăng nhập bằng Zalo</a></div>`
      : `<div class="error">Đăng nhập bằng Zalo chưa được bật. Quản trị viên cần nhập App Secret trong mục Cài đặt.</div>`}
    <p class="hint mt">Đã có tài khoản Zalo kiểu cũ? <a href="#" onclick="document.getElementById('legacy').style.display='block';return false;">Nhập tên + số điện thoại</a></p>
    <form id="legacy" style="display:none" onsubmit="return legacyLogin(event)">
      <label>Tên hiển thị trên Zalo</label>
      <input id="lgName" required placeholder="Ví dụ: Nguyễn Tấn Thành">
      <label>Số điện thoại đăng ký Zalo</label>
      <input id="lgPhone" required inputmode="tel" placeholder="Ví dụ: 0908218061">
      <div class="mt"><button class="btn block" type="submit">Đăng nhập</button></div>
      <p class="hint">Cách này chỉ dùng cho tài khoản đã tạo trước đây, không xác minh với Zalo.</p>
    </form>`;
  } else if (tab === 'register') {
    body = `<form onsubmit="return doRegister(event)">
      <label>Tên của bạn</label>
      <input id="rgName" required placeholder="Ví dụ: Nguyễn Tấn Thành">
      <label>Số điện thoại</label>
      <input id="rgPhone" required inputmode="tel" placeholder="Ví dụ: 0908218061">
      <label>Mật khẩu (tối thiểu 6 ký tự)</label>
      <input id="rgPass" type="password" required minlength="6" placeholder="••••••">
      <div class="mt"><button class="btn block" type="submit">Đăng ký</button></div>
      <p class="hint">Tài khoản đầu tiên đăng ký trên web sẽ là tài khoản quản trị.</p>
    </form>`;
  } else {
    body = `<form onsubmit="return doLogin(event)">
      <label>Số điện thoại</label>
      <input id="liPhone" required inputmode="tel" placeholder="Số điện thoại đã đăng ký">
      <label>Mật khẩu</label>
      <input id="liPass" type="password" required placeholder="••••••">
      <div class="mt"><button class="btn block" type="submit">Đăng nhập</button></div>
    </form>`;
  }
  return layout({
    title: 'Đăng nhập',
    user: null,
    settings,
    body: `<main class="container" style="max-width:520px">
  <div class="card"><h2>Đăng nhập / Đăng ký</h2>
  <div class="tabs">${tabsHtml}</div>
  ${error ? `<div class="error">${esc(error)}</div>` : ''}
  ${msg ? `<div class="okmsg">${esc(msg)}</div>` : ''}
  <div id="authErr"></div>
  ${body}
  </div></main>
  <script>
  function showErr(m){ document.getElementById('authErr').innerHTML = '<div class="error">'+m+'</div>'; }
  async function postJson(url, data){
    const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(data) });
    return r.json();
  }
  async function doRegister(e){ e.preventDefault();
    const d = await postJson('/api/register', { name: document.getElementById('rgName').value, phone: document.getElementById('rgPhone').value, password: document.getElementById('rgPass').value });
    if (!d.ok) return showErr(d.error);
    location.href = '/tai-khoan';
  }
  async function doLogin(e){ e.preventDefault();
    const d = await postJson('/api/login', { phone: document.getElementById('liPhone').value, password: document.getElementById('liPass').value });
    if (!d.ok) return showErr(d.error);
    location.href = '/tai-khoan';
  }
  async function legacyLogin(e){ e.preventDefault();
    const d = await postJson('/api/zalo-legacy', { name: document.getElementById('lgName').value, phone: document.getElementById('lgPhone').value });
    if (!d.ok) return showErr(d.error);
    location.href = '/tai-khoan';
  }
  </script>`,
  });
}

module.exports = { layout, homePage, authPage, converterBox, dealCard, esc, fmtVND, fmtDate, CSS };

// ---- Account page (member dashboard) ----

function walletStrip(wallet, settings) {
  const minW = Number(settings.min_withdrawal || 20000);
  const hold = Number(settings.hold_days || 15);
  const pct = Math.min(100, Math.round((wallet.available / Math.max(1, minW)) * 100));
  const need = Math.max(0, minW - wallet.available);
  return `<div class="card"><h2>Hoa hồng của bạn</h2>
  <div class="wallet">
    <div class="wbox"><div class="v">${fmtVND(wallet.pending)}</div><div class="l">Chờ xác nhận</div></div>
    <div class="wbox hot"><div class="v">${fmtVND(wallet.available)}</div><div class="l">Khả dụng</div></div>
    <div class="wbox"><div class="v">${fmtVND(wallet.awaiting_withdrawal)}</div><div class="l">Đang chờ rút</div></div>
    <div class="wbox"><div class="v">${fmtVND(wallet.withdrawn)}</div><div class="l">Đã nhận</div></div>
  </div>
  <div class="progress"><i style="width:${pct}%"></i></div>
  <p class="muted">${need > 0
    ? `Tích luỹ thêm ${fmtVND(need)} nữa để đủ điều kiện rút tiền (tối thiểu ${fmtVND(minW)}).`
    : `Bạn đã đủ điều kiện rút tiền (tối thiểu ${fmtVND(minW)}).`}
  Đang giữ: ${fmtVND(wallet.holding)} (tiền hoàn được giữ ${hold} ngày sau khi duyệt rồi mới khả dụng) · Tổng hoa hồng đã duyệt: ${fmtVND(wallet.holding + wallet.available + wallet.awaiting_withdrawal + wallet.withdrawn)}</p>
  </div>`;
}

function orderSteps(order) {
  // 4 steps: Đã gửi đơn → Chờ duyệt → Đang giữ → Khả dụng
  const stage =
    order.status === 'rejected' ? -1
    : order.status === 'pending' ? 1
    : order.status === 'holding' ? 2
    : 3;
  if (order.status === 'rejected') {
    return `<p class="muted">Đơn này đã bị từ chối${order.reject_reason ? ': ' + esc(order.reject_reason) : ''}.</p>`;
  }
  const steps = ['Đã gửi đơn', 'Chờ duyệt', 'Đang giữ', 'Khả dụng'];
  return `<div class="tracker">${steps
    .map((s, i) => {
      const cls = i < stage ? 'done' : i === stage ? 'now' : '';
      return `<div class="tstep ${cls}">${s}</div>`;
    })
    .join('')}</div>
  <p class="muted">Gửi lúc ${fmtDate(order.created_at)}${order.available_at ? ` · Khả dụng dự kiến ${fmtDate(order.available_at)}` : ''}</p>`;
}

function accountPage({ user, settings, wallet, tab, orders, withdrawals, deals, admin }) {
  const tabs = [
    ['deal', 'Deal & đổi link'],
    ['don', 'Đơn của tôi'],
    ['rut', 'Rút tiền'],
    ['taikhoan', 'Tài khoản'],
  ];
  if (user.is_admin) tabs.push(['quantri', 'Quản trị']);
  const tabsHtml = tabs
    .map(([k, label]) => `<a href="/tai-khoan?tab=${k}" class="${tab === k ? 'on' : ''}">${label}</a>`)
    .join('');

  let section = '';
  if (tab === 'don') {
    const rate = Number(settings.default_cashback_percent || 5);
    const dealOptions = deals
      .map((d) => `<option value="${d.id}">${esc(d.title)} — hoàn ${d.cashback_percent != null ? Number(d.cashback_percent) : rate}%</option>`)
      .join('');
    const ordersHtml = orders.length
      ? orders.map((o) => `<div class="card" style="margin:10px 0">
          <div class="row"><b>Mã đơn ${esc(o.order_code)}</b><span class="badge b-${o.status === 'pending' ? 'pending' : o.status === 'holding' ? 'holding' : o.status === 'available' ? 'available' : 'rejected'}">${o.status === 'pending' ? 'Chờ duyệt' : o.status === 'holding' ? 'Đang giữ' : o.status === 'available' ? 'Khả dụng' : 'Đã từ chối'}</span>
          <span style="margin-left:auto"><b>${fmtVND(o.cashback)}</b></span></div>
          <p class="muted">Tổng tiền ${fmtVND(o.total)}${o.deal_title ? ` · Deal: ${esc(o.deal_title)}` : ''}</p>
          ${orderSteps(o)}
        </div>`).join('')
      : '<p class="muted">Bạn chưa gửi đơn nào.</p>';
    const videoUrl = settings.tutorial_video_url || '';
    section = `<div class="card"><h2>Gửi mã đơn hàng nhận hoàn tiền</h2>
      <form onsubmit="return submitOrder(event)">
        <label>Mã đơn hàng Shopee</label>
        <input id="odCode" required placeholder="Ví dụ: 261202RG9MMCP1">
        <label>Tổng tiền đơn (đ)</label>
        <input id="odTotal" required type="number" min="1000" step="1000" placeholder="Ví dụ: 500000">
        <label>Deal áp dụng (nếu có)</label>
        <select id="odDeal"><option value="">— Mua bằng link đổi / không dùng deal —</option>${dealOptions}</select>
        <p class="hint" id="odEstimate"></p>
        <div class="mt"><button class="btn block" type="submit">Gửi mã đơn</button></div>
      </form>
      <div id="odErr"></div>
      <p class="hint">Tiền hoàn dự kiến = tổng tiền × tỉ lệ hoàn của deal (hoặc ${rate}% mặc định). Admin sẽ đối chiếu với báo cáo affiliate Shopee rồi duyệt đơn.</p>
    </div>
    <div class="card"><h2>Đơn hàng của bạn</h2>
      <p class="muted">Đơn hàng của bạn sẽ hiển thị tại đây. Khi có đơn hoàn thành, Admin sẽ chủ động nhắn tin cho bạn để xem hoa hồng nhé.</p>
      <div class="mt">${videoUrl
        ? `<a class="btn block" href="${esc(videoUrl)}" target="_blank" rel="noopener">Xem video hướng dẫn đặt hàng nhận hoa hồng</a>`
        : `<button class="btn block" type="button" onclick="alert('Video hướng dẫn đang được cập nhật.')">Xem video hướng dẫn đặt hàng nhận hoa hồng</button>`}
      </div>
      <div class="mt">${ordersHtml}</div>
    </div>
    <script>
    function estCashback(){
      const total = Number(document.getElementById('odTotal').value || 0);
      const sel = document.getElementById('odDeal');
      const txt = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '';
      const m = txt.match(/hoàn ([0-9.]+)%/);
      const rate = m ? Number(m[1]) : ${rate};
      document.getElementById('odEstimate').textContent = total > 0 ? 'Tiền hoàn dự kiến: ' + Math.round(total * rate / 100).toLocaleString('vi-VN') + 'đ (' + rate + '%)' : '';
    }
    document.getElementById('odTotal').addEventListener('input', estCashback);
    document.getElementById('odDeal').addEventListener('change', estCashback);
    async function submitOrder(e){ e.preventDefault();
      const r = await fetch('/api/orders', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ order_code: document.getElementById('odCode').value, total: document.getElementById('odTotal').value, deal_id: document.getElementById('odDeal').value || null }) });
      const d = await r.json();
      if (!d.ok) { document.getElementById('odErr').innerHTML = '<div class="error">'+d.error+'</div>'; return false; }
      location.reload();
    }
    </script>`;
  } else if (tab === 'rut') {
    const wdHtml = withdrawals.length
      ? `<table><tr><th>Ngày</th><th>Số tiền</th><th>Nhận qua</th><th>Trạng thái</th></tr>${withdrawals.map((w) => `<tr><td>${fmtDate(w.created_at)}</td><td>${fmtVND(w.amount)}</td><td>${w.method === 'bank' ? 'Ngân hàng' : w.method === 'momo' ? 'MoMo' : 'ZaloPay'}<br><span class="muted">${esc(w.account_name)} — ${esc(w.account_number)}${w.bank_name ? ' (' + esc(w.bank_name) + ')' : ''}</span></td><td><span class="badge b-${w.status === 'paid' ? 'paid' : w.status === 'rejected' ? 'rejected' : 'pending'}">${w.status === 'paid' ? 'Đã chuyển' : w.status === 'rejected' ? 'Đã từ chối' : 'Đang chờ'}</span>${w.note ? `<br><span class="muted">${esc(w.note)}</span>` : ''}</td></tr>`).join('')}</table>`
      : '<p class="muted">Bạn chưa có yêu cầu rút tiền nào.</p>';
    section = `<div class="card"><h2>Rút tiền về tài khoản</h2>
      <p class="muted">Số dư khả dụng: <b>${fmtVND(wallet.available)}</b> · Rút tối thiểu ${fmtVND(Number(settings.min_withdrawal || 20000))}</p>
      <form onsubmit="return requestWithdrawal(event)">
        <label>Số tiền muốn rút (đ)</label>
        <input id="wdAmount" required type="number" min="${Number(settings.min_withdrawal || 20000)}" step="1000" placeholder="Ví dụ: 50000">
        <label>Nhận qua</label>
        <select id="wdMethod" onchange="document.getElementById('bankRow').style.display = this.value==='bank' ? 'block':'none'">
          <option value="bank">Chuyển khoản ngân hàng</option>
          <option value="momo">Ví MoMo</option>
          <option value="zalopay">Ví ZaloPay</option>
        </select>
        <label>Tên chủ tài khoản / ví</label>
        <input id="wdName" required placeholder="Tên người nhận tiền">
        <label>Số tài khoản hoặc SĐT ví</label>
        <input id="wdNumber" required placeholder="Số tài khoản ngân hàng hoặc SĐT ví">
        <div id="bankRow"><label>Tên ngân hàng</label><input id="wdBank" placeholder="Ví dụ: Vietcombank"></div>
        <div class="mt"><button class="btn block" type="submit">Gửi yêu cầu rút tiền</button></div>
      </form>
      <div id="wdErr"></div>
    </div>
    <div class="card"><h2>Lịch sử rút tiền</h2>${wdHtml}</div>
    <script>
    async function requestWithdrawal(e){ e.preventDefault();
      const r = await fetch('/api/withdrawals', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ amount: document.getElementById('wdAmount').value, method: document.getElementById('wdMethod').value, account_name: document.getElementById('wdName').value, account_number: document.getElementById('wdNumber').value, bank_name: document.getElementById('wdBank').value }) });
      const d = await r.json();
      if (!d.ok) { document.getElementById('wdErr').innerHTML = '<div class="error">'+d.error+'</div>'; return false; }
      location.reload();
    }
    </script>`;
  } else if (tab === 'taikhoan') {
    section = `<div class="card"><h2>Tài khoản của bạn</h2>
      <div class="row">${user.avatar_url ? `<img class="avatar" src="${esc(user.avatar_url)}" alt="">` : ''}<div><b>${esc(user.name)}</b><br><span class="muted">${user.phone ? esc(user.phone) : 'Chưa có số điện thoại'}${user.is_admin ? ' · Quản trị viên' : ''}</span></div></div>
      <form onsubmit="return updateProfile(event)">
        <label>Tên hiển thị</label>
        <input id="pfName" value="${esc(user.name)}" required>
        <label>Số điện thoại liên hệ (để nhận tiền hoàn)</label>
        <input id="pfPhone" value="${esc(user.phone || '')}" inputmode="tel" placeholder="Số điện thoại của bạn">
        <p class="hint">Đăng nhập bằng Zalo không chia sẻ số điện thoại, nên bạn tự thêm số liên hệ ở đây để admin chuyển tiền hoàn.</p>
        <div class="mt"><button class="btn" type="submit">Lưu thay đổi</button></div>
      </form>
      <div id="pfErr"></div>
      <h3>Đổi mật khẩu</h3>
      <form onsubmit="return changePassword(event)">
        <label>Mật khẩu hiện tại</label>
        <input id="cpOld" type="password" required>
        <label>Mật khẩu mới (tối thiểu 6 ký tự)</label>
        <input id="cpNew" type="password" required minlength="6">
        <div class="mt"><button class="btn ghost" type="submit">Đổi mật khẩu</button></div>
      </form>
      <div id="cpErr"></div>
    </div>
    <script>
    async function updateProfile(e){ e.preventDefault();
      const r = await fetch('/api/profile', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ name: document.getElementById('pfName').value, phone: document.getElementById('pfPhone').value }) });
      const d = await r.json();
      document.getElementById('pfErr').innerHTML = d.ok ? '<div class="okmsg">Đã lưu.</div>' : '<div class="error">'+d.error+'</div>';
      return false;
    }
    async function changePassword(e){ e.preventDefault();
      const r = await fetch('/api/change-password', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ current: document.getElementById('cpOld').value, next: document.getElementById('cpNew').value }) });
      const d = await r.json();
      document.getElementById('cpErr').innerHTML = d.ok ? '<div class="okmsg">Đã đổi mật khẩu.</div>' : '<div class="error">'+d.error+'</div>';
      return false;
    }
    </script>`;
  } else if (tab === 'quantri' && user.is_admin) {
    section = adminPage(admin, settings);
  } else {
    // Default tab: deals + converter
    section = converterBox(settings) + `<div class="card"><h2>Deal hoàn tiền hôm nay</h2>
      ${deals.length ? deals.map((d) => dealCard(d, user)).join('') : '<p class="muted">Chưa có deal nào được đăng…</p>'}
    </div>
    <script>
    async function dealClick(id){
      const r = await fetch('/api/track-click', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({deal_id:id}) });
      const d = await r.json();
      if (d.ok && d.affiliate_url) window.open(d.affiliate_url, '_blank');
    }
    </script>`;
  }

  return layout({
    title: 'Tài khoản',
    user,
    settings,
    body: `<main class="container">
    <div class="card"><div class="row">${user.avatar_url ? `<img class="avatar" src="${esc(user.avatar_url)}" alt="">` : ''}<div><b>Xin chào ${esc(user.name)}</b><br><span class="muted">${user.phone ? esc(user.phone) : 'Chưa có số điện thoại'}</span></div></div></div>
    ${walletStrip(wallet, settings)}
    <div class="tabs">${tabsHtml}</div>
    ${section}
    </main>`,
  });
}

// ---- Admin panel ----
function adminPage(admin, settings) {
  const s = admin.stats;
  const orderRows = admin.orders.map((o) => `<tr>
    <td>${fmtDate(o.created_at)}<br><span class="muted">${esc(o.user_name || '')} · ${esc(o.user_phone || '')}</span></td>
    <td>${esc(o.order_code)}<br><span class="muted">Tổng ${fmtVND(o.total)}</span></td>
    <td>${fmtVND(o.cashback)}</td>
    <td><span class="badge b-${o.status === 'pending' ? 'pending' : o.status === 'holding' ? 'holding' : o.status === 'available' ? 'available' : 'rejected'}">${o.status === 'pending' ? 'Chờ duyệt' : o.status === 'holding' ? 'Đang giữ' : o.status === 'available' ? 'Khả dụng' : 'Đã từ chối'}</span>${o.reject_reason ? `<br><span class="muted">${esc(o.reject_reason)}</span>` : ''}</td>
    <td>${o.status === 'pending' ? `<button class="btn small" onclick="decideOrder(${o.id}, true)">Duyệt đơn</button> <button class="btn small ghost" onclick="decideOrder(${o.id}, false)">Từ chối</button>` : ''}</td>
  </tr>`).join('');
  const wdRows = admin.withdrawals.map((w) => `<tr>
    <td>${fmtDate(w.created_at)}<br><span class="muted">${esc(w.user_name || '')} · ${esc(w.user_phone || '')}</span></td>
    <td>${fmtVND(w.amount)}</td>
    <td>${w.method === 'bank' ? 'Ngân hàng' : w.method === 'momo' ? 'MoMo' : 'ZaloPay'}<br><span class="muted">${esc(w.account_name)} — ${esc(w.account_number)}${w.bank_name ? ' (' + esc(w.bank_name) + ')' : ''}</span></td>
    <td><span class="badge b-${w.status === 'paid' ? 'paid' : w.status === 'rejected' ? 'rejected' : 'pending'}">${w.status === 'paid' ? 'Đã chuyển' : w.status === 'rejected' ? 'Đã từ chối' : 'Đang chờ'}</span>${w.note ? `<br><span class="muted">${esc(w.note)}</span>` : ''}</td>
    <td>${w.status === 'pending' ? `<button class="btn small" onclick="decideWithdrawal(${w.id}, true)">Đã chuyển tiền</button> <button class="btn small ghost" onclick="decideWithdrawal(${w.id}, false)">Từ chối</button>` : ''}</td>
  </tr>`).join('');
  const dealRows = admin.deals.map((d) => `<tr>
    <td>${esc(d.title)}<br><span class="muted">${esc(d.shopee_url)}</span></td>
    <td>${d.cashback_percent != null ? Number(d.cashback_percent) + '%' : 'Mặc định'}</td>
    <td>${d.clicks || 0}</td>
    <td>${d.active ? 'Đang hiện' : 'Đã ẩn'}</td>
    <td><button class="btn small ghost" onclick="deleteDeal(${d.id})">Xóa</button></td>
  </tr>`).join('');
  const userRows = admin.users.map((u) => `<tr>
    <td>${u.avatar_url ? `<img class="avatar" style="width:28px;height:28px" src="${esc(u.avatar_url)}" alt="">` : ''} ${esc(u.name)}${u.is_admin ? ' (admin)' : ''}</td>
    <td>${esc(u.phone || '—')}</td>
    <td>${fmtVND(u.pending + u.holding + u.matured)}</td>
    <td>${u.is_active ? 'Đang mở' : 'Đã khóa'}</td>
    <td>${!u.is_admin ? `<button class="btn small ghost" onclick="setUserActive(${u.id}, ${u.is_active ? 'false' : 'true'})">${u.is_active ? 'Khóa' : 'Mở khóa'}</button>` : ''}</td>
  </tr>`).join('');

  const callbackUrl = admin.callback_url || '';
  return `
  <div class="statgrid">
    <div class="stat"><div class="v">${s.member_count}</div><div class="l">Thành viên</div></div>
    <div class="stat"><div class="v">${s.pending_orders}</div><div class="l">Đơn chờ duyệt</div></div>
    <div class="stat"><div class="v">${s.total_clicks}</div><div class="l">Lượt bấm link deal</div></div>
    <div class="stat"><div class="v">${fmtVND(s.pending_withdrawals)}</div><div class="l">Chờ rút</div></div>
    <div class="stat"><div class="v">${fmtVND(s.total_approved)}</div><div class="l">Tổng hoàn đã duyệt</div></div>
    <div class="stat"><div class="v">${fmtVND(s.total_paid)}</div><div class="l">Tổng đã trả khách</div></div>
  </div>
  <div class="card"><h2>Đơn hoàn tiền</h2>
    <div class="tabs">
      <a href="/tai-khoan?tab=quantri&ofilter=pending" class="${admin.ofilter === 'pending' ? 'on' : ''}">Chờ duyệt</a>
      <a href="/tai-khoan?tab=quantri&ofilter=approved" class="${admin.ofilter === 'approved' ? 'on' : ''}">Đã duyệt</a>
      <a href="/tai-khoan?tab=quantri&ofilter=rejected" class="${admin.ofilter === 'rejected' ? 'on' : ''}">Đã từ chối</a>
      <a href="/tai-khoan?tab=quantri&ofilter=all" class="${admin.ofilter === 'all' ? 'on' : ''}">Tất cả</a>
    </div>
    ${admin.orders.length ? `<table><tr><th>Ngày / Khách</th><th>Mã đơn</th><th>Hoàn</th><th>Trạng thái</th><th></th></tr>${orderRows}</table>` : '<p class="muted">Chưa có đơn nào.</p>'}
  </div>
  <div class="card"><h2>Yêu cầu rút tiền</h2>
    ${admin.withdrawals.length ? `<table><tr><th>Ngày / Khách</th><th>Số tiền</th><th>Nhận qua</th><th>Trạng thái</th><th></th></tr>${wdRows}</table>` : '<p class="muted">Chưa có yêu cầu rút tiền nào.</p>'}
  </div>
  <div class="card"><h2>Quản lý deal</h2>
    <form onsubmit="return saveDeal(event)">
      <label>Tiêu đề deal</label>
      <input id="dlTitle" required placeholder="Ví dụ: Áo thun nam cotton 99K">
      <label>Link Shopee của sản phẩm</label>
      <input id="dlUrl" required type="url" placeholder="https://shopee.vn/...">
      <label>Link ảnh (không bắt buộc)</label>
      <input id="dlImg" type="url" placeholder="https://...">
      <label>Tỉ lệ hoàn riêng % (để trống = tỉ lệ mặc định)</label>
      <input id="dlRate" type="number" min="0" max="50" step="0.5" placeholder="Ví dụ: 10">
      <p class="hint">Link affiliate để trống sẽ tự sinh từ link Shopee và mã affiliate của bạn.</p>
      <div class="mt"><button class="btn" type="submit">Thêm deal</button></div>
    </form>
    <div id="dlErr"></div>
    ${admin.deals.length ? `<table><tr><th>Deal</th><th>Hoàn</th><th>Bấm</th><th>Hiển thị</th><th></th></tr>${dealRows}</table>` : '<p class="muted">Chưa có deal nào.</p>'}
  </div>
  <div class="card"><h2>Thành viên</h2>
    ${admin.users.length ? `<table><tr><th>Thành viên</th><th>SĐT</th><th>Tổng hoàn</th><th>Trạng thái</th><th></th></tr>${userRows}</table>` : '<p class="muted">Chưa có thành viên nào.</p>'}
  </div>
  <div class="card"><h2>Cài đặt</h2>
    <form onsubmit="return saveSettings(event)">
      <label>Tỉ lệ hoàn mặc định (%)</label>
      <input id="stRate" type="number" min="0" max="50" step="0.5" value="${esc(settings.default_cashback_percent || 5)}">
      <label>Số tiền rút tối thiểu (đ)</label>
      <input id="stMin" type="number" min="1000" step="1000" value="${esc(settings.min_withdrawal || 20000)}">
      <label>Số ngày giữ tiền hoàn sau khi duyệt</label>
      <input id="stHold" type="number" min="0" max="60" value="${esc(settings.hold_days || 15)}">
      <label>Mã affiliate Shopee</label>
      <input id="stAff" value="${esc(settings.affiliate_id || '')}">
      <label>Tự động duyệt đơn sau số ngày chờ</label>
      <div class="row"><input id="stAutoOn" type="checkbox" style="width:auto" ${settings.auto_approve_enabled === 'true' ? 'checked' : ''}> <span>Bật tự động duyệt</span>
      <input id="stAutoDays" type="number" min="1" max="30" value="${esc(settings.auto_approve_days || 7)}" style="width:90px"> <span>ngày</span></div>
      <label>Link video hướng dẫn đặt hàng</label>
      <input id="stVideo" type="url" value="${esc(settings.tutorial_video_url || '')}" placeholder="https://youtube.com/...">
      <h3>Đăng nhập bằng Zalo (OAuth) — ứng dụng Hoàn Tiền Mua Sắm Online</h3>
      <label>App ID</label>
      <input id="stZaloId" value="${esc(settings.zalo_app_id || '')}">
      <label>App Secret</label>
      <input id="stZaloSecret" type="password" placeholder="${settings.zalo_secret_set ? '•••••••• (đã lưu — để trống nếu không đổi)' : 'Dán App Secret từ developers.zalo.me'}">
      <p class="hint">${settings.zalo_secret_set ? 'App Secret đã được lưu — đăng nhập Zalo đang bật.' : 'Chưa có App Secret — đăng nhập Zalo chưa bật.'}</p>
      <label>Callback URL (đăng ký địa chỉ này trong app Zalo, mục "Đăng nhập bằng Zalo")</label>
      <div class="row"><input id="cbUrl" readonly value="${esc(callbackUrl)}" style="flex:1"><button class="btn small" type="button" onclick="navigator.clipboard.writeText(document.getElementById('cbUrl').value).then(()=>{this.textContent='Đã chép ✓'})">Chép</button></div>
      <div class="mt"><button class="btn" type="submit">Lưu cài đặt</button></div>
    </form>
    <div id="stErr"></div>
  </div>
  <script>
  async function postJson(url, data){
    const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(data) });
    return r.json();
  }
  async function decideOrder(id, approve){
    const reason = approve ? '' : (prompt('Lý do từ chối đơn này:') || '');
    if (!approve && reason === null) return;
    const d = await postJson('/api/admin/decide-order', { id, approve, reason });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function decideWithdrawal(id, paid){
    const note = paid ? '' : (prompt('Ghi chú khi từ chối:') || '');
    const d = await postJson('/api/admin/decide-withdrawal', { id, paid, note });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function saveDeal(e){ e.preventDefault();
    const d = await postJson('/api/admin/deals', { title: document.getElementById('dlTitle').value, shopee_url: document.getElementById('dlUrl').value, image_url: document.getElementById('dlImg').value, cashback_percent: document.getElementById('dlRate').value || null });
    if (!d.ok) { document.getElementById('dlErr').innerHTML = '<div class="error">'+d.error+'</div>'; return false; }
    location.reload();
  }
  async function deleteDeal(id){
    if (!confirm('Xóa deal này?')) return;
    const d = await postJson('/api/admin/delete-deal', { id });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function setUserActive(id, active){
    const d = await postJson('/api/admin/set-user-active', { id, active });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function saveSettings(e){ e.preventDefault();
    const d = await postJson('/api/admin/settings', {
      default_cashback_percent: document.getElementById('stRate').value,
      min_withdrawal: document.getElementById('stMin').value,
      hold_days: document.getElementById('stHold').value,
      affiliate_id: document.getElementById('stAff').value,
      auto_approve_enabled: document.getElementById('stAutoOn').checked ? 'true' : 'false',
      auto_approve_days: document.getElementById('stAutoDays').value,
      tutorial_video_url: document.getElementById('stVideo').value,
      zalo_app_id: document.getElementById('stZaloId').value,
      zalo_app_secret: document.getElementById('stZaloSecret').value
    });
    document.getElementById('stErr').innerHTML = d.ok ? '<div class="okmsg">Đã lưu cài đặt.</div>' : '<div class="error">'+d.error+'</div>';
    return false;
  }
  </script>`;
}

module.exports.accountPage = accountPage;
module.exports.walletStrip = walletStrip;
module.exports.orderSteps = orderSteps;
