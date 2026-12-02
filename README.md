# Kệ hàng thông minh tự động báo cáo mức tồn kho

**Nhóm 10 · Đề tài 30 · Đồ án môn học Internet of Things**

Dự án mô phỏng một khay đựng vòng đệm M3 trên Wokwi. ESP32 đọc khối lượng qua HX711, ước tính số lượng và hiển thị trên OLED. Khi tồn kho xuống thấp, LED nháy và hệ thống tạo yêu cầu nhập hàng mô phỏng. Web App và Home Assistant hiển thị cùng trạng thái của khay.

| Mã khay | Mã linh kiện | Khối lượng bì | Khối lượng mỗi chiếc | Sức chứa |
| --- | --- | ---: | ---: | ---: |
| `tray-demo` | `M3-WASHER` | 350 g | 2,5 g | 200 chiếc |

## Kiến trúc IoT 4 tầng

```mermaid
flowchart LR
    S["Loadcell và HX711 → ESP32 trên Wokwi"]
    H["HiveMQ công cộng"]
    M["Mosquitto nội bộ"]
    B["Node-RED"]
    W["Web App"]
    A["Home Assistant"]
    S -->|Wi-Fi và MQTT uplink| H
    H --> B
    B -->|Bản tin cân và trạng thái| M
    M -->|Dữ liệu đầu vào| B
    B -->|HTTP API| W
    M -->|Trạng thái tồn kho và đơn nhập| A
    B -.->|Cấu hình downlink| H
    H -.->|Cấu hình downlink| S
```

| Tầng | Thư mục | Vai trò |
| --- | --- | --- |
| Sensing | [`Sensing/`](Sensing/) | Firmware ESP32 đọc HX711, điều khiển OLED và LED. |
| Network | [`Network/`](Network/) | Mosquitto nội bộ và cấu hình khởi động các dịch vụ bằng Docker Compose. |
| Middleware | [`Middleware/`](Middleware/) | Flow Node-RED nhận MQTT, kiểm tra dữ liệu, tính tồn kho, xử lý cảnh báo và cung cấp HTTP API. |
| Application | [`Application/`](Application/) | Web App React và dashboard **Quản lý tồn kho** trên Home Assistant. |

### Cấu trúc mã nguồn

```text
.
├── Sensing/
│   ├── src/main.cpp
│   ├── include/secrets.example.h
│   └── firmware/
├── Network/
│   ├── mosquitto/mosquitto.conf
│   └── docker-compose.yml
├── Middleware/
│   ├── middleware/             # flows.json, inventory.js và settings.js
│   └── test/
├── Application/
│   ├── web/                    # Source React và bản build dist/
│   └── homeassistant/          # Cấu hình MQTT entities và dashboard
├── diagram.json               # Sơ đồ mạch Wokwi
├── platformio.ini             # Môi trường build ESP32
└── wokwi.toml                 # Đường dẫn firmware mô phỏng
```

### Mạch mô phỏng

| Linh kiện | Chân tín hiệu trên ESP32 |
| --- | --- |
| HX711 | DT → GPIO16 (`RX2`), SCK → GPIO17 (`TX2`) |
| OLED SSD1306 | SDA → GPIO21, SCL → GPIO22 |
| LED đỏ | GPIO25 qua điện trở 330 Ω |

Xem nguồn và các chân GND trong [sơ đồ mạch](diagram.json). Hệ thống lấy khối lượng tịnh chia cho **2,5 g/chiếc**, làm tròn ra số lượng ước tính rồi tính phần trăm so với sức chứa **200 chiếc**.

## Chạy demo

### 1. Mở mạch trong VS Code

1. Mở thư mục repo bằng VS Code có hai extension **PlatformIO IDE** và **Wokwi Simulator**.
2. Mở bảng lệnh `Ctrl+Shift+P` → **Wokwi: Start Simulator**. Firmware mô phỏng đã có trong `Sensing/firmware/`. Sau khi sửa firmware, chọn môi trường `esp32dev_wokwi` trong PlatformIO rồi **Build**, hoặc chạy `pio run -e esp32dev_wokwi` trong PlatformIO Terminal.
3. Giữ tải ở `0 kg` lúc khởi động để ESP32 đặt điểm 0. Bấm vào mô-đun HX711 để chỉnh tải. Wokwi dùng Wi-Fi `Wokwi-GUEST` và cần Internet để gửi MQTT tới HiveMQ.

