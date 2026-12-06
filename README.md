# Web Hoàn Tiền Shopee

Hệ thống hoàn tiền khi mua sắm trên Shopee, có tài khoản thành viên. Khách
đổi link Shopee sang link affiliate của chủ web, mua hàng như thường, gửi mã
đơn để nhận hoàn tiền vào ví, rút về ngân hàng / MoMo / ZaloPay.

- Hoàn mặc định **5%** giá trị đơn (deal riêng có tỉ lệ riêng)
- Tiền hoàn giữ **15 ngày** sau khi duyệt rồi mới khả dụng
- Rút tối thiểu **20.000đ**
- Đăng nhập bằng **Zalo OAuth thật** (lấy tên + ảnh đại diện từ tài khoản Zalo)
  hoặc đăng ký bằng SĐT + mật khẩu. Tài khoản đầu tiên đăng ký là **admin**.

## Chạy thử ở máy của bạn

```bash
npm install
npm start
# Mở http://localhost:3000
```

Không có `DATABASE_URL` thì web dùng cơ sở dữ liệu Postgres trong bộ nhớ
(chỉ để chạy thử — tắt máy là mất dữ liệu). Để chạy thật ở máy, đặt
`DATABASE_URL` trỏ tới một Postgres thật.

## Đưa lên GitHub rồi triển khai trên Railway

### 1. Đẩy code lên GitHub

```bash
cd web-hoan-tien-shopee
git init
git add .
git commit -m "Web hoàn tiền Shopee"
git branch -M main
git remote add origin https://github.com/<ten-tai-khoan>/<ten-repo>.git
git push -u origin main
```

(Thay `<ten-tai-khoan>` và `<ten-repo>` bằng tài khoản và tên repo của bạn.
Không commit file `.env` — file này đã có trong `.gitignore`.)

### 2. Tạo project trên Railway

1. Vào https://railway.app → **New Project** → **Deploy from GitHub repo**,
   chọn repo vừa đẩy.
2. Railway tự nhận diện Dockerfile và build. Khi service chạy, bấm vào
   service → **Settings** → **Generate Domain** để có địa chỉ công khai,
   ví dụ `https://web-hoan-tien-shopee.up.railway.app`.
3. Thêm Postgres: trong project bấm **New** → **Database** → **Add
   Postgres**. Railway tự tạo biến `DATABASE_URL` và nối vào service web.
   (Service web sẽ tự khởi động lại và dùng Postgres thật.)
4. Đặt thêm biến môi trường trong service web (**Variables**):
   - `SESSION_SECRET` — một chuỗi dài ngẫu nhiên (bắt buộc nên đặt).
   - `PUBLIC_URL` — địa chỉ công khai ở bước 2
     (ví dụ `https://web-hoan-tien-shopee.up.railway.app`).
   - `ZALO_APP_ID` — `2622390155095485902` (đã có mặc định trong code).
   - `ZALO_APP_SECRET` — App Secret của app Zalo (xem bước 3).
   - `AFFILIATE_ID` — `an_17332580339` (đã có mặc định trong code).
5. Deploy lại service nếu Railway chưa tự deploy.

### 3. Bật đăng nhập Zalo trên địa chỉ mới

1. Vào https://developers.zalo.me → mở app **Hoàn Tiền Mua Sắm Online**.
2. Menu trái → **Đăng nhập bằng Zalo** → bật lên.
3. Khai báo **Callback URL** là: `<địa chỉ công khai>/auth/zalo/callback`
   (ví dụ `https://web-hoan-tien-shopee.up.railway.app/auth/zalo/callback`).
   Địa chỉ này cũng hiển thị sẵn trong web, mục **Quản trị → Cài đặt**,
   có nút Chép.
4. Lấy **App Secret** trong app Zalo (ô "Khóa bí mật của ứng dụng", bấm con
   mắt rồi bấm nút copy) và dán vào web, mục **Quản trị → Cài đặt**.
   App Secret chỉ lưu phía máy chủ, không bao giờ hiện ra ngoài.
   (Hoặc đặt biến `ZALO_APP_SECRET` trên Railway, xem bước 2.)

### 4. Dùng lần đầu

1. Mở địa chỉ công khai, đăng ký tài khoản đầu tiên — tài khoản này sẽ là
   **admin** (thấy mục **Quản trị**).
2. Trong **Quản trị → Cài đặt**: kiểm tra tỉ lệ hoàn, số ngày giữ, mức rút
   tối thiểu, mã affiliate, link video hướng dẫn.
3. Thêm deal trong **Quản trị → Quản lý deal** (link affiliate tự sinh từ
   link Shopee).
4. Gửi link công khai cho khách hàng (nhóm Zalo, Facebook…).

## Cách vận hành hằng ngày

- Khách gửi mã đơn → admin vào **Quản trị → Đơn hoàn tiền** đối chiếu với
  báo cáo affiliate Shopee rồi bấm **Duyệt đơn** (bắt đầu giữ 15 ngày) hoặc
  **Từ chối** kèm lý do.
- Khách rút tiền → admin vào **Quản trị → Yêu cầu rút tiền**, chuyển tiền
  rồi bấm **Đã chuyển tiền**.
- Web **không** nối API đơn hàng Shopee — admin duyệt đơn đối chiếu báo cáo
  affiliate Shopee, giống như trước đây.

## Lưu ý kỹ thuật

- Ảnh đại diện Zalo tải về lưu trong `public/avatars/` và đồng bộ mỗi lần
  đăng nhập. Ổ đĩa Railway là tạm thời — ảnh sẽ tải lại tự động khi khách
  đăng nhập lại, nên không mất dữ liệu quan trọng.
- Tài khoản đăng nhập bằng Zalo không có mật khẩu và Zalo không chia sẻ SĐT,
  nên khách tự thêm số liên hệ ở trang **Tài khoản** để admin chuyển tiền.
- Tài khoản Zalo kiểu cũ (gõ tên + SĐT, tạo trước khi có OAuth thật) vẫn
  đăng nhập được qua đường dẫn nhỏ trong tab **Bằng Zalo**.
