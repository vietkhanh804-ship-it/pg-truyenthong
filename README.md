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

### 3. Tạo tài khoản quản lý
1. Mở web, bấm **Đăng ký bằng mã nhân viên**, nhập mã quản lý (đã đặt ở bước 1.2) và đặt mật khẩu.
2. Vào tab **Cài đặt**, đặt **ngày bắt đầu** và **hashtag độc quyền**.
3. Copy link web gửi vào nhóm Zalo. Lần đầu, mỗi PG bấm **Đăng ký bằng mã nhân viên** và tự đặt mật khẩu.

## Danh sách PG lấy từ Google Sheet
- Danh sách PG được đọc từ Google Sheet đã đặt trong tab **Cài đặt** (mặc định là Sheet "Truyền Thông PG Kênh IND - KA").
- Sheet phải chia sẻ **Bất kỳ ai có đường liên kết đều xem được**.
- Dòng đầu tiên là tiêu đề, cần có cột **MÃ NHÂN VIÊN** và **PG**. Các cột Tên Shop, Tên Kênh, Kênh KA/IND, Link TikTok, Link Fanpage được nhận theo tên. Ghi chú để ở cột ngay sau Link Fanpage.
- Một ô mã có dạng `25013098 / 26015745` với tên `Minh Thư - Cẩm Tiên` sẽ được tách thành 2 tài khoản.
- Web tự đồng bộ mỗi khi quản lý mở trang, và mỗi khi có PG đăng ký bằng mã chưa có trong hệ thống. Muốn cập nhật ngay thì bấm **Đội ngũ → Đồng bộ ngay**.
- Xoá một PG khỏi Sheet thì PG đó không đăng nhập được nữa. Bài đã nộp vẫn được giữ.

## Sử dụng hằng ngày

**PG**
- **Hôm nay:** xem kịch bản, sao chép kịch bản (đã kèm hashtag bắt buộc), nộp link bài.
- **Bài của tôi:** xem trạng thái duyệt, cập nhật lượt xem mỗi chủ nhật.
- **Tài khoản:** đổi mật khẩu.

**Quản lý**
- **Tổng quan:** xem số liệu, sao chép tin nhắc cho PG chưa nộp và bảng xếp hạng để gửi Zalo.
- **Duyệt bài:** mở link, tick **Có hashtag**, bấm **Duyệt** hoặc **Không đạt** (kèm lý do). Có nút **Tải CSV**.
- **Đội ngũ:** xem tiến độ 30 ngày của từng PG, đồng bộ từ Google Sheet, **Đặt lại MK** khi PG quên mật khẩu (PG sẽ đăng ký lại), **Khoá** PG đã nghỉ.
- Tiến độ và bảng xếp hạng chỉ tính **bài đã duyệt**.

## Sửa kịch bản
Kịch bản 30 ngày nằm trong `js/scripts.js`. Sửa file đó và đẩy lên GitHub, web tự cập nhật.

## Thêm quản lý khác
Trong Supabase SQL Editor, chạy:
```sql
update employees set is_admin = true where ma_nv = lower('MÃ_NV');
```