Tham khảo [cách chạy dự án PlatformIO trên Wokwi](https://docs.wokwi.com/vscode/platformio).

### 2. Khởi động MQTT, Node-RED và Web App

Nếu đã có Mosquitto trên máy, khởi động broker ở `127.0.0.1:1883` rồi chạy Node-RED từ terminal VS Code. Cần Node.js và npm.

```sh
npm --prefix Middleware/middleware ci
npm --prefix Middleware/middleware start
```

Repo cũng có cấu hình chạy trọn bộ Mosquitto, Node-RED và Home Assistant bằng Docker Compose. Dùng lệnh sau từ thư mục gốc khi chọn cách này.

```sh
docker compose -f Network/docker-compose.yml up -d
```

| Giao diện | Địa chỉ mặc định |
| --- | --- |
| Node-RED | [127.0.0.1:1880](http://127.0.0.1:1880/) |
| Web App | [127.0.0.1:1880/app](http://127.0.0.1:1880/app/) |
| Home Assistant qua Compose | [127.0.0.1:8123](http://127.0.0.1:8123/) |

### 3. Kết nối Home Assistant

1. Đăng nhập Home Assistant. Vào **Cài đặt → Thiết bị và dịch vụ → Thêm tích hợp → MQTT**.
2. Nhập máy chủ `mosquitto` với Docker Compose, hoặc `127.0.0.1` nếu Home Assistant và Mosquitto cùng chạy trực tiếp trên máy. Nhập cổng `1883`. Broker mẫu của dự án để trống tên đăng nhập và mật khẩu.
3. Mở dashboard **Quản lý tồn kho** ở thanh bên. Compose đã gắn cấu hình mẫu của repo. Với Home Assistant đã cài riêng, thêm phần `mqtt` và `lovelace` từ [cấu hình mẫu](Application/homeassistant/configuration.yaml) vào cấu hình hiện có, chép [`dashboards/inventory.yaml`](Application/homeassistant/dashboards/inventory.yaml) vào thư mục cấu hình rồi khởi động lại Home Assistant.

Tham khảo [cách thêm tích hợp MQTT trong Home Assistant](https://www.home-assistant.io/integrations/mqtt/).

## MQTT

| Broker | Topic | Dữ liệu |
| --- | --- | --- |
| HiveMQ `broker.hivemq.com:1883` | `rack30/wokwi/a6c13d8e/telemetry` | Số cân từ ESP32. |
| HiveMQ | `rack30/wokwi/a6c13d8e/status` | Trạng thái kết nối của ESP32. |
| HiveMQ | `rack30/wokwi/a6c13d8e/config/set` và `rack30/wokwi/a6c13d8e/config/ack` | Gửi cấu hình xuống ESP32 và nhận xác nhận. |
| Mosquitto `127.0.0.1:1883` | `inventory/tray-demo/state` | Tồn kho, LED và tình trạng khay dùng cho Home Assistant. |
| Mosquitto | `inventory/tray-demo/alert` và `inventory/tray-demo/restock/state` | Sự kiện cảnh báo và trạng thái yêu cầu nhập hàng. |

Để xem bản tin, mở MQTTX, kết nối tới broker tương ứng và đăng ký nhận topic trong bảng. Dùng dữ liệu mô phỏng trên HiveMQ công cộng.

## Kịch bản demo và kiểm thử

Đổi tải trên Wokwi theo thứ tự dưới đây và đối chiếu OLED, Web App và Home Assistant. Hệ thống bật cảnh báo khi tồn kho **dưới 15%**, chỉ tạo một yêu cầu trong mỗi đợt tồn thấp và tắt cảnh báo khi tồn kho đạt **từ 20%**.

| Tải chỉnh trên Wokwi | Kết quả quan sát |
| --- | --- |
| **0,30 kg** | 120 chiếc, 60%, LED tắt. |
| **0,05 kg** | 20 chiếc, 10%, LED nháy và tạo một yêu cầu nhập 180 chiếc. |
| **0,13 kg** | 51 chiếc, 25,5%, LED tắt. Đây là mức chọn được trên thanh trượt gần mốc 0,125 kg trong báo cáo. |

Nếu hệ thống nhận dữ liệu lúc khay còn rỗng, lịch sử có thể có một yêu cầu nhập 200 chiếc từ lần khởi động. Kiểm tra thời điểm tạo để nhận ra yêu cầu 180 chiếc của lượt demo.

Chạy 9 ca kiểm thử Middleware từ thư mục gốc, gồm quy đổi số cân, kiểm tra mốc 15%, tạo đơn một lần và xử lý mất kết nối.

```sh
npm --prefix Middleware/middleware test
```

Build lại Web App sau khi sửa giao diện. Môi trường build dùng Node.js 22.12 trở lên.

```sh
npm --prefix Application/web ci
npm --prefix Application/web run build
```
