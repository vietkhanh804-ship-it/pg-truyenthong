// Điền 2 giá trị lấy từ Supabase > Project Settings > API (hoặc Data API).
// "anon public key" được phép công khai: bảng dữ liệu đã khoá, chỉ gọi được các hàm có kiểm tra đăng nhập.
window.CONFIG = {
  SUPABASE_URL: "https://YOUR-PROJECT.supabase.co",
  SUPABASE_ANON_KEY: "YOUR-ANON-KEY"
};
