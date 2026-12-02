# Kệ hàng thông minh tự động báo cáo mức tồn kho

Dự án mô phỏng 5 khay vòng đệm M3 trên Wokwi. Một ESP32 đọc 5 bộ load cell và HX711, hiển thị số lượng trên OLED và điều khiển đèn từng khay cùng còi cảnh báo. Node-RED xử lý số đo và tạo yêu cầu nhập hàng mô phỏng. Web App và Home Assistant hiển thị kết quả của từng khay.

| Cấu hình mặc định | Giá trị |
|---|---|
| Mã khay | `tray-demo-01` đến `tray-demo-05` |
| Khối lượng mỗi vòng đệm | 2,5 g |
| Sức chứa mỗi khay | 2.000 chiếc tương ứng 5 kg |
| Cảnh báo tồn thấp | Dưới 15% |
| Phục hồi | Từ 20% trở lên |

## Kiến trúc 4 tầng

| Tầng | Thành phần | Vai trò |
|---|---|---|
| Sensing | Load cell, HX711, ESP32 trong Wokwi | Đo tải, lọc số cân, điều khiển OLED, LED và còi |
| Network | Wi-Fi `Wokwi-GUEST`, MQTT, EMQX Cloud, Mosquitto | Truyền bản tin Wokwi qua EMQX Cloud và phát trạng thái nội bộ qua Mosquitto |
| Middleware | Node-RED | Kiểm tra dữ liệu, tính tồn kho, theo dõi kết nối và xử lý yêu cầu nhập hàng |
| Application | Web App và Home Assistant | Hiển thị tồn kho và trạng thái thiết bị. Web App đọc API HTTP, Home Assistant nhận MQTT |

Node-RED gửi lệnh cấu hình và tải mô phỏng xuống Wokwi qua EMQX Cloud. Home Assistant gửi xác nhận nhập hàng về Node-RED qua Mosquitto.

## Cấu trúc mã nguồn

| Đường dẫn | Nội dung |
|---|---|
| `Sensing/src/main.cpp` | Firmware ESP32 |
| `diagram.json`, `wokwi.toml`, `platformio.ini` | Sơ đồ mạch, cấu hình Wokwi và môi trường build |
| `Network` | Docker Compose, Mosquitto, cấu hình và CA của EMQX Cloud |
| `Middleware/middleware` | Flow Node-RED và logic tồn kho |
| `Middleware/test` | Kiểm thử xử lý dữ liệu và luồng nhập hàng |
| `Application/web` | Mã nguồn và bản build Web App |
| `Application/homeassistant` | Cấu hình MQTT và dashboard Home Assistant |

## Chạy dự án

Cần Docker Compose, VS Code, PlatformIO và Wokwi. Khi cần build lại Web App, dùng Node.js và npm.

1. Tạo hồ sơ MQTT cục bộ từ mẫu, rồi điền tài khoản MQTT của deployment EMQX Cloud vào `Network/mqtt/emqx.local.json`.

   ```powershell
   Copy-Item Network/mqtt/emqx.local.example.json Network/mqtt/emqx.local.json
   ```

2. Trong thư mục gốc, khởi động các dịch vụ.

   ```powershell
   docker compose -f Network/docker-compose.yml up -d
   ```

3. Build firmware từ terminal PlatformIO trong VS Code, rồi mở Command Palette và chọn **Wokwi: Start Simulator**. Build tạo `firmware.bin` và `firmware.elf` trong `Sensing/firmware`.

   ```powershell
   pio run -e esp32dev_wokwi
   ```

4. Mở [Node-RED](http://127.0.0.1:1880/), [Web App](http://127.0.0.1:1880/app/) và [Home Assistant](http://127.0.0.1:8123/inventory-dashboard/inventory). Sau khi thiết lập Home Assistant, thêm tích hợp **MQTT** với broker `mosquitto`, cổng `1883` nếu tích hợp chưa được cấu hình trong container.

Build lại Web App khi thay đổi giao diện.

```powershell
Set-Location Application/web
npm ci
npm run build
```

## Topic MQTT

| Broker | Topic | Bản tin |
|---|---|---|
| EMQX Cloud | `rack30/wokwi/a6c13d8e/telemetry` | Số cân và mã khay từ Wokwi |
| EMQX Cloud | `rack30/wokwi/a6c13d8e/status` | Trạng thái kết nối Wokwi |
| EMQX Cloud | `rack30/wokwi/a6c13d8e/config/<trayId>/set`, `rack30/wokwi/a6c13d8e/config/ack` | Cấu hình khay và xác nhận từ ESP32 |
| EMQX Cloud | `rack30/wokwi/a6c13d8e/load` | Lệnh thay đổi tải mô phỏng |
| Mosquitto | `inventory/<trayId>/state` | Trạng thái khay cho Home Assistant |
| Mosquitto | `inventory/<trayId>/restock/state`, `inventory/<trayId>/restock/ack` | Trạng thái và xác nhận yêu cầu nhập hàng |

## Demo và kiểm thử

Trên Wokwi, đặt Khay 01 ở khoảng 3 kg, giảm xuống 0,5 kg rồi tăng lên 1,5 kg. Đợi cân ổn định sau mỗi lần đổi tải. Các mốc dự kiến lần lượt là 60%, 10% và 30%. Khi xuống 10%, kiểm tra đèn, còi và yêu cầu nhập khoảng 1.800 chiếc trên Web App. Mở hai node Debug **Bản tin cân từ Wokwi** và **Trạng thái khay sau xử lý** để đối chiếu với Home Assistant.

```powershell
node --test Middleware/test/inventory.test.js Middleware/test/rack.test.js
```
