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
  return dt.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Saigon' });
}

// Commission factor from settings: (1 - tax) x (1 - fee) x customer_share.
// Defaults (10% tax, 5% fee, 80% share) give 0.684.
function commissionFactor(settings) {
  const share = Number(settings.customer_share ?? 80) / 100;
  const tax = Number(settings.tax_rate ?? 10) / 100;
  const fee = Number(settings.fee_rate ?? 5) / 100;
  const f = (1 - tax) * (1 - fee) * share;
  return Number.isFinite(f) && f > 0 ? f : 0.684;
}

// Order status -> [Vietnamese label, badge class]
function orderStatusLabel(o) {
  switch (o.status) {
    case 'pending': return ['Chờ xác nhận', 'pending'];
    case 'holding': return ['Đang giữ', 'holding'];
    case 'available': return ['Khả dụng', 'available'];
    case 'withdrawing': return ['Đang chờ rút', 'withdrawing'];
    case 'withdrawn': return ['Đã rút', 'withdrawn'];
    case 'cancelled':
    case 'rejected': return ['Đã huỷ', 'cancelled'];
    default: return [o.status, 'pending'];
  }
}

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
:root{--purple:#6d28d9;--purple2:#8b5cf6;--deep:#4c1d95;--deepest:#3b0764;--dark:#2e1065;--ink:#17112e;--muted:#5f5a72;--line:#e5e7eb;--bg:#c4b5fd;--gold:#f59e0b;--gold2:#fbbf24;--gold-deep:#b45309;--green:#16a34a;--amber:#d97706;--red:#dc2626}
body{font-family:'Be Vietnam Pro',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:radial-gradient(circle at 8% 12%,rgba(251,191,36,.55) 0 90px,transparent 91px),radial-gradient(circle at 92% 18%,rgba(255,255,255,.65) 0 120px,transparent 121px),radial-gradient(circle at 85% 78%,rgba(139,92,246,.45) 0 150px,transparent 151px),radial-gradient(circle at 12% 88%,rgba(244,114,182,.35) 0 110px,transparent 111px),linear-gradient(180deg,#e9d5ff 0%,#c4b5fd 55%,#a78bfa 100%);background-attachment:fixed;color:var(--ink);line-height:1.55}
a{color:var(--purple);text-decoration:none}
.container{max-width:960px;margin:0 auto;padding:0 16px}
.app{display:block;min-height:100vh}
.sidebar{width:min(84vw,320px);background:#fff;border-right:1px solid var(--line);position:fixed;left:0;top:0;height:100dvh;transform:translateX(-105%);transition:transform .25s ease;display:flex;flex-direction:column;padding:18px 14px;z-index:60;box-shadow:4px 0 24px rgba(46,16,101,.10);overflow-y:auto}
.sidebar.open{transform:translateX(0)}
.logo{font-weight:800;font-size:17px;color:var(--dark);line-height:1.25;display:flex;align-items:center;gap:8px}
.logo svg{flex-shrink:0}
.logo span{color:var(--purple)}
.snav{display:flex;flex-direction:column;gap:2px;margin-top:18px}
.snav a{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:10px;color:var(--ink);font-size:14.5px;font-weight:600}
.snav a:hover{background:#f3e8ff}
.snav a.on{background:linear-gradient(135deg,var(--purple),var(--purple2));color:#fff;box-shadow:0 4px 14px rgba(109,40,217,.35)}
.side-foot{margin-top:auto;padding-top:14px;border-top:1px solid var(--line)}
.menu-btn{display:flex;align-items:center;gap:10px;width:100%;position:sticky;top:0;z-index:40;background:#fff;border:none;border-bottom:1px solid var(--line);padding:12px 16px;font:inherit;font-weight:800;color:var(--dark);cursor:pointer;text-align:left}.menu-btn .burger{font-size:24px;line-height:1;color:var(--purple)}.menu-overlay{display:block;position:fixed;inset:0;background:rgba(23,17,46,.45);z-index:50;opacity:0;pointer-events:none;transition:opacity .25s ease}.menu-overlay.open{opacity:1;pointer-events:auto}.main{flex:1;min-width:0;display:flex;flex-direction:column}
.hero{background:radial-gradient(640px 220px at 50% -8%,rgba(251,191,36,.38),transparent 62%),linear-gradient(135deg,#3b0764 0%,#4c1d95 48%,#6d28d9 100%);padding:0 0 38px;text-align:center}
.hero h1{font-size:44px;line-height:1.2;color:#fff;font-weight:800;letter-spacing:-.5px;margin-bottom:12px;text-shadow:0 2px 18px rgba(0,0,0,.25)}
.hero p{color:rgba(255,255,255,.88);max-width:620px;margin:0 auto 20px;font-size:16px}
.mascot{line-height:0;margin-bottom:26px}
.mascot img{width:100%;height:min(58vh,620px);object-fit:cover;object-position:center 42%;display:block}
.hero-conv{text-align:left;max-width:640px;margin:0 auto}
.hero-conv .card{margin:18px 0 0;box-shadow:0 18px 44px rgba(20,4,54,.45);border-radius:24px;border-top:5px solid var(--gold2);padding:26px}
.hero-conv .card p{color:var(--muted);max-width:none;margin:0 0 8px;font-size:14.5px}
.hero-conv .card h2{font-size:23px;margin-bottom:8px}
.hero-conv label{color:var(--dark);font-size:14px;margin-top:16px}
.hero-conv input{padding:14px;border-radius:14px;background:#faf9ff}
.hero-conv .btn{padding:15px;font-size:16px;border-radius:14px}
.hero-steps{display:flex;gap:12px;max-width:640px;margin:18px auto 0;text-align:left}
.hstep{flex:1;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.28);border-radius:16px;padding:14px}
.hstep .n{width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,var(--gold2),var(--gold));color:var(--deepest);font-weight:800;display:inline-flex;align-items:center;justify-content:center;margin-bottom:6px;font-size:14px}
.hstep b{font-size:14.5px;color:#fff}
.hstep p{font-size:13px;color:rgba(255,255,255,.82);margin:2px 0 0}
.infocards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0}
.infocard{background:#fff;border:1px solid rgba(109,40,217,.14);border-radius:20px;padding:18px;box-shadow:0 10px 28px rgba(46,16,101,.14)}
.infocard .ic{font-size:26px}
.infocard .t{font-size:13px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.4px;margin:6px 0 2px}
.infocard .big{font-size:19px;font-weight:800;color:var(--dark);line-height:1.3}
.infocard p{font-size:13.5px;margin:6px 0}
.threecols{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0}
.threecols .card{margin:0}
.notebox{background:#fffbeb;border:1.5px solid #fde68a;border-radius:12px;padding:12px 14px;font-size:14px;margin-top:12px;text-align:left}
.btn{display:inline-block;background:linear-gradient(135deg,#5b21b6,var(--purple) 55%,var(--purple2));color:#fff;border:none;border-radius:12px;padding:12px 20px;font-size:15px;font-weight:700;cursor:pointer;text-align:center;box-shadow:0 6px 18px rgba(109,40,217,.35);transition:transform .15s ease,box-shadow .15s ease}
.btn:hover{transform:translateY(-1px);box-shadow:0 10px 24px rgba(109,40,217,.45)}
.btn-gold{background:linear-gradient(135deg,var(--gold2),var(--gold));color:var(--deepest);box-shadow:0 8px 20px rgba(245,158,11,.45)}
.btn-gold:hover{box-shadow:0 12px 26px rgba(245,158,11,.55)}
.btn.ghost{background:#fff;color:var(--purple);border:1.5px solid var(--purple)}
.btn.small{padding:5px 10px;font-size:12px;border-radius:8px;box-shadow:none}
.btn.block{width:100%}
.btn:disabled{opacity:.5;cursor:not-allowed}
.card{background:#fff;border:1px solid rgba(109,40,217,.12);border-radius:14px;padding:14px;margin:12px 0;box-shadow:0 10px 28px rgba(46,16,101,.12)}
.card h2{font-size:17px;margin-bottom:8px;color:var(--dark)}
.card h3{font-size:16px;margin:14px 0 8px}
label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px}
input,select,textarea{width:100%;border:1.5px solid var(--line);border-radius:10px;padding:11px 12px;font-size:15px;font-family:inherit;background:#fff}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--purple);box-shadow:0 0 0 3px rgba(109,40,217,.18)}
.hint{font-size:13px;color:var(--muted);margin-top:6px}
.error{background:#fef2f2;border:1px solid #fecaca;color:var(--red);border-radius:10px;padding:10px 12px;font-size:14px;margin:12px 0}
.okmsg{background:#f0fdf4;border:1px solid #bbf7d0;color:var(--green);border-radius:10px;padding:10px 12px;font-size:14px;margin:12px 0}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:8px}
.step{background:#fff;border:1px solid rgba(109,40,217,.12);border-radius:16px;padding:14px;text-align:center;box-shadow:0 4px 14px rgba(46,16,101,.06)}
.step .n{width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,var(--gold2),var(--gold));color:var(--deepest);font-weight:800;display:inline-flex;align-items:center;justify-content:center;margin-bottom:8px}
.step p{font-size:14px;color:var(--muted)}
.deal{border:1px solid rgba(109,40,217,.12);border-radius:16px;padding:14px;margin:10px 0;display:flex;gap:12px;align-items:center;box-shadow:0 4px 14px rgba(46,16,101,.06)}
.deal img{width:72px;height:72px;object-fit:cover;border-radius:10px;background:#eee}
.deal .t{font-weight:700}
.deal .p{font-size:13px;color:var(--muted)}
.wallet{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0}
.wbox{background:#fff;border:1.5px solid var(--line);border-radius:14px;padding:14px 10px;text-align:center}
.wbox .v{font-size:19px;font-weight:800;color:var(--dark)}
.wbox .l{font-size:12.5px;color:var(--muted);margin-top:2px}
.wbox.hot{border-color:var(--gold);background:#fffbeb}
.wbox.hot .v{color:var(--gold-deep)}
.progress{height:10px;background:#ede9fe;border-radius:99px;overflow:hidden;margin:8px 0}
.progress i{display:block;height:100%;background:linear-gradient(90deg,var(--purple),var(--purple2))}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0}
.tabs a{padding:9px 14px;border-radius:99px;border:1.5px solid var(--line);background:#fff;font-size:14px;color:var(--ink)}
.tabs a.on{background:linear-gradient(135deg,#5b21b6,var(--purple));color:#fff;border-color:var(--purple);box-shadow:0 4px 12px rgba(109,40,217,.35)}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{padding:9px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{color:var(--muted);font-size:12.5px;text-transform:uppercase}
.badge{display:inline-block;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:700}
.b-pending{background:#fef3c7;color:#92400e}
.b-holding{background:#dbeafe;color:#1e40af}
.b-available{background:#dcfce7;color:#166534}
.b-rejected{background:#fee2e2;color:#991b1b}
.b-withdrawing{background:#dbeafe;color:#1e40af}
.b-withdrawn{background:#dcfce7;color:#166534}
.b-cancelled{background:#fee2e2;color:#991b1b}
.handbook{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.handbook .pill{background:#faf5ff;border:1.5px solid #ddd6fe;border-radius:99px;padding:6px 12px;font-size:13px;font-weight:700;color:var(--dark)}
pre.reply{white-space:pre-wrap;word-break:break-word;background:#faf5ff;border:1.5px solid #ddd6fe;border-radius:12px;padding:12px;font-size:14px;font-family:inherit;line-height:1.6}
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
footer{padding:28px 0 40px;color:rgba(255,255,255,.78);font-size:13px;text-align:center}
footer a{color:#fff;text-decoration:underline}
.result-box{background:#faf5ff;border:1.5px solid #ddd6fe;border-radius:12px;padding:12px;margin-top:12px;word-break:break-all;font-size:14px}
.infomsg{background:#f0fdf4;border:1.5px solid #bbf7d0;border-radius:12px;padding:12px;margin-top:12px;font-size:14px}
.infomsg b{color:var(--dark);font-size:16px}
.infomsg.note{background:#faf5ff;border-color:#ddd6fe}
details{border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:10px 0;background:#fff}
details summary{cursor:pointer;font-weight:700;font-size:15px}
details p{margin-top:8px}
@media(max-width:860px){
  .app{flex-direction:column}
  .menu-btn{display:flex;align-items:center;gap:10px;width:100%;position:sticky;top:0;z-index:40;background:#fff;border:none;border-bottom:1px solid var(--line);padding:12px 16px;font:inherit;font-weight:800;color:var(--dark);cursor:pointer;text-align:left}
  .menu-btn .burger{font-size:24px;line-height:1;color:var(--purple)}
  .sidebar{width:min(84vw,320px);height:100dvh;position:fixed;left:0;top:0;transform:translateX(-105%);transition:transform .25s ease;z-index:60;overflow-y:auto}
  .sidebar.open{transform:translateX(0)}
  .menu-overlay{display:block;position:fixed;inset:0;background:rgba(23,17,46,.45);z-index:50;opacity:0;pointer-events:none;transition:opacity .25s ease}
  .menu-overlay.open{opacity:1;pointer-events:auto}
  .sidebar .logo{font-size:17px}
  .snav{flex-direction:column;margin-top:18px}
  .snav a{white-space:normal;padding:10px 12px}
  .side-foot{margin-top:auto;padding-top:14px;border-top:1px solid var(--line);white-space:normal}
  .side-foot .hint{display:block}
  .hero h1{font-size:30px}
  .mascot img{height:42vh}
  .hero-steps{flex-direction:column}
  .infocards{grid-template-columns:1fr}
  .threecols{grid-template-columns:1fr}
}
@media(max-width:640px){
  .hero h1{font-size:26px}
  .steps{grid-template-columns:1fr}
  .wallet{grid-template-columns:repeat(2,1fr)}
  .statgrid{grid-template-columns:repeat(2,1fr)}
  table{font-size:13px}
}
`;

function layout({ title, user, body, settings, active }) {
  const menu = [
    ['home', '🏠', 'Trang chủ', '/'],
    ['convert', '🔗', 'Đổi link', '/#doi-link'],
    ['deals', '🔥', 'Deal hot', '/#deal-hot'],
    ['voucher', '🎟️', 'Mã giảm giá', '/#ma-giam-gia'],
    ['tips', '💡', 'Mẹo săn sale', '/#meo'],
    ['faq', '❓', 'Hỏi đáp', '/quy-dinh#faq'],
    ['orders', '📦', 'Đơn hàng', '/tai-khoan?tab=don'],
    ['wallet', '💳', 'Thu chi', '/tai-khoan?tab=rut'],
    ['missions', '✅', 'Nhiệm vụ', '/#nhiem-vu'],
  ];
  const nav = menu.map(([k, icon, label, href]) =>
    `<a href="${href}" class="${active === k ? 'on' : ''}"><span>${icon}</span>${label}</a>`).join('');
  const sideFoot = user
    ? `<div class="row"><div style="flex:1;min-width:0"><b>${esc(user.name)}</b><br><span class="muted">${user.phone ? esc(user.phone) : 'Chưa có số điện thoại'}</span></div><a class="btn small ghost" href="/dang-xuat">Đăng xuất</a></div><div class="mt"><a class="btn small block" href="/tai-khoan">Tài khoản của bạn</a></div>`
    : `<a class="btn block" href="/dang-nhap">Đăng nhập</a><p class="hint" style="text-align:center">Chưa có tài khoản? <a href="/dang-nhap?tab=register">Đăng ký ngay</a></p>`;
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="zalo-platform-site-verification" content="H_gxESRuOJuNzR45w_qU913tdopyWarmCZWv" />
<title>${esc(title)} — Hoàn Tiền Mua Sắm Online</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}
.theme-btn{position:fixed;top:8px;right:12px;z-index:70;border:1px solid var(--line);background:#fff;color:var(--dark);border-radius:999px;padding:7px 12px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 4px 14px rgba(46,16,101,.18)}
html[data-theme="dark"]{--ink:#f3f0ff;--muted:#c4b5fd;--line:#3b2d63;--dark:#ede9fe}
html[data-theme="dark"] body{background:linear-gradient(180deg,#17112e 0%,#241547 55%,#2e1065 100%);color:var(--ink)}
html[data-theme="dark"] .card,html[data-theme="dark"] .sidebar,html[data-theme="dark"] .menu-btn{background:#241547;color:var(--ink)}
html[data-theme="dark"] .theme-btn{background:#2e1065;color:#fff;border-color:#4c1d95}
html[data-theme="dark"] input,html[data-theme="dark"] select,html[data-theme="dark"] textarea{background:#17112e;color:#fff;border-color:#4c1d95}
html[data-theme="dark"] .snav a{color:var(--ink)}
html[data-theme="dark"] .snav a:hover{background:#2e1065}
html[data-theme="dark"] table th,html[data-theme="dark"] table td{border-color:#3b2d63}
html[data-theme="dark"] .muted,html[data-theme="dark"] .hint{color:#c4b5fd}
html[data-theme="dark"] .hero-conv .card p{color:#ddd6fe}
</style><script>try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t;else if(matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.dataset.theme="dark"}catch(e){}</script></head>
<body>
<div class="app">
<button class="theme-btn" id="themeBtn" type="button">🌙 Tối</button>
<button class="menu-btn" id="menuBtn" type="button" aria-label="Mở menu"><span class="burger">☰</span> Hoàn Tiền <span style="color:var(--purple)">Mua Sắm Online</span></button>
<div class="menu-overlay" id="menuOverlay"></div>
<aside class="sidebar" id="sidebar">
<a class="logo" href="/"><svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M5 9h16l-1.5 13a2 2 0 0 1-2 1.8h-9A2 2 0 0 1 6.5 22L5 9z" fill="#f59e0b" stroke="#b45309" stroke-width="1.4"/><path d="M9 9V7a4 4 0 0 1 8 0v2" fill="none" stroke="#6d28d9" stroke-width="2"/><text x="13" y="18.5" text-anchor="middle" font-size="9" font-weight="800" fill="#3b0764">₫</text></svg> Hoàn Tiền <span>Mua Sắm Online</span></a>
<nav class="snav">${nav}</nav>
<div class="side-foot">${sideFoot}</div>
</aside>
<div class="main">
${body}
<footer><div class="container">Hoàn Tiền Mua Sắm Online — Mua sắm qua link hoàn tiền, nhận lại tiền thật vào ví.<br>Mua sắm online như thường, gửi mã đơn để nhận hoàn tiền.<br><a href="/quy-dinh">Sổ tay hoàn tiền — quy định vận hành</a></div></footer>
</div>
</div>
<script>
(function(){var tb=document.getElementById('themeBtn');function label(){tb.textContent=document.documentElement.dataset.theme==='dark'?'☀️ Sáng':'🌙 Tối'}label();tb.addEventListener('click',function(){var next=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=next;try{localStorage.setItem('theme',next)}catch(e){}label()});})();
(function(){var b=document.getElementById('menuBtn'),s=document.getElementById('sidebar'),o=document.getElementById('menuOverlay');if(!b||!s||!o)return;function close(){s.classList.remove('open');o.classList.remove('open')}b.addEventListener('click',function(){s.classList.add('open');o.classList.add('open')});o.addEventListener('click',close);s.querySelectorAll('a').forEach(function(a){a.addEventListener('click',close)});})();
</script>
</body></html>`;
}

function converterBox(settings) {
  return `<div class="card">
  <h2>Công cụ đổi link hoàn tiền</h2>
  <p class="muted">Dán link sản phẩm Shopee vào ô dưới, bấm nút vàng để nhận link mua có hoàn tiền. Voucher và freeship vẫn dùng bình thường.</p>
  <p class="hint">Hoặc vào <a href="https://zalo.me/g/r9dz5bqoywsvgjkkfmy6">nhóm Zalo Hoàn Tiền Mua Sắm Online</a>, dán link và @Bot Hoàn Tiền Mua Sắm Online để bot trả link.</p>
  <form id="convForm">
    <label for="shopeeLink">Link sản phẩm Shopee</label>
    <input id="shopeeLink" name="url" type="text" inputmode="url" autocomplete="off" placeholder="https://shopee.vn/... hoặc link rút gọn s.shopee.vn/..." required>
    <label for="shopeePrice">Giá sản phẩm trên Shopee (không bắt buộc)</label>
    <input id="shopeePrice" name="price" type="text" inputmode="numeric" autocomplete="off" placeholder="Ví dụ: 68000">
    <p class="hint">Nhập giá bạn thấy trên Shopee để xem số tiền hoàn ước tính. Nếu sản phẩm đã có trong danh sách deal thì web tự lấy giá deal.</p>
    <div class="mt"><button class="btn btn-gold block" type="submit" id="convSubmitBtn">Dán &amp; Tìm kiếm</button></div>
  </form>
  <div id="convResult"></div>
  <div class="notebox">⚠️ <b>Lưu ý để được hoàn tiền:</b> bấm đúng link hoàn tiền rồi mua ngay trong phiên; không mở thêm Live/Video khác trước khi mua; làm sạch giỏ trước khi bấm link. <a href="/quy-dinh#faq">Xem chi tiết →</a></div>
  <p class="hint">Link sau khi đổi vẫn dẫn đúng sản phẩm bạn chọn, chỉ thêm mã hoàn tiền của shop. Mua xong bạn gửi mã đơn để nhận hoàn.</p>
</div>
<script>
function escHtml(s){ return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
document.getElementById('convForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const box = document.getElementById('convResult');
  const btn = document.getElementById('convSubmitBtn');
  const url = document.getElementById('shopeeLink').value.trim();
  if (!url) { box.innerHTML = '<div class="error">Bạn dán link Shopee vào ô trên nhé.</div>'; return; }
  btn.disabled = true;
  btn.textContent = 'Đang tìm…';
  box.innerHTML = '<p class="hint">Đang đổi link…</p>';
  try {
    const priceRaw = document.getElementById('shopeePrice').value.replace(/[^0-9]/g, '');
    const payload = { url: url };
    if (priceRaw) payload.price = Number(priceRaw);
    const r = await fetch('/api/convert', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload) });
    const d = await r.json();
    if (!d.ok) {
      if (d.coming_soon) { box.innerHTML = '<div class="infomsg note">' + escHtml(d.error) + '</div>'; }
      else { box.innerHTML = '<div class="error">' + escHtml(d.error) + '</div>'; }
      return;
    }
    try { localStorage.setItem('lastProductUrl', url); if (priceRaw) localStorage.setItem('lastProductPrice', priceRaw); } catch (e) {}
    let estHtml = '';
    if (d.estimate && d.estimate.amount) {
      const src = d.estimate.priceSource === 'customer' ? 'tính theo giá bạn vừa nhập' : 'tính theo giá deal';
      estHtml = '<div class="infomsg"><b>💰 Hoàn tiền ước tính: ~' + d.estimate.amount.toLocaleString('vi-VN') + 'đ</b><br><span class="muted">Ước tính (' + src + '). Số tiền thực nhận phụ thuộc giá thanh toán và tỉ lệ hoa hồng của sản phẩm.</span></div>';
    } else if (d.estimate && d.estimate.ratePct) {
      estHtml = '<div class="infomsg"><b>💰 Hoàn tiền ước tính: ~' + d.estimate.ratePct + '% giá trị đơn</b><br><span class="muted">Ước tính. Số tiền thực nhận phụ thuộc giá thanh toán và tỉ lệ hoa hồng của sản phẩm.</span></div>';
    } else {
      estHtml = '<div class="infomsg note"><b>💰 Hoàn tiền ước tính: chưa tính được số tiền cụ thể</b><br><span class="muted">Sản phẩm này chưa có trong danh sách deal nên web chưa tính được. Bạn cứ mua qua link trên rồi gửi mã đơn lên web — admin sẽ đối chiếu báo cáo affiliate và duyệt số tiền hoàn thực tế cho bạn.</span></div>';
    }
    box.innerHTML = '<div class="result-box"><b>' + escHtml(d.product_title) + '</b><br>'
      + '<a href="' + escHtml(d.short_url) + '" target="_blank" rel="noopener">' + escHtml(d.short_url) + '</a><br>'
      + '<span class="muted">Link đầy đủ: </span><a href="' + escHtml(d.affiliate_url) + '" target="_blank" rel="noopener">' + escHtml(d.affiliate_url) + '</a>'
      + '</div>'
      + '<div class="mt">' + estHtml + '</div>'
      + '<div class="mt"><pre class="reply" id="replyPre"></pre></div>'
      + '<div class="mt"><button class="btn block" type="button" id="copyReplyBtn">Chép tin trả lời</button></div>'
      + '<div class="mt"><button class="btn ghost block" type="button" id="copyShortBtn">Chép link ngắn</button></div>'
      + '<div class="mt"><a class="btn ghost block" href="' + escHtml(d.short_url) + '" target="_blank" rel="noopener">Mua ngay</a></div>';
    document.getElementById('replyPre').textContent = d.reply_text;
    document.getElementById('copyReplyBtn').addEventListener('click', function () {
      navigator.clipboard.writeText(d.reply_text).then(function () { document.getElementById('copyReplyBtn').textContent = 'Đã chép tin trả lời ✓'; });
    });
    document.getElementById('copyShortBtn').addEventListener('click', function () {
      navigator.clipboard.writeText(d.short_url).then(function () { document.getElementById('copyShortBtn').textContent = 'Đã chép link ngắn ✓'; });
    });
  } catch (err) {
    box.innerHTML = '<div class="error">Không đổi được link lúc này, bạn thử lại sau nhé.</div>';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Dán & Tìm kiếm';
  }
});
</script>`;
}

function dealCard(d, user, factor) {
  const rate = d.cashback_percent != null ? Number(d.cashback_percent) : null;
  const price = d.price != null ? Number(d.price) : null;
  const f = factor || 0.684;
  let sub;
  if (rate != null && price) {
    const est = Math.round(price * rate / 100 * f);
    sub = 'Giá ' + fmtVND(price) + ' · HH ' + rate + '% · bạn nhận ~' + fmtVND(est);
  } else if (rate != null) {
    sub = 'HH ' + rate + '% giá trị đơn · bạn nhận 80% hoa hồng sau thuế + phí';
  } else {
    sub = 'Hoàn theo tỉ lệ sản phẩm';
  }
  sub += ' · ' + (d.clicks || 0) + ' lượt bấm';
  return `<div class="deal">
  ${d.image_url ? `<img src="${esc(d.image_url)}" alt="">` : ''}
  <div style="flex:1"><div class="t">${esc(d.title)}</div>
  <div class="p">${sub}</div></div>
  <button class="btn small" onclick="dealClick(${d.id})">Lấy deal</button>
</div>`;
}

// Next Shopee Flash Sale frame (0h, 9h, 12h, 15h, 18h, 21h, Asia/Saigon = UTC+7).
// Returns { label, deal } where deal is the newest active deal title (or '').
function nextFlashSale(deals) {
  const FRAMES = [0, 9, 12, 15, 18, 21];
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  const nowMin = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  let next = FRAMES.find((f) => f * 60 > nowMin);
  let day = 'hôm nay';
  if (next == null) { next = FRAMES[0]; day = 'ngày mai'; }
  const label = String(next).padStart(2, '0') + ':00 ' + day;
  const deal = deals && deals.length ? deals[0].title : '';
  return { label, deal };
}

// Mascot vẽ tay bằng SVG (heo đất tím + túi mua sắm vàng + đồng vàng) — thay emoji 🐷💰.
const MASCOT_SVG = `<svg viewBox="0 0 280 170" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Heo đất tiết kiệm và túi mua sắm">
<ellipse cx="140" cy="92" rx="128" ry="72" fill="rgba(255,255,255,0.08)"/>
<path d="M36 30l3.2 7.4 7.4 3.2-7.4 3.2L36 51.2l-3.2-7.4-7.4-3.2 7.4-3.2z" fill="#fbbf24"/>
<path d="M252 26l2.6 6 6 2.6-6 2.6-2.6 6-2.6-6-6-2.6 6-2.6z" fill="#fbbf24"/>
<path d="M22 116l2.4 5.6 5.6 2.4-5.6 2.4-2.4 5.6-2.4-5.6-5.6-2.4 5.6-2.4z" fill="#fde68a"/>
<path d="M204 88q16-6 12 8-3 10-14 6" fill="none" stroke="#e9d5ff" stroke-width="4" stroke-linecap="round"/>
<rect x="78" y="126" width="12" height="18" rx="5" fill="#ede9fe" stroke="#5b21b6" stroke-width="3"/>
<rect x="100" y="128" width="12" height="16" rx="5" fill="#ede9fe" stroke="#5b21b6" stroke-width="3"/>
<rect x="150" y="128" width="12" height="16" rx="5" fill="#ede9fe" stroke="#5b21b6" stroke-width="3"/>
<rect x="170" y="126" width="12" height="18" rx="5" fill="#ede9fe" stroke="#5b21b6" stroke-width="3"/>
<ellipse cx="130" cy="98" rx="68" ry="44" fill="#ede9fe" stroke="#5b21b6" stroke-width="4"/>
<ellipse cx="130" cy="112" rx="44" ry="20" fill="#ffffff" opacity="0.35"/>
<path d="M82 66L74 40l28 14z" fill="#ede9fe" stroke="#5b21b6" stroke-width="3" stroke-linejoin="round"/>
<ellipse cx="66" cy="98" rx="13" ry="10" fill="#ddd6fe" stroke="#5b21b6" stroke-width="3"/>
<ellipse cx="62" cy="98" rx="2" ry="3" fill="#5b21b6"/>
<ellipse cx="70" cy="98" rx="2" ry="3" fill="#5b21b6"/>
<circle cx="100" cy="84" r="5" fill="#2e1065"/>
<circle cx="102" cy="82" r="1.8" fill="#ffffff"/>
<circle cx="88" cy="102" r="5" fill="#f5d0fe" opacity="0.8"/>
<line x1="118" y1="54" x2="148" y2="54" stroke="#5b21b6" stroke-width="5" stroke-linecap="round"/>
<circle cx="133" cy="34" r="13" fill="#fbbf24" stroke="#d97706" stroke-width="3"/>
<text x="133" y="39" text-anchor="middle" font-size="15" font-weight="800" fill="#92400e">₫</text>
<circle cx="160" cy="20" r="11" fill="#fbbf24" stroke="#d97706" stroke-width="3"/>
<text x="160" y="24.5" text-anchor="middle" font-size="13" font-weight="800" fill="#92400e">₫</text>
<circle cx="106" cy="22" r="10" fill="#fbbf24" stroke="#d97706" stroke-width="3"/>
<text x="106" y="26" text-anchor="middle" font-size="12" font-weight="800" fill="#92400e">₫</text>
<rect x="212" y="86" width="52" height="58" rx="8" fill="#f59e0b" stroke="#b45309" stroke-width="3"/>
<path d="M224 88q14-24 28 0" fill="none" stroke="#92400e" stroke-width="4" stroke-linecap="round"/>
<text x="238" y="124" text-anchor="middle" font-size="24" font-weight="800" fill="#92400e">₫</text>
</svg>`;

function homePage({ settings, deals, user, wallet }) {
  const factor = commissionFactor(settings);
  const share = Number(settings.customer_share || 80);
  const hold = Number(settings.hold_days || 15);
  const minW = Number(settings.min_withdrawal || 20000);
  const dealsHtml = deals.length
    ? deals.map((d) => dealCard(d, user, factor)).join('')
    : '<p class="muted">Chưa có deal nào được đăng…</p>';
  const flash = nextFlashSale(deals);
  const walletHtml = wallet
    ? `<div class="big">${fmtVND(wallet.available)}</div><p class="muted">Khả dụng · Chờ xác nhận ${fmtVND(wallet.pending)}</p><a href="/tai-khoan">Vào ví của bạn →</a>`
    : `<div class="big">Đăng nhập để xem ví</div><p class="muted">Theo dõi đơn, số dư khả dụng và rút tiền.</p><a class="btn small" href="/dang-nhap">Đăng nhập</a>`;
  return layout({
    title: 'Trang chủ',
    user,
    settings,
    active: 'home',
    body: `<section class="hero"><div class="mascot"><img src="/seasonal/christmas.jpg" alt="Heo đất mua sắm mùa Giáng sinh"></div><div class="container">
  <h1>Đổi link, rinh hoàn tiền</h1>
  <p>Dán link Shopee, TikTok Shop vào đây — xem ngay tiền hoàn ước tính, tạo link mua hàng có theo dõi, tiền hoàn về ví thật. Bạn nhận lại ${share}% hoa hồng từ sàn, rút về ngân hàng / MoMo / ZaloPay từ ${fmtVND(minW)}.</p>
  <div class="hero-conv" id="doi-link">${converterBox(settings)}</div>
  <div class="hero-steps">
    <div class="hstep"><div class="n">1</div><b>Dán link</b><p>Sao chép link sản phẩm trên Shopee hoặc TikTok Shop rồi dán vào ô trên.</p></div>
    <div class="hstep"><div class="n">2</div><b>Xem tiền hoàn</b><p>Xem ngay tiền hoàn ước tính trước khi mua.</p></div>
    <div class="hstep"><div class="n">3</div><b>Tạo link &amp; mua</b><p>Bấm link hoàn tiền rồi mua ngay trong phiên đó.</p></div>
  </div>
  </div></section>
  <main class="container">
  <div class="infocards">
    <div class="infocard"><div class="ic">🎟️</div><div class="t">Mã giảm giá hôm nay</div><div class="big">Dùng voucher Shopee như thường</div><p class="muted">Voucher vẫn áp được cùng link hoàn tiền — hoàn tính trên giá sau voucher.</p><a href="/quy-dinh#faq">Xem cách dùng voucher →</a></div>
    <div class="infocard"><div class="ic">⚡</div><div class="t">Flash Sale khung tới</div><div class="big">${esc(flash.label)}</div><p class="muted">${flash.deal ? 'Deal nổi bật: ' + esc(flash.deal) : 'Chưa có deal nào được đăng.'}</p><a href="/#deal-hot">Xem deal hot →</a></div>
    <div class="infocard"><div class="ic">💰</div><div class="t">Đơn và tiền hoàn</div>${walletHtml}</div>
  </div>
  <div class="card" id="deal-hot"><h2>🔥 Deal hoàn tiền hôm nay</h2>${dealsHtml}</div>
  <div class="card"><h2>Cách nhận hoàn tiền — 4 bước</h2>
    <div class="steps">
      <div class="step"><div class="n">1</div><p><b>Sao chép link sản phẩm</b><br>Mở app Shopee hoặc TikTok Shop, tìm sản phẩm muốn mua, bấm "Chia sẻ" và sao chép link.</p></div>
      <div class="step"><div class="n">2</div><p><b>Dán link vào nhóm Telegram</b><br>Dán link vào nhóm Telegram (hoặc đổi link ngay tại đây), bot trả lại link đã gắn mã hoàn tiền.</p></div>
      <div class="step"><div class="n">3</div><p><b>Bấm link, mua ngay</b><br>Bấm đúng link hoàn tiền rồi đặt hàng ngay trong phiên đó, tránh lướt sang Live hay Video khác.</p></div>
      <div class="step"><div class="n">4</div><p><b>Gửi mã đơn, nhận tiền hoàn</b><br>Gửi mã đơn lên web, admin duyệt rồi tiền về ví sau ${hold} ngày giữ.</p></div>
    </div>
    <p class="mt"><a href="/quy-dinh#faq">Câu hỏi thường gặp — hoàn tiền là gì, bao lâu tiền về, vì sao rớt hoàn →</a></p>
  </div>
  <div class="threecols">
    <div class="card" id="ma-giam-gia"><h2>🎟️ Mã giảm giá</h2>
      <p><b>Dùng voucher Shopee như thường — vẫn được hoàn tiền.</b> Mã giảm giá, freeship, xu Shopee đều áp được cùng link hoàn tiền.</p>
      <p class="muted">Tiền hoàn tính trên giá bạn thanh toán thực tế (giá sau khi áp voucher).</p>
      <p><a href="/quy-dinh#faq">Cách dùng voucher cùng link hoàn tiền →</a></p></div>
    <div class="card" id="meo"><h2>💡 Mẹo săn sale</h2>
      <ul>
        <li>Làm sạch giỏ trước khi bấm link hoàn tiền.</li>
        <li>Bấm link rồi mua ngay trong phiên, đừng lướt sang Live/Video khác.</li>
        <li>Canh Flash Sale các khung 0h – 12h – 21h.</li>
        <li>Áp voucher + freeship trước khi thanh toán, hoàn tính trên giá sau voucher.</li>
      </ul></div>
    <div class="card" id="nhiem-vu"><h2>✅ Nhiệm vụ cho người mới</h2>
      <ol>
        <li><b>Đổi link đầu tiên:</b> dán 1 link Shopee vào ô đổi link ở trên.</li>
        <li><b>Gửi mã đơn đầu tiên:</b> mua xong, vào Tài khoản → Đơn của tôi để gửi mã đơn.</li>
        <li><b>Mời 1 người bạn vào nhóm Telegram:</b> càng đông, deal càng nhiều.</li>
      </ol>
      <p class="muted">Làm đủ 3 việc là bạn đã bắt đầu nhận hoàn tiền.</p></div>
  </div>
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

function rulesPage({ settings, user }) {
  const share = Number(settings.customer_share || 80);
  const tax = Number(settings.tax_rate || 10);
  const fee = Number(settings.fee_rate || 5);
  const minW = Number(settings.min_withdrawal || 20000);
  const hold = Number(settings.hold_days || 15);
  const extra = Number(settings.large_hold_extra_days || 12);
  const threshold = Number(settings.large_threshold || 100000);
  const factor = commissionFactor(settings);
  // Canonical example from the reference rules (gross 7.584đ).
  const exGross = 7584;
  const exAfterTax = Math.round(exGross * (1 - tax / 100));
  const exAfterFee = Math.round(exAfterTax * (1 - fee / 100));
  const exYou = Math.round(exAfterFee * share / 100);
  return layout({
    title: 'Sổ tay hoàn tiền',
    user,
    settings,
    active: 'faq',
    body: `<main class="container">
    <div class="card"><h2>📒 Sổ tay hoàn tiền — Quy định vận hành</h2>
    <p class="muted">Web này vận hành theo đúng quy định của Săn Hoàn Tiền: hoa hồng theo từng sản phẩm, bạn nhận ${share}% hoa hồng sau thuế + phí.</p>
    <div class="handbook mt">
      <span class="pill">Bạn nhận: ${share}%</span>
      <span class="pill">Rút từ: ${fmtVND(minW)}</span>
      <span class="pill">Sàn hỗ trợ: Shopee · TikTok Shop · Lazada (sắp có)</span>
    </div>

    <h3>I. Cách tính hoa hồng</h3>
    <p>Hoa hồng mỗi đơn <b>không cố định</b>: tỉ lệ hoa hồng gốc của sàn thay đổi theo từng sản phẩm (có sản phẩm chỉ 2–3%, có sản phẩm cao hơn).</p>
    <p>Công thức: hoa hồng gốc từ sàn → trừ ${tax}% thuế → trừ ${fee}% phí vận hành (tính trên phần đã trừ thuế) → phần còn lại bạn nhận ${share}%.</p>
    <p><b>Ví dụ:</b> hoa hồng gốc ${fmtVND(exGross)} → trừ ${tax}% thuế còn ${fmtVND(exAfterTax)} → trừ ${fee}% phí còn ${fmtVND(exAfterFee)} → bạn nhận ${share}% = <b>${fmtVND(exYou)}</b>.</p>
    <p>Tức bạn nhận = hoa hồng gốc × ${(factor).toFixed(3)} (tỉ lệ hiện tại). Tỉ lệ này chốt tại thời điểm đơn được ghi nhận vào hệ thống — nếu sau này tỉ lệ % thay đổi, các đơn đã ghi nhận trước đó không bị ảnh hưởng ngược, kể cả đơn còn đang chờ sàn xác nhận.</p>

    <h3>II. Điều kiện bắt buộc để được tính hoa hồng</h3>
    <ul>
      <li>Phải bấm đúng link bot trả về và đặt hàng ngay trong phiên đó.</li>
      <li>Không mở thêm video/livestream của sản phẩm đó trước khi đặt hàng.</li>
      <li>Không thêm sản phẩm vào giỏ hàng trước khi bấm link bot trả về.</li>
    </ul>
    <p class="hint">⚠️ Sau khi bấm link của bot, không mở thêm video/livestream nào của sản phẩm đó trước khi đặt hàng. Nếu bạn lỡ xem 1 video/live có gắn mã của người khác trước khi mua, hệ thống của sàn sẽ tính hoa hồng theo lượt bấm gần nhất đó thay vì link của bot — đơn hàng của bạn vẫn lên bình thường, chỉ là hoa hồng không về đúng chỗ.</p>

    <h3>III. Mua thêm sản phẩm khác trong cùng shop</h3>
    <p>Khi bạn mở link và đặt hàng, các sản phẩm bạn mua thêm trong cùng đơn vẫn được tính hoa hồng, kể cả sản phẩm bạn không gửi link.</p>

    <h3>IV. Rút tiền</h3>
    <ul>
      <li>Khi số dư "Khả dụng" đạt từ ${fmtVND(minW)} trở lên, bạn có thể yêu cầu rút.</li>
      <li>Không hỗ trợ rút một phần — mỗi lần yêu cầu là rút <b>toàn bộ</b> số dư khả dụng hiện có.</li>
      <li>Cần điền đủ 3 thông tin: ngân hàng/ví điện tử, số tài khoản/số điện thoại, tên chủ tài khoản.</li>
      <li>Admin sẽ tự nhắn tin riêng xác nhận lại thông tin với bạn trước khi chuyển khoản thật.</li>
      <li>Trong lúc đang có 1 yêu cầu rút chờ xử lý, bạn không thể gửi thêm yêu cầu rút khác.</li>
    </ul>

    <h3>V. Đơn giá trị lớn được giữ thêm vài ngày</h3>
    <p>Đơn có tiền hoàn của bạn từ ${fmtVND(threshold)} trở lên sẽ được giữ thêm ${extra} ngày kể từ ngày bạn nhận hàng, rồi mới chuyển sang "Khả dụng" (tổng ${hold + extra} ngày giữ).</p>

    <h3>VI. Nếu bạn trả hàng sau khi đã nhận tiền</h3>
    <p>Khi bạn trả hàng, sàn thu lại hoa hồng của đơn đó. Khoản này được ghi thành nợ, bạn <b>không phải chuyển tiền lại</b>. Nợ được tự trừ khi bạn gửi yêu cầu rút tiền lần sau, và dashboard hiện rõ bạn đang nợ bao nhiêu.</p>

    <h3>VII. Trạng thái đơn hàng trên dashboard</h3>
    <ul>
      <li><b>Chờ xác nhận:</b> đơn đang chờ sàn duyệt — có thể bị huỷ nếu không đạt yêu cầu đối soát.</li>
      <li><b>Đang giữ:</b> đơn đã duyệt, đang trong thời gian giữ (${hold} ngày, đơn lớn ${hold + extra} ngày).</li>
      <li><b>Khả dụng:</b> đã xác nhận chính thức, có thể yêu cầu rút, không còn thay đổi hay bị thu hồi nữa.</li>
      <li><b>Đang chờ rút:</b> nằm trong 1 yêu cầu rút đang chờ admin xử lý.</li>
      <li><b>Đã rút:</b> admin đã chuyển khoản xong.</li>
      <li><b>Đã huỷ:</b> đơn bị huỷ (khách trả hàng/huỷ đơn), có kèm lý do huỷ.</li>
    </ul>

    <h3>VIII. Các bước sử dụng</h3>
    <ol>
      <li><b>Sao chép link sản phẩm:</b> mở app Shopee hoặc TikTok Shop, tìm sản phẩm bạn muốn mua, bấm "Chia sẻ" và sao chép link.</li>
      <li><b>Dán link vào group:</b> dán link vừa sao chép vào nhóm Telegram (không cần gõ thêm lệnh gì). Bạn có thể dán nhiều link cùng lúc trong 1 tin nhắn (tối đa 5 link/tin nhắn), bot sẽ tách ra và trả lời riêng cho từng link.</li>
      <li><b>Bấm link, đến sàn &amp; thanh toán:</b> bot sẽ trả lại cho bạn 1 link đã gắn mã hoàn tiền. Bạn bấm đúng link đó để mở sản phẩm trên sàn, rồi đặt hàng ngay trong phiên đó — đây là điều kiện bắt buộc để đơn được ghi nhận hoa hồng.</li>
      <li><b>Theo dõi &amp; nhận tiền hoàn:</b> nhắn "xemhh" trong nhóm Telegram để lấy link xem ví &amp; đơn hàng của bạn. Trên dashboard bạn xem được: số dư khả dụng, số đang chờ xác nhận, số đang chờ rút, số đã nhận, và danh sách chi tiết từng đơn hàng.</li>
    </ol>
    <p class="hint">🔔 Khi đơn được duyệt, admin sẽ nhắn tin báo cho bạn. Khi số dư "Khả dụng" đạt từ ${fmtVND(minW)} trở lên, bạn có thể bấm yêu cầu rút toàn bộ ngay trên dashboard.</p>
    <p class="hint">Tần suất cập nhật trạng thái đơn: Shopee và TikTok Shop đều cập nhật mỗi ngày, nên đơn mới đặt thường cần vài ngày mới đổi trạng thái.</p>

    <h3>IX. Sàn được hỗ trợ + định dạng link</h3>
    <ul>
      <li><b>Shopee:</b> hỗ trợ đầy đủ — đổi link ngay trên web hoặc trong nhóm Telegram. Link đầy đủ hoặc link rút gọn (vn.shp.ee, s.shopee.vn...).</li>
      <li><b>TikTok Shop:</b> đổi link trong nhóm Telegram (bot trả link theo dõi, admin đối chiếu báo cáo TikTok để chốt tiền hoàn). Link sản phẩm chia sẻ từ app, dạng https://www.tiktok.com/t/ZSbtw5xxx/. Đổi link TikTok trực tiếp trên web đang được bổ sung.</li>
      <li><b>Lazada:</b> đang được bổ sung — chưa đổi được link Lazada lúc này.</li>
      <li><b>Lưu ý:</b> bot chỉ nhận đúng link sản phẩm, không nhận link video (sv.shopee.vn).</li>
    </ul>

    <h3>X. Lưu ý / rủi ro cần biết</h3>
    <ul>
      <li>Link bot trả lời trong group là công khai — ai trong group cũng bấm được. Nếu người khác bấm và mua qua link đó, hoa hồng vẫn tính về người đã gửi link ban đầu — cẩn thận khi share lại link cho người ngoài group.</li>
      <li>Tỉ lệ %, ngưỡng rút tiền, và danh sách sàn hỗ trợ có thể thay đổi theo thời gian.</li>
    </ul>

    <h3 id="faq">XI. Câu hỏi thường gặp</h3>
    <details><summary>Hoàn tiền là gì?</summary>
    <p>Khi bạn mua hàng qua link giới thiệu, sàn trả cho người giới thiệu một khoản hoa hồng. Web này chia lại ${share}% khoản hoa hồng đó cho bạn (sau khi trừ ${tax}% thuế và ${fee}% phí). Tiền hoàn là tiền thật, rút về ngân hàng / MoMo / ZaloPay — không phải xu hay điểm đổi quà.</p></details>
    <details><summary>Các bước nhận hoàn tiền?</summary>
    <p>1) Sao chép link sản phẩm trên Shopee (hoặc TikTok Shop). 2) Dán link vào nhóm Telegram (hoặc đổi link ngay trên web) để lấy link hoàn tiền. 3) Bấm đúng link đó và mua ngay trong phiên đó. 4) Mua xong, vào web gửi mã đơn — admin duyệt rồi tiền về ví sau ${hold} ngày giữ (đơn có tiền hoàn từ ${fmtVND(threshold)} trở lên giữ ${hold + extra} ngày).</p></details>
    <details><summary>Bao lâu thì tiền hoàn về ví?</summary>
    <p>Đơn mới đặt thường cần vài ngày để sàn ghi nhận. Sau khi admin duyệt, tiền được giữ ${hold} ngày rồi chuyển sang "Khả dụng" (đơn có tiền hoàn từ ${fmtVND(threshold)} trở lên giữ ${hold + extra} ngày). Khi số dư "Khả dụng" từ ${fmtVND(minW)} trở lên bạn có thể yêu cầu rút.</p></details>
    <details><summary>Vì sao đơn bị rớt hoàn, và tránh thế nào?</summary>
    <p>Đơn rớt hoàn thường vì: bấm link rồi không mua ngay mà lướt sang Live/Video khác; đã thêm sản phẩm vào giỏ trước khi bấm link; xem video/live của người khác gắn mã trước khi mua. Cách tránh: làm sạch giỏ trước khi bấm link, bấm link rồi mua ngay trong phiên đó, không mở thêm video/live của sản phẩm đó trước khi thanh toán.</p></details>
    <details><summary>Dùng voucher có mất hoàn tiền không?</summary>
    <p>Không. Bạn vẫn áp mã giảm giá, freeship như thường. Tiền hoàn tính trên giá bạn thanh toán thực tế (giá sau khi áp voucher), nên dùng voucher càng nhiều thì giá cuối càng thấp và tiền hoàn tính theo giá đó.</p></details>
    <details><summary>Rút tiền thế nào?</summary>
    <p>Khi số dư "Khả dụng" từ ${fmtVND(minW)} trở lên, bạn yêu cầu rút ngay trên trang Tài khoản — mỗi lần rút là rút toàn bộ số dư khả dụng, về ngân hàng / MoMo / ZaloPay. Trong lúc đang có 1 yêu cầu rút chờ xử lý thì không gửi thêm yêu cầu khác được. Admin sẽ nhắn tin xác nhận thông tin trước khi chuyển khoản.</p></details>
    <details><summary>Link đổi rồi nhưng không thấy số tiền hoàn ước tính?</summary>
    <p>Số tiền ước tính chỉ hiện khi sản phẩm có trong danh sách deal của web (hoặc khi bạn nhập giá sản phẩm vào ô đổi link). Với sản phẩm ngoài deal, bạn cứ mua qua link hoàn tiền rồi gửi mã đơn — admin sẽ đối chiếu báo cáo affiliate và duyệt số tiền hoàn thực tế cho bạn.</p></details>
    <p class="mt"><a class="btn" href="/">Về trang chủ</a></p>
    </div></main>`,
  });
}

function authPage({ settings, tab = 'register', error = '', msg = '' }) {
  if (tab === 'zalo') tab = 'register';
  const tabs = [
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

module.exports = { layout, homePage, authPage, rulesPage, converterBox, dealCard, esc, fmtVND, fmtDate, CSS, commissionFactor, orderStatusLabel };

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
  ${wallet.debt > 0 ? `<div class="error">Bạn đang nợ ${fmtVND(wallet.debt)} do trả hàng/huỷ đơn — khoản nợ sẽ tự trừ vào lần rút tiền sau, bạn không cần chuyển tiền lại.</div>` : ''}
  </div>`;
}

function orderSteps(order) {
  // 4 steps: Đã gửi đơn → Chờ duyệt → Đang giữ → Khả dụng
  if (order.status === 'cancelled' || order.status === 'rejected') {
    const reason = order.cancel_reason || order.reject_reason;
    return `<p class="muted">Đơn này đã huỷ${reason ? ': ' + esc(reason) : ''}.</p>`;
  }
  const stage =
    order.status === 'pending' ? 1
    : order.status === 'holding' ? 2
    : 3;
  const steps = ['Đã gửi đơn', 'Chờ duyệt', 'Đang giữ', 'Khả dụng'];
  let extra = '';
  if (order.status === 'withdrawing') extra = '<p class="muted">Đơn đang nằm trong yêu cầu rút chờ admin chuyển tiền.</p>';
  if (order.status === 'withdrawn') extra = '<p class="muted">Tiền hoàn của đơn này đã được rút.</p>';
  if (order.gross_commission) {
    extra += `<p class="muted">Hoa hồng gốc từ sàn ${fmtVND(order.gross_commission)} · bạn nhận ${fmtVND(order.cashback)}</p>`;
  }
  return `<div class="tracker">${steps
    .map((s, i) => {
      const cls = i < stage ? 'done' : i === stage ? 'now' : '';
      return `<div class="tstep ${cls}">${s}</div>`;
    })
    .join('')}</div>
  ${extra}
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
    const factor = commissionFactor(settings);
    const dealOptions = deals
      .map((d) => `<option value="${d.id}">${esc(d.title)}${d.cashback_percent != null ? ' — HH ' + Number(d.cashback_percent) + '%' : ''}</option>`)
      .join('');
    const ordersHtml = orders.length
      ? orders.map((o) => {
          const [label, cls] = orderStatusLabel(o);
          const cash = o.status === 'pending' && !o.cashback
            ? '<span class="muted">Chờ admin nhập hoa hồng</span>'
            : `<b>${fmtVND(o.cashback)}</b>`;
          return `<div class="card" style="margin:10px 0">
          <div class="row"><b>Mã đơn ${esc(o.order_code)}</b><span class="badge b-${cls}">${label}</span>
          <span style="margin-left:auto">${cash}</span></div>
          <p class="muted">Tổng tiền ${fmtVND(o.total)}${o.deal_title ? ` · Deal: ${esc(o.deal_title)}` : ''}</p>
          ${o.status === 'pending' ? `<div class="mt"><button class="btn small ghost" type="button" onclick="editOrderLink(${o.id})">Bổ sung link sản phẩm</button></div>` : ''}
          ${orderSteps(o)}
        </div>`;
        }).join('')
      : '<p class="muted">Bạn chưa gửi đơn nào.</p>';
    const videoUrl = settings.tutorial_video_url || '';
    section = `<div class="card"><h2>Gửi mã đơn hàng nhận hoàn tiền</h2>
      <form novalidate onsubmit="return submitOrder(event)">
        <label>Mã đơn hàng Shopee</label>
        <input id="odCode" required placeholder="Ví dụ: 261202RG9MMCP1">
        <label>Tổng tiền đơn (đ)</label>
        <input id="odTotal" required type="number" min="1" step="1" placeholder="Ví dụ: 500000">
        <input id="odProductUrl" type="hidden">
        <p class="hint" id="odEstimate"></p>
        <div class="mt"><button class="btn block" type="submit">Gửi mã đơn</button></div>
      </form>
      <div id="odErr"></div>
      <p class="hint">Web tự lấy link sản phẩm bạn đã đổi/mua trên web để tính tiền hoàn ước tính (bạn nhận 80% hoa hồng sau thuế + phí).</p>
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
    let estTimer = null;
    function estCashback(){
      clearTimeout(estTimer);
      const total = Number(document.getElementById('odTotal').value || 0);
      const url = document.getElementById('odProductUrl').value.trim();
      const el = document.getElementById('odEstimate');
      if (!url || total < 1000) { el.textContent = 'Nhập tổng tiền và dán link sản phẩm để xem tiền hoàn ước tính.'; return; }
      el.textContent = 'Đang tính tiền hoàn ước tính…';
      estTimer = setTimeout(async () => {
        try {
          const r = await fetch('/api/estimate-cashback', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ product_url: url, total }) });
          const d = await r.json();
          el.textContent = d.cashback ? '💰 Tiền hoàn ước tính: ~' + d.cashback.toLocaleString('vi-VN') + 'đ (bạn nhận 80% hoa hồng sau thuế + phí)' : 'Chưa tính được hoa hồng của sản phẩm này, admin sẽ đối chiếu và duyệt số tiền hoàn thực tế.';
        } catch { el.textContent = 'Chưa tính được lúc này, admin sẽ đối chiếu và duyệt số tiền hoàn thực tế.'; }
      }, 600);
    }
    document.getElementById('odTotal').addEventListener('input', estCashback);
    document.getElementById('odProductUrl').addEventListener('input', estCashback);
    try {
      const savedUrl = localStorage.getItem('lastProductUrl');
      const savedPrice = localStorage.getItem('lastProductPrice');
      if (savedUrl && !document.getElementById('odProductUrl').value) document.getElementById('odProductUrl').value = savedUrl;
      if (savedPrice && !document.getElementById('odTotal').value) document.getElementById('odTotal').value = savedPrice;
      if (savedUrl) estCashback();
    } catch (e) {}
    
    async function editOrderLink(id){
      const url = prompt('Dán link sản phẩm Shopee bạn đã mua để web tự tính tiền hoàn:');
      if (!url) return;
      const r = await fetch('/api/orders/product-link', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ id, product_url: url }) });
      const d = await r.json();
      if (!d.ok) return alert(d.error);
      alert('Tiền hoàn ước tính: ' + d.cashback.toLocaleString('vi-VN') + 'đ');
      location.reload();
    }
    async function submitOrder(e){ e.preventDefault();
      const r = await fetch('/api/orders', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ order_code: document.getElementById('odCode').value, total: document.getElementById('odTotal').value, product_url: document.getElementById('odProductUrl').value }) });
      const d = await r.json();
      if (!d.ok) { document.getElementById('odErr').innerHTML = '<div class="error">'+d.error+'</div>'; return false; }
      location.reload();
    }
    </script>`;
  } else if (tab === 'rut') {
    const hasPendingWd = withdrawals.some((w) => w.status === 'pending');
    const payout = Math.max(0, wallet.available - wallet.debt);
    const wdHtml = withdrawals.length
      ? `<table><tr><th>Ngày</th><th>Số tiền</th><th>Nhận qua</th><th>Trạng thái</th></tr>${withdrawals.map((w) => `<tr><td>${fmtDate(w.created_at)}</td><td>${fmtVND(w.amount)}</td><td>${w.method === 'bank' ? 'Ngân hàng' : w.method === 'momo' ? 'MoMo' : 'ZaloPay'}<br><span class="muted">${esc(w.account_name)} — ${esc(w.account_number)}${w.bank_name ? ' (' + esc(w.bank_name) + ')' : ''}</span></td><td><span class="badge b-${w.status === 'paid' ? 'paid' : w.status === 'rejected' ? 'rejected' : 'pending'}">${w.status === 'paid' ? 'Đã chuyển' : w.status === 'rejected' ? 'Đã từ chối' : 'Đang chờ'}</span>${w.note ? `<br><span class="muted">${esc(w.note)}</span>` : ''}</td></tr>`).join('')}</table>`
      : '<p class="muted">Bạn chưa có yêu cầu rút tiền nào.</p>';
    section = `<div class="card"><h2>Rút tiền về tài khoản</h2>
      <p class="muted">Số dư khả dụng: <b>${fmtVND(wallet.available)}</b>${wallet.debt > 0 ? ` · Nợ cần trừ: <b>${fmtVND(wallet.debt)}</b>` : ''} · Thực nhận khi rút: <b>${fmtVND(payout)}</b> · Rút tối thiểu ${fmtVND(Number(settings.min_withdrawal || 20000))}</p>
      <p class="hint">Mỗi lần yêu cầu là rút <b>toàn bộ</b> số dư khả dụng (không rút một phần)${wallet.debt > 0 ? ', đã trừ nợ do trả hàng/huỷ đơn' : ''}.</p>
      ${hasPendingWd ? '<div class="error">Bạn đang có 1 yêu cầu rút chờ xử lý. Vui lòng chờ admin xử lý xong rồi gửi yêu cầu mới nhé.</div>' : ''}
      <form onsubmit="return requestWithdrawal(event)">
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
        <div class="mt"><button class="btn block" type="submit" ${hasPendingWd ? 'disabled' : ''}>Rút toàn bộ ${fmtVND(payout)}</button></div>
      </form>
      <div id="wdErr"></div>
    </div>
    <div class="card"><h2>Lịch sử rút tiền</h2>${wdHtml}</div>
    <script>
    async function requestWithdrawal(e){ e.preventDefault();
      const r = await fetch('/api/withdrawals', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ method: document.getElementById('wdMethod').value, account_name: document.getElementById('wdName').value, account_number: document.getElementById('wdNumber').value, bank_name: document.getElementById('wdBank').value }) });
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
    const factor = commissionFactor(settings);
    section = converterBox(settings) + `<div class="card"><h2>Deal hoàn tiền hôm nay</h2>
      ${deals.length ? deals.map((d) => dealCard(d, user, factor)).join('') : '<p class="muted">Chưa có deal nào được đăng…</p>'}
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
    <div class="card" style="padding:10px 14px;margin:10px 0;width:fit-content;max-width:100%"><div class="row">${user.avatar_url ? `<img class="avatar" src="${esc(user.avatar_url)}" alt="">` : ''}<div><b>Xin chào ${esc(user.name)}</b><br><span class="muted">${user.phone ? esc(user.phone) : 'Chưa có số điện thoại'}</span></div></div></div>
    ${walletStrip(wallet, settings)}
    <div class="card"><div class="handbook"><span>📒 <b>Sổ tay hoàn tiền</b></span><span class="pill">Bạn nhận: ${Number(settings.customer_share || 80)}%</span><span class="pill">Rút từ: ${fmtVND(Number(settings.min_withdrawal || 20000))}</span><span class="pill">Sàn hỗ trợ: Shopee · TikTok Shop · Lazada (sắp có)</span><a href="/quy-dinh">Xem đầy đủ →</a></div></div>
    <div class="tabs">${tabsHtml}</div>
    ${section}
    </main>`,
  });
}

// ---- Admin panel ----
function adminPage(admin, settings) {
  const s = admin.stats;
  const orderRows = admin.orders.map((o) => {
    const [label, cls] = orderStatusLabel(o);
    const reason = o.cancel_reason || o.reject_reason;
    const grossLine = o.gross_commission ? `<br><span class="muted">HH gốc ${fmtVND(o.gross_commission)}</span>` : '';
    const action =
      o.status === 'pending'
        ? `<button class="btn small" onclick="decideOrder(${o.id}, true, ${Number(o.cashback) || 0})">Duyệt đơn</button> <button class="btn small ghost" onclick="decideOrder(${o.id}, false)">Từ chối</button>`
        : ['holding', 'available', 'withdrawn'].includes(o.status)
          ? `<button class="btn small ghost" onclick="cancelOrder(${o.id})">Huỷ đơn</button>`
          : o.status === 'withdrawing' ? '<span class="muted">Đang chờ rút</span>' : '';
    return `<tr>
    <td>${fmtDate(o.created_at)}<br><span class="muted">${esc(o.user_name || '')} · ${esc(o.user_phone || '')}</span></td>
    <td>${esc(o.order_code)}<br><span class="muted">Tổng ${fmtVND(o.total)}</span></td>
    <td>${o.cashback ? fmtVND(o.cashback) : '<span class="muted">Chưa nhập HH</span>'}${grossLine}</td>
    <td><span class="badge b-${cls}">${label}</span>${reason ? `<br><span class="muted">${esc(reason)}</span>` : ''}${o.available_at && o.status === 'holding' ? `<br><span class="muted">Khả dụng ${fmtDate(o.available_at)}</span>` : ''}</td>
    <td>${action}</td>
  </tr>`;
  }).join('');
  const wdRows = admin.withdrawals.map((w) => `<tr>
    <td>${fmtDate(w.created_at)}<br><span class="muted">${esc(w.user_name || '')} · ${esc(w.user_phone || '')}</span></td>
    <td>${fmtVND(w.amount)}</td>
    <td>${w.method === 'bank' ? 'Ngân hàng' : w.method === 'momo' ? 'MoMo' : 'ZaloPay'}<br><span class="muted">${esc(w.account_name)} — ${esc(w.account_number)}${w.bank_name ? ' (' + esc(w.bank_name) + ')' : ''}</span></td>
    <td><span class="badge b-${w.status === 'paid' ? 'paid' : w.status === 'rejected' ? 'rejected' : 'pending'}">${w.status === 'paid' ? 'Đã chuyển' : w.status === 'rejected' ? 'Đã từ chối' : 'Đang chờ'}</span>${w.note ? `<br><span class="muted">${esc(w.note)}</span>` : ''}</td>
    <td>${w.status === 'pending' ? `<button class="btn small" onclick="decideWithdrawal(${w.id}, true)">Đã chuyển tiền</button> <button class="btn small ghost" onclick="decideWithdrawal(${w.id}, false)">Từ chối</button>` : ''}</td>
  </tr>`).join('');
  const dealRows = admin.deals.map((d) => `<tr>
    <td>${esc(d.title)}<br><span class="muted">${esc(d.shopee_url)}</span></td>
    <td>${d.cashback_percent != null ? 'HH ' + Number(d.cashback_percent) + '%' : '—'}${d.price != null ? '<br><span class="muted">Giá ' + fmtVND(Number(d.price)) + '</span>' : ''}</td>
    <td>${d.clicks || 0}</td>
    <td>${d.active ? 'Đang hiện' : 'Đã ẩn'}</td>
    <td><button class="btn small ghost" onclick="deleteDeal(${d.id})">Xóa</button></td>
  </tr>`).join('');
  const userRows = admin.users.map((u) => `<tr>
    <td>${u.avatar_url ? `<img class="avatar" style="width:28px;height:28px" src="${esc(u.avatar_url)}" alt="">` : ''} ${esc(u.name)}${u.is_admin ? ' (admin)' : ''}</td>
    <td>${esc(u.phone || '—')}</td>
    <td>${fmtVND(u.pending + u.holding + u.matured)}</td>
    <td>${u.is_active ? 'Đang mở' : 'Đã khóa'}</td>
    <td><button class="btn small ghost" onclick="resetUserPassword(${u.id})">Đặt lại mật khẩu</button> ${!u.is_admin ? `<button class="btn small ghost" onclick="setUserActive(${u.id}, ${u.is_active ? 'false' : 'true'})">${u.is_active ? 'Khóa' : 'Mở khóa'}</button>` : ''}</td>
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
      <a href="/tai-khoan?tab=quantri&ofilter=cancelled" class="${admin.ofilter === 'cancelled' ? 'on' : ''}">Đã huỷ</a>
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
      <label>Giá sản phẩm (đ, không bắt buộc — để ước tính tiền hoàn khi đổi link)</label>
      <input id="dlPrice" type="number" min="0" step="1000" placeholder="Ví dụ: 221000">
      <label>Tỉ lệ hoa hồng gốc của sản phẩm % (HH từ sàn, để trống nếu chưa biết)</label>
      <input id="dlRate" type="number" min="0" max="50" step="0.5" placeholder="Ví dụ: 16">
      <p class="hint">Khách nhận = hoa hồng gốc × 0,684 (sau thuế 10% + phí 5%, khách nhận 80%).</p>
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
      <h3>Cách tính hoa hồng (theo quy định Săn Hoàn Tiền)</h3>
      <p class="hint">Khách nhận = hoa hồng gốc từ sàn × (1 − thuế) × (1 − phí) × tỉ lệ khách nhận. Mặc định: 0,90 × 0,95 × 0,80 = 0,684.</p>
      <label>Tỉ lệ khách nhận (%) — phần hoa hồng khách được nhận</label>
      <input id="stShare" type="number" min="0" max="100" step="1" value="${esc(settings.customer_share || 80)}">
      <label>Thuế (%) — trừ trên hoa hồng gốc</label>
      <input id="stTax" type="number" min="0" max="50" step="0.5" value="${esc(settings.tax_rate || 10)}">
      <label>Phí vận hành (%) — trừ trên phần đã trừ thuế</label>
      <input id="stFee" type="number" min="0" max="50" step="0.5" value="${esc(settings.fee_rate || 5)}">
      <label>Ngưỡng đơn lớn (đ tiền hoàn của khách) — từ mức này giữ thêm ngày</label>
      <input id="stLargeTh" type="number" min="0" step="10000" value="${esc(settings.large_threshold || 100000)}">
      <label>Số ngày giữ thêm cho đơn lớn</label>
      <input id="stLargeDays" type="number" min="0" max="60" value="${esc(settings.large_hold_extra_days || 12)}">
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
      <div class="row"><input id="stZaloSecret" type="password" autocomplete="new-password" placeholder="${settings.zalo_secret_set ? '•••••••• (đã lưu — để trống nếu không đổi)' : 'Dán App Secret từ developers.zalo.me'}" style="flex:1"><button class="btn small" type="button" onclick="const i=document.getElementById('stZaloSecret'); i.type = i.type==='password' ? 'text' : 'password'; this.textContent = i.type==='password' ? 'Hiện' : 'Ẩn';">Hiện</button></div>
      <p class="hint">${settings.zalo_secret_set ? 'App Secret đã được lưu — đăng nhập Zalo đang bật. Bấm "Hiện" để xem lại secret trước khi lưu.' : 'Chưa có App Secret — đăng nhập Zalo chưa bật.'}</p>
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
  async function decideOrder(id, approve, estimatedCashback){
    if (approve && estimatedCashback > 0) {
      if (!confirm('Duyệt đơn với tiền hoàn tự tính ' + estimatedCashback.toLocaleString('vi-VN') + 'đ?')) return;
      const d = await postJson('/api/admin/decide-order', { id, approve: true });
      if (!d.ok) return alert(d.error);
      location.reload();
      return;
    }
    if (approve) {
      const grossStr = prompt('Nhập hoa hồng gốc từ sàn (đ) — xem báo cáo affiliate Shopee:');
      if (grossStr === null) return;
      const gross = Number(String(grossStr).replace(/[^0-9]/g, ''));
      let payload = { id, approve: true };
      if (gross > 0) {
        payload.gross_commission = gross;
      } else {
        const cbStr = prompt('Không có hoa hồng gốc? Nhập trực tiếp số tiền hoàn cho khách (đ):');
        if (cbStr === null) return;
        const cb = Number(String(cbStr).replace(/[^0-9]/g, ''));
        if (!cb || cb <= 0) return alert('Bạn nhập số tiền hoàn chưa đúng.');
        payload.cashback = cb;
      }
      const d = await postJson('/api/admin/decide-order', payload);
      if (!d.ok) return alert(d.error);
      location.reload();
      return;
    }
    const reason = prompt('Lý do từ chối đơn này:') || '';
    const d = await postJson('/api/admin/decide-order', { id, approve, reason });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function addOrderLink(id){
    const url = prompt('Dán link sản phẩm Shopee khách đã mua để web tự tính tiền hoàn:');
    if (!url) return;
    const d = await postJson('/api/admin/order-link', { id, product_url: url });
    if (!d.ok) return alert(d.error);
    alert('Web đã tự tính tiền hoàn: ' + d.cashback.toLocaleString('vi-VN') + 'đ');
    location.reload();
  }
  async function cancelOrder(id){
    const reason = prompt('Lý do huỷ đơn này (trả hàng / huỷ đơn):');
    if (reason === null) return;
    const d = await postJson('/api/admin/cancel-order', { id, reason: reason || 'Khách trả hàng / huỷ đơn' });
    if (!d.ok) return alert(d.error);
    if (d.debt) alert('Đơn này đã được rút tiền nên đã ghi nợ ' + d.debt.toLocaleString('vi-VN') + 'đ cho khách (tự trừ vào lần rút sau).');
    location.reload();
  }
  async function decideWithdrawal(id, paid){
    const note = paid ? '' : (prompt('Ghi chú khi từ chối:') || '');
    const d = await postJson('/api/admin/decide-withdrawal', { id, paid, note });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function saveDeal(e){ e.preventDefault();
    const d = await postJson('/api/admin/deals', { title: document.getElementById('dlTitle').value, shopee_url: document.getElementById('dlUrl').value, image_url: document.getElementById('dlImg').value, cashback_percent: document.getElementById('dlRate').value || null, price: document.getElementById('dlPrice').value || null });
    if (!d.ok) { document.getElementById('dlErr').innerHTML = '<div class="error">'+d.error+'</div>'; return false; }
    location.reload();
  }
  async function deleteDeal(id){
    if (!confirm('Xóa deal này?')) return;
    const d = await postJson('/api/admin/delete-deal', { id });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function resetUserPassword(id){
    const password = prompt('Nhập mật khẩu mới cho thành viên này (tối thiểu 6 ký tự):');
    if (!password) return;
    const d = await postJson('/api/admin/reset-user-password', { id, password });
    if (!d.ok) return alert(d.error);
    alert('Đã đặt lại mật khẩu. Hãy gửi mật khẩu mới cho khách.');
  }
  async function setUserActive(id, active){
    const d = await postJson('/api/admin/set-user-active', { id, active });
    if (!d.ok) return alert(d.error);
    location.reload();
  }
  async function saveSettings(e){ e.preventDefault();
    const d = await postJson('/api/admin/settings', {
      customer_share: document.getElementById('stShare').value,
      tax_rate: document.getElementById('stTax').value,
      fee_rate: document.getElementById('stFee').value,
      large_threshold: document.getElementById('stLargeTh').value,
      large_hold_extra_days: document.getElementById('stLargeDays').value,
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
