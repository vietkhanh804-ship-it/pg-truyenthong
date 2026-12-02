# Truyền Thông PG IND·KA

Web cho đội PG kênh IND và KA: PG đăng nhập bằng **mã nhân viên**, xem kịch bản 30 ngày và nộp link bài đăng. Quản lý duyệt bài, theo dõi tiến độ, nhắc việc qua Zalo.

- **Giao diện:** GitHub Pages (miễn phí)
- **Dữ liệu và đăng nhập:** Supabase (gói miễn phí)

## Cài đặt lần đầu (khoảng 15 phút)

### 1. Tạo cơ sở dữ liệu Supabase
1. Vào https://supabase.com, đăng nhập bằng GitHub, bấm **New project**. Region nên chọn **Southeast Asia (Singapore)**.
2. Mở file `supabase/schema.sql`. Ở **cuối file**, đổi `QL001` và `Quản lý truyền thông` thành **mã nhân viên và tên của bạn**. Đây là tài khoản quản lý.
3. Trong Supabase, mở **SQL Editor**, bấm **New query**, dán toàn bộ nội dung file vào rồi bấm **Run**.
4. Vào **Project Settings → API** (hoặc **Data API**), copy **Project URL** và **anon public key**.
5. Mở `js/config.js`, dán 2 giá trị đó vào.

> anon key được phép công khai. Các bảng dữ liệu đã bị khoá; mọi thao tác phải qua các hàm có kiểm tra đăng nhập.

### 2. Đưa lên GitHub Pages
1. Đẩy thư mục này lên một repo GitHub.
2. Trong repo, vào **Settings → Pages**, phần **Source** chọn **Deploy from a branch**, chọn nhánh `main`, thư mục `/ (root)`, rồi bấm **Save**.
3. Sau 1–2 phút, web chạy ở địa chỉ `https://<tên-github>.github.io/<tên-repo>/`.

### 3. Tạo tài khoản quản lý và nhập danh sách PG
1. Mở web, bấm **Đăng ký bằng mã nhân viên**, nhập mã quản lý (đã đặt ở bước 1.2) và đặt mật khẩu.
2. Vào tab **Đội ngũ**. Trong Excel, copy **dòng tiêu đề và các dòng PG**, dán vào khung **Nhập danh sách**, bấm **Xem trước** rồi **Lưu danh sách**.
   - Bắt buộc có cột **Mã NV** và **PG** (hoặc Họ tên). Các cột Tên Shop, Tên Kênh, Kênh KA/IND, Link TikTok, Link Fanpage, Ghi chú được nhận theo tên tiêu đề.
   - Định dạng cột Mã NV là **Text** để giữ số 0 ở đầu.
3. Vào tab **Cài đặt**, đặt **ngày bắt đầu** và **hashtag độc quyền**.
4. Copy link web gửi vào nhóm Zalo. Lần đầu, mỗi PG bấm **Đăng ký bằng mã nhân viên** và tự đặt mật khẩu.

## Sử dụng hằng ngày

**PG**
- **Hôm nay:** xem kịch bản, sao chép kịch bản (đã kèm hashtag bắt buộc), nộp link bài.
- **Bài của tôi:** xem trạng thái duyệt, cập nhật lượt xem mỗi chủ nhật.
- **Tài khoản:** đổi mật khẩu.

**Quản lý**
- **Tổng quan:** xem số liệu, sao chép tin nhắc cho PG chưa nộp và bảng xếp hạng để gửi Zalo.
- **Duyệt bài:** mở link, tick **Có hashtag**, bấm **Duyệt** hoặc **Không đạt** (kèm lý do). Có nút **Tải CSV**.
- **Đội ngũ:** xem tiến độ 30 ngày của từng PG, **Đặt lại MK** khi PG quên mật khẩu (PG sẽ đăng ký lại), **Khoá** PG đã nghỉ.
- Tiến độ và bảng xếp hạng chỉ tính **bài đã duyệt**.

## Sửa kịch bản
Kịch bản 30 ngày nằm trong `js/scripts.js`. Sửa file đó và đẩy lên GitHub, web tự cập nhật.

## Thêm quản lý khác
Trong Supabase SQL Editor, chạy:
```sql
update employees set is_admin = true where ma_nv = lower('MÃ_NV');
```
