# ZerotoHero trên Android

Ứng dụng dùng Capacitor 6, giao diện React và bộ nhớ cục bộ. Đăng nhập
Quizlet chạy trong WebView và có thể phụ thuộc vào nhà cung cấp đăng nhập.
Phát âm dùng dịch vụ chuyển văn bản thành giọng nói trên thiết bị.

## Dựng APK trên Windows

Cài các phụ thuộc theo [README chính](../../README.md). Chuẩn bị Android
SDK 34 với Build Tools, đặt `ANDROID_HOME` hoặc `ANDROID_SDK_ROOT`, và đặt
`JAVA_HOME` tới JDK 17. Chạy từ thư mục gốc của dự án.

```powershell
pnpm test:android
pnpm build:android -Debug
pnpm build:android
```

Lệnh có `-Debug` tạo APK thử nghiệm. Lệnh cuối tạo
`dist-release/ZerotoHero-Android-unsigned.apk`. Cả hai đồng bộ giao diện
qua Capacitor, chạy kiểm thử Java và Android Lint. Để phát hành, dùng
`apksigner` của Android Build Tools ký APK bằng khóa riêng của dự án,
rồi kiểm tra bằng `apksigner verify --verbose`. Giữ khóa và mật khẩu ngoài Git.

## Cập nhật và kiểm thử

Bản cài thử và bản phát hành có thể dùng chữ ký khác nhau. Sao lưu dữ liệu
trước khi gỡ ứng dụng vì thao tác này có thể xóa dữ liệu cục bộ.
Kiểm thử tự động dùng dữ liệu mẫu. Đăng nhập thực tế, xác minh tài khoản và
phát âm cần được kiểm tra riêng trên thiết bị.
