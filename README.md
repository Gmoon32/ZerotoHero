# ZerotoHero

Học từ vựng trên Windows và Android bằng thẻ ghi nhớ, luyện viết, trắc nghiệm,
ghép thẻ và trò chơi rắn săn từ. Bạn có thể tạo học phần, nhập nội dung từ
Quizlet khi có quyền truy cập và ôn lại các học phần đã lưu khi ngoại tuyến.

## Tải và cài đặt

[Tải bản mới nhất trên GitHub Releases](https://github.com/Gmoon32/ZerotoHero/releases/latest).

| Thiết bị | Gói tải | Cách chạy |
| --- | --- | --- |
| Windows x64 | `ZerotoHero-WebView2-Windows-x64-*.zip` | Giải nén toàn bộ rồi mở `ZerotoHero-WebView2/ZerotoHero.exe`. |
| Android | `ZerotoHero-Android-*.apk` | Mở APK trên thiết bị và làm theo hướng dẫn cài đặt. |

Windows cần WebView2 Evergreen Runtime. Tính năng đồng bộ dùng Chrome hoặc
Edge trên máy. Bản Windows chưa có chữ ký số Authenticode. Có thể kiểm tra
mã SHA-256 bằng `Get-FileHash` trong PowerShell và so với `SHA256SUMS.txt`
trên trang phát hành.

Nếu đang dùng APK thử nghiệm ký bằng khóa debug, hãy sao lưu dữ liệu trước
khi đổi sang bản phát hành. Android có thể yêu cầu gỡ ứng dụng cũ khi hai
chữ ký khác nhau. Xem [hướng dẫn Android](apps/mobile/README.md).

## Dữ liệu và tài khoản

Học phần và tiến độ được lưu trên thiết bị. Đăng nhập và nhập từ Quizlet
cần kết nối mạng và có thể cần bước xác minh trong trình duyệt. Khi nhập
xong, ứng dụng Windows đóng trình duyệt đồng bộ do ứng dụng mở. Cửa sổ
xem trước chạy ẩn có thể được giữ lại tối đa 60 giây để nhập nhanh hơn.

Trên Windows, thư mục `%APPDATA%\@quizlet\desktop` có thể chứa phiên đăng
nhập. Không chia sẻ thư mục hồ sơ, cookie, bản sao lưu cá nhân hoặc nhật ký
chưa kiểm tra khi báo lỗi. Chức năng kiểm tra cập nhật truy vấn GitHub Releases.
ZerotoHero là dự án độc lập, không liên kết với Quizlet.

## Sao chép từ vựng

Trong **Thuật ngữ trong học phần**, bấm **Sao chép tất cả** rồi chọn
**Chỉ tiếng Anh** hoặc **Tiếng Anh và bản dịch**. Mỗi thẻ chiếm một dòng.
Ở dạng song ngữ, dấu tab tách từ và nghĩa thành hai cột khi dán vào bảng tính.
Ứng dụng sao chép theo thứ tự gốc của cả học phần, kể cả khi bạn đang tìm
kiếm hoặc lọc thẻ đã đánh dấu. Các nhãn từ loại và phiên âm do ứng dụng
thêm chỉ hiện trên màn hình.

## Từ loại tiếng Anh

Trong **Thuật ngữ trong học phần**, nhãn bên trái cho biết từ loại.
Rê chuột lên nhãn để xem tên tiếng Việt và các từ loại khác nếu có.

| Nhãn | Ý nghĩa | Ví dụ |
| --- | --- | --- |
| N, V | Danh từ, động từ | education, learn |
| ADJ, ADV | Tính từ, trạng từ | beautiful, quickly |
| NP, VP | Cụm danh từ, cụm động từ | area of specialization, skip breakfast |
| PHR V | Động từ đi với tiểu từ | give up |
| idiom | Thành ngữ | break the ice |

Ứng dụng ưu tiên ghi chú từ loại ở đầu hoặc cuối thuật ngữ, rồi đến đầu
phần nghĩa. Ví dụ, **book (v.)** hiện thành **V book** và **book (n./v.)**
hiện thành **N/V book**. Ứng dụng giữ thứ tự nhãn trên thẻ và sao chép
nguyên văn. Nếu thẻ thiếu ghi chú, ứng dụng dùng từ loại đầu tiên
trong từ điển hoặc suy đoán loại cụm từ theo cấu trúc. Nhãn có thể khác
nghĩa bạn đang học. Các mục chưa nhận diện được sẽ để trống nhãn.

Ứng dụng tra cứu ngoại tuyến trong `packages/ui/public/english-pos.json`.
Tệp này được tạo từ [en-lexicon](https://github.com/FinNLP/en-lexicon) và
[English idioms](https://github.com/baiango/english_idioms).
[Giấy phép và phiên bản nguồn](packages/ui/public/licenses/english-pos.txt)
đi kèm bản dựng. Để tạo lại dữ liệu, chạy `uv run --frozen python scripts/build-english-pos.py`
khi có mạng.

## Phiên âm tiếng Anh

Trong **Thuật ngữ trong học phần**, IPA Anh–Mỹ tự hiện cạnh từ tiếng Anh.
Di chuột lên IPA để xem cách đọc khác nếu có. Với cụm từ, ứng dụng dùng
dấu chấm phẩy để ngăn cách phiên âm của từng từ.
Với một số từ có cách đọc thay đổi theo từ loại, ứng dụng ưu tiên cách
đọc phù hợp với nhãn đầu tiên. Chẳng hạn, **record** dùng /ˈrɛkɚd/ khi là
danh từ và /rɪˈkɔrd/ khi là động từ. Cách đọc được chọn từ các biến thể
IPA có sẵn trong ứng dụng. Từ loại không xác định được mọi khác biệt
về nghĩa hoặc thì của động từ.
Trọng âm và cách nối âm trong câu có thể khác. Nếu có
từ chưa tra được, ứng dụng để trống phần IPA của cả cụm. Phiên âm chỉ dùng
để hiển thị. Nút loa trong danh sách chỉ đọc phần từ vựng đã tách nhãn.
Giọng đọc do thiết bị cung cấp và có thể chọn cách đọc khác phiên âm
đang hiển thị. Tìm kiếm và sao chép vẫn dùng nội dung thẻ gốc.

Tra cứu hoạt động ngoại tuyến với 126.052 mục từ trong
`packages/ui/public/english-ipa.json`. Tệp chứa riêng trường `w` của
[`data/dict.json` từ English to IPA](https://github.com/dimatretyak/english-to-ipa/tree/26a0e715f152ee4fdaf1d4d9425d63299d187963),
chuyển từ [CMUdict](https://github.com/cmusphinx/cmudict).
[Giấy phép](packages/ui/public/licenses/cmudict-LICENSE.txt) được đóng gói cùng ứng dụng.

## Phát triển

Mã giao diện React/Vite nằm trong `packages/ui`. Ứng dụng Windows ghép
WebView2 và C++ với tiến trình Node.js trong `apps/webview2`. Android dùng
Capacitor 6 trong `apps/mobile`. Hai nền tảng chia sẻ các gói trong `packages`.

Dùng Node.js 22.13+ và pnpm 11.8.0. Trên Windows cần thêm uv để chuẩn bị
Python, CMake, Ninja và bộ công cụ C++ cục bộ.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm lint
pnpm test:update
pnpm test:android
pnpm build
```

Để chạy và đóng gói trên Windows x64, thực hiện lần lượt các lệnh dưới đây.
`setup:native` tải công cụ vào thư mục dự án. Đóng ứng dụng trước khi dựng lại.

```powershell
pnpm setup:native
pnpm package:webview2
pnpm test:native
pnpm start
```

Tệp ZIP và thư mục chạy trực tiếp được tạo trong `dist-release/`. Xem
[hướng dẫn dựng APK](apps/mobile/README.md) để chuẩn bị Android.
Workflow GitHub Actions chạy thủ công và chỉ tạo các gói để kiểm tra.
APK đầu ra cần được ký riêng trước khi phát hành.

### Kiểm tra bổ sung

- Sau `pnpm build`, chạy `node scripts/test-fetch-regression.mjs` để kiểm tra
  đồng bộ với phản hồi giả lập và hồ sơ tạm.
- Sau khi dựng bản Windows, chạy `node scripts/test-native-sidecar.mjs`
  để kiểm tra tiến trình dữ liệu bằng kho học phần tạm.
- Chạy `pnpm dev:ui` ở cổng 5173, sau đó chạy `pnpm test:ui` và `pnpm test:games`
  trong cửa sổ khác. Các bài kiểm tra giao diện dùng Edge.
- Có thể kiểm tra TypeScript trong Docker bằng `docker build -t zth-checks .`
  và `docker run --rm zth-checks`. Dựng ứng dụng Windows cần máy Windows x64.

### Thành phần bên thứ ba

Giấy phép từ điển và biểu tượng Lucide nằm trong
[thư mục giấy phép giao diện](packages/ui/public/licenses). Giấy phép phông
chữ nằm [cạnh các tệp phông chữ](packages/ui/src/assets/fonts).
Bản Windows kèm [thông báo của WebView2 và Node.js](apps/webview2/licenses).
