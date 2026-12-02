import {
  Activity,
  CheckCircle2,
  Cpu,
  Gauge,
  LoaderCircle,
  Radio,
} from 'lucide-react'
import './circuit-lab.css'

function formatted(value, digits = 0) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(Number(value) || 0)
}

export default function CircuitLab({
  tray,
  trays,
  stockInputs,
  onStockChange,
  onSend,
  rackCount,
  onRackCountChange,
  onConfigureRack,
  onSelectTray,
  busy,
  notice,
  apiMode,
}) {
  const stockPercent = Number(stockInputs[tray.id] ?? tray.stockPercent ?? 0)
  const threshold = Number(tray.lowThresholdPercent ?? 15)
  const recovery = Number(tray.recoveryThresholdPercent ?? 20)
  const capacity = Number(tray.maxCapacityUnits ?? 2000)
  const quantity = Math.min(capacity, Math.round(capacity * stockPercent / 100))
  const low = apiMode === 'integrated' ? tray.isLowStock === true
    : stockPercent < threshold || (tray.isLowStock === true && stockPercent < recovery)
  const alarmOn = apiMode === 'integrated' ? trays.some((item) => item.isLowStock === true) : low
  const ledColor = low ? '#ed493a' : '#61736a'

  return (
    <section className="circuit-lab">
      <header className="circuit-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />SENSING / ACTUATOR</div>
          <h1>Mô phỏng kệ hàng nhiều khay</h1>
          <p>ESP32 · tối đa 5 HX711 · OLED · LED / còi cảnh báo chung</p>
        </div>
        <div className={`circuit-connection ${apiMode === 'integrated' ? 'connected' : ''}`}>
          <Radio size={15} />{apiMode === 'integrated' ? 'MQTT / Node-RED / Wokwi' : 'Local simulation'}
        </div>
      </header>

      <div className="rack-count-control">
        <label htmlFor="rack-tray-count">Số khay đang demo</label>
        <input
          id="rack-tray-count"
          type="number"
          min="1"
          max="5"
          step="1"
          value={rackCount}
          onChange={(event) => onRackCountChange(event.target.value)}
        />
        <span>khay · tối đa 5 cảm biến đã khai báo trong Wokwi</span>
        <button className="button button-dark" type="button" onClick={() => onConfigureRack()} disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={15} /> : <Radio size={15} />}
          Áp dụng
        </button>
      </div>

      <div className="circuit-layout">
        <section className="circuit-stage" aria-label="Sơ đồ mạch nhiều khay">
          <div className="circuit-stage-top">
            <span><Cpu size={14} /> ESP32 · {trays.length} KHAY ĐANG DÙNG</span>
            <span className="circuit-sku">ĐANG XEM: {tray.sku || tray.id}</span>
          </div>
          <svg className="circuit-svg" viewBox="0 0 920 560" role="img" aria-label={`Sơ đồ ESP32 nối ${trays.length} HX711, OLED, LED và còi cảnh báo`}>
            <defs>
              <pattern id="circuit-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#dfe7e1" strokeWidth="1" />
              </pattern>
              <filter id="led-glow" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="8" result="blur" />
                <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
            </defs>
            <rect x="0" y="0" width="920" height="560" fill="url(#circuit-grid)" />

            <path className="wire wire-power" d="M250 104 H353 V170 H420" />
            <path className="wire wire-ground" d="M250 139 H367 V344 H420" />
            <path className="wire wire-data" d="M250 211 H332 V218 H420" />
            <path className="wire wire-clock" d="M250 245 H348 V252 H420" />
            <path className="wire wire-i2c" d="M250 279 H655 V188 H690" />
            <path className="wire wire-i2c-alt" d="M250 313 H671 V222 H690" />
            <path className="wire wire-alert" d="M250 347 H364 V450 H637" />
            <path className="wire wire-ground" d="M750 450 H797 V362 H250" />

            <g className="esp-board">
              <rect x="80" y="70" width="185" height="390" rx="16" />
              <rect x="112" y="98" width="121" height="112" rx="8" className="esp-module" />
              <path d="M130 119 h85 v46 h-85z M145 179h55" className="esp-trace" />
              <text x="172" y="155" textAnchor="middle" className="esp-name">ESP32</text>
              <text x="172" y="190" textAnchor="middle" className="esp-sub">DEVKIT C V4</text>
              <rect x="145" y="411" width="55" height="37" rx="5" className="usb-port" />
              {[
                ['5V', 104], ['GND', 139], ['16', 211], ['0', 245],
                ['27', 279], ['33', 313], ['25', 347],
              ].map(([pin, y]) => (
                <g key={pin}>
                  <circle cx="250" cy={y} r="5" className={`pin ${pin === '25' && low ? 'pin-hot' : ''}`} />
                  <text x="228" y={y + 4} textAnchor="end" className="pin-label">{pin}</text>
                </g>
              ))}
              <text x="172" y="392" textAnchor="middle" className="board-caption">Wokwi ESP32</text>
            </g>

            <g className="hx711-board">
              <rect x="405" y="148" width="228" height="218" rx="12" />
              <rect x="454" y="195" width="130" height="104" rx="7" className="hx-chip" />
              <text x="519" y="239" textAnchor="middle" className="hx-name">HX711 × {trays.length}</text>
              <text x="519" y="262" textAnchor="middle" className="hx-sub">MỖI KHAY MỘT CẢM BIẾN</text>
              <text x="420" y="184" className="hx-pin">VCC</text>
              <text x="420" y="339" className="hx-pin">GND</text>
              <text x="420" y="232" className="hx-pin">DT</text>
              <text x="420" y="266" className="hx-pin">SCK</text>
              <circle cx="475" cy="331" r="5" className="load-port" />
              <circle cx="500" cy="331" r="5" className="load-port" />
              <circle cx="525" cy="331" r="5" className="load-port" />
              <circle cx="550" cy="331" r="5" className="load-port" />
              <text x="519" y="357" textAnchor="middle" className="hx-sub">LOAD CELL · KHAY RIÊNG</text>
              <path d="M519 148 V116 M500 116 h38 M508 106 v20 M530 106 v20" className="load-cell-lines" />
              <text x="519" y="94" textAnchor="middle" className="component-label">{tray.name} · {formatted(stockPercent, 0)}%</text>
            </g>

            <g className="oled-board">
              <rect x="680" y="96" width="198" height="190" rx="12" />
              <rect x="700" y="116" width="158" height="137" rx="5" className="oled-screen" />
              <text x="714" y="142" className="oled-brand">KHO / {tray.id}</text>
              <text x="714" y="181" className="oled-count">{formatted(quantity)} / {formatted(capacity)}</text>
              <text x="714" y="209" className={`oled-percent ${low ? 'oled-warning' : ''}`}>TON KHO {formatted(stockPercent, 1)}%</text>
              <text x="714" y="235" className={`oled-status ${low ? 'oled-warning' : ''}`}>{low ? 'CAN NHAP HANG' : 'TRANG THAI: OK'}</text>
              <text x="779" y="276" textAnchor="middle" className="component-label">OLED · LUÂN PHIÊN TỪNG KHAY</text>
            </g>

            <g className="led-circuit">
              <path d="M637 450 h55" className="led-wire" />
              <path d="M692 450 l9 -12 l9 24 l9 -24 l9 24 l9 -24 l9 12" className="resistor" />
              <path d="M746 450 h24" className="led-wire" />
              <circle cx="796" cy="450" r="17" className={`led-lamp ${low ? 'led-active' : ''}`} fill={ledColor} />
              <path d="M788 470 l-8 13 M800 472 l-5 14" className="led-light" />
              <text x="705" y="510" textAnchor="middle" className="component-label">LED + CÒI · BÁO NẾU CÓ KHAY THẤP</text>
            </g>
          </svg>
          <div className="circuit-stage-footer">
            <span><i className={`circuit-dot ${low ? 'active' : ''}`} />{low ? 'ALERT · CÓ KHAY DƯỚI NGƯỠNG' : 'SYSTEM NORMAL'}</span>
            <span>OLED LUÂN PHIÊN · LED/CÒI DÙNG CHUNG</span>
          </div>
        </section>

        <aside className="circuit-controls">
          <div className="circuit-control-heading"><div className="circuit-control-icon"><Activity size={18} /></div><div><div className="section-kicker">LOAD INPUT</div><h2>Mức tồn từng khay</h2></div></div>
          <div className="rack-tray-controls">
            {trays.map((item, index) => {
              const value = Number(stockInputs[item.id] ?? item.stockPercent ?? 0)
              const itemLow = apiMode === 'integrated' ? item.isLowStock === true
                : value < Number(item.lowThresholdPercent ?? 15)
              const itemCapacity = Number(item.maxCapacityUnits ?? 2000)
              const itemQuantity = Math.min(itemCapacity, Math.round(itemCapacity * value / 100))
              return (
                <div className={`rack-tray-control ${tray.id === item.id ? 'selected' : ''}`} key={item.id}>
                  <button className="rack-tray-title" type="button" onClick={() => onSelectTray(item.id)}>
                    <span>{String(index + 1).padStart(2, '0')} · {item.name}</span>
                    <strong className={itemLow ? 'critical' : ''}>{formatted(value)}%</strong>
                  </button>
                  <input
                    className="stock-slider circuit-slider"
                    aria-label={`Mức tồn khay ${index + 1}`}
                    type="range"
                    min="0"
                    max="100"
                    value={value}
                    onChange={(event) => onStockChange(item.id, Number(event.target.value))}
                    style={{ '--range-value': `${value}%` }}
                  />
                  <div className="rack-tray-footer">
                    <span>{formatted(itemQuantity)} / {formatted(itemCapacity)} chiếc</span>
                    <span>Ngưỡng {formatted(item.lowThresholdPercent ?? 15)}%</span>
                  </div>
                  <div className="rack-tray-actions">
                    {[14, 20].map((preset) => (
                      <button key={preset} type="button" onClick={() => onStockChange(item.id, preset)}>{preset}%</button>
                    ))}
                    <button className="rack-send" type="button" onClick={() => onSend({ stockPercent: value }, item.id)} disabled={busy}>
                      {busy ? <LoaderCircle className="spin" size={13} /> : <Radio size={13} />}
                      Gửi khay {index + 1}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="circuit-readout">
            <div><span>Đang chọn</span><strong>{tray.name}</strong></div>
            <div><span>Khối lượng tải ước tính</span><strong>{formatted(tray.tareWeightGrams + quantity * tray.itemMassGrams, 1)} g</strong></div>
            <div><span>Đầu ra cảnh báo chung</span><strong className={alarmOn ? 'critical' : ''}>{alarmOn ? 'LED NHẤP NHÁY · CÒI KÊU' : 'TẮT'}</strong></div>
          </div>
          <div className={`circuit-threshold-note ${low ? 'critical' : ''}`}><Gauge size={15} />{low ? `Khay đang chọn cần nhập hàng · khôi phục từ ${formatted(recovery)}%` : `Ngưỡng cảnh báo: ${formatted(threshold)}%`}</div>
          {notice && <div className={`notice ${notice.startsWith('Đã') || notice.startsWith('Kịch bản đã') ? 'notice-success' : 'notice-warning'}`} role="status"><CheckCircle2 size={15} />{notice}</div>}
        </aside>
      </div>
    </section>
  )
}
