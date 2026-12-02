import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  PackageOpen,
  Power,
  Radio,
} from 'lucide-react'
import './rack-simulator.css'

const MAX_TRAYS = 5

function trayIdAt(index) {
  return `tray-demo-${String(index + 1).padStart(2, '0')}`
}

function number(value, digits = 0) {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(Number(value) || 0)
}

export default function RackSimulator({
  trays,
  stockInputs,
  onStockChange,
  onSend,
  onConfigureRack,
  onToggleTray,
  busy,
  notice,
  apiMode,
  wokwiConnected,
}) {
  const trayById = new Map(trays.map((tray) => [tray.id, tray]))
  const rackTrays = Array.from({ length: MAX_TRAYS }, (_, index) => {
    const id = trayIdAt(index)
    const config = trayById.get(id)
    const stockPercent = Number(config?.stockPercent ?? 0)
    const loadInput = Number(stockInputs[id] ?? stockPercent)
    const capacity = Number(config?.maxCapacityUnits ?? 2000)
    const threshold = Number(config?.lowThresholdPercent ?? 15)
    const recovery = Number(config?.recoveryThresholdPercent ?? 20)
    const quantity = Number(config?.quantity ?? 0)
    const hasReading = config?.stockPercent != null
    const low = apiMode === 'integrated'
      ? config?.isLowStock === true
      : hasReading && (stockPercent < threshold || (config?.isLowStock === true && stockPercent < recovery))
    return {
      id,
      index,
      name: config?.name ?? `Khay linh kiện M3 ${index + 1}`,
      sku: config?.sku ?? `M3-WASHER-${String(index + 1).padStart(2, '0')}`,
      active: Boolean(config),
      stockPercent,
      loadInput,
      capacity,
      threshold,
      quantity,
      low,
      hasReading,
    }
  })
  const lowTrays = rackTrays.filter((tray) => tray.active && tray.low)
  const activeCount = rackTrays.filter((tray) => tray.active).length
  const totalQuantity = rackTrays.reduce((sum, tray) => sum + (tray.active ? tray.quantity : 0), 0)
  const totalCapacity = rackTrays.reduce((sum, tray) => sum + (tray.active ? tray.capacity : 0), 0)

  return (
    <section className="rack-simulator">
      <header className="rack-simulator-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" />RACK / STOCK SIMULATOR</div>
          <h1>Mô phỏng kệ hàng 5 khay</h1>
        </div>
        <span className={`rack-link-status ${apiMode === 'integrated' && wokwiConnected ? 'connected' : ''}`}>
          <Radio size={14} />
          {apiMode !== 'integrated'
            ? 'Local simulation · chưa nối MQTT'
            : wokwiConnected ? 'Node-RED · Wokwi đang chạy' : 'Node-RED OK · chờ Wokwi'}
        </span>
      </header>

      <section className="rack-summary" aria-label="Tổng quan kệ hàng">
        <div><span>KHAY ĐANG BẬT</span><strong>{activeCount}<small> / {MAX_TRAYS}</small></strong></div>
        <div><span>TỔNG TỒN ƯỚC TÍNH</span><strong>{number(totalQuantity)}<small> / {number(totalCapacity)} chiếc</small></strong></div>
        <div className={lowTrays.length ? 'has-alert' : ''}>
          <span>KHAY CẦN NHẬP HÀNG</span>
          <strong>{lowTrays.length}<small> khay</small></strong>
        </div>
        <div className={lowTrays.length ? 'rack-alarm-on' : 'rack-alarm-off'}>
          <span>CẢNH BÁO KỆ</span>
          <strong>{lowTrays.length ? 'ĐANG BẬT' : 'BÌNH THƯỜNG'}</strong>
        </div>
      </section>

      <section className={`rack-stage ${lowTrays.length ? 'rack-stage-alert' : ''}`} aria-label="Mô hình kệ 5 khay">
        <div className="rack-stage-heading">
          <div><PackageOpen size={17} /><strong>KỆ LINH KIỆN RACK/30</strong><span>5 tầng · 1 khay mỗi tầng</span></div>
          {activeCount < MAX_TRAYS && (
            <button type="button" className="rack-enable-button" onClick={() => onConfigureRack(MAX_TRAYS)} disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={14} /> : <Radio size={14} />}
              Bật đủ 5 khay để điều khiển Wokwi
            </button>
          )}
        </div>

        {lowTrays.length > 0 && (
          <div className="rack-alert-banner" role="status">
            <AlertTriangle size={17} />
            <span><strong>CẢNH BÁO TỒN THẤP:</strong> {lowTrays.map((tray) => `Khay ${tray.index + 1} (${number(tray.stockPercent)}%)`).join(', ')}</span>
          </div>
        )}

        <div className="rack-frame">
          <div className="rack-upright rack-upright-left"><span>RACK/30</span></div>
          <div className="rack-shelves">
            {rackTrays.map((tray, row) => (
              <div className="rack-shelf-row" key={tray.id}>
                <span className="rack-shelf-label">TẦNG {String(MAX_TRAYS - row).padStart(2, '0')}</span>
                <div className="rack-bays">
                  <article
                    className={`rack-bay ${tray.low && tray.active ? 'rack-bay-low' : ''} ${!tray.active ? 'rack-bay-inactive' : ''}`}
                  >
                    <div className="rack-bay-top">
                      <span className="rack-bay-id">KHAY {String(tray.index + 1).padStart(2, '0')}</span>
                      <span className={`rack-bay-status ${tray.low && tray.active ? 'low' : tray.active ? 'normal' : ''}`}>
                        <i />{!tray.active ? 'ĐANG TẮT' : !tray.hasReading ? 'CHỜ DỮ LIỆU' : tray.low ? 'TỒN THẤP' : 'BÌNH THƯỜNG'}
                      </span>
                    </div>
                    <div className="rack-bin-visual" style={{ '--bin-fill': `${Math.max(0, Math.min(100, tray.stockPercent)) * 0.68}%` }}>
                      <div className={`rack-bin-stock ${tray.low && tray.active ? 'low' : ''}`} />
                      <div className="rack-bin-front">
                        <span>{tray.sku}</span>
                        <strong>{tray.hasReading ? `${number(tray.stockPercent, 1)}%` : '—'}</strong>
                      </div>
                    </div>
                    <div className="rack-bin-caption">
                      <strong>{tray.name}</strong>
                      <span><b>{tray.hasReading ? number(tray.quantity) : '—'}</b> / {number(tray.capacity)} chiếc</span>
                    </div>
                    <div className="rack-stock-track" aria-hidden="true">
                      <span className={tray.low && tray.active ? 'low' : ''} style={{ width: `${Math.max(0, Math.min(100, tray.stockPercent))}%` }} />
                      <i style={{ left: `${tray.threshold}%` }} />
                    </div>
                    <div className="rack-slider-row">
                      <span>0%</span>
                      <input
                        aria-label={`Mức tồn khay ${tray.index + 1}`}
                        type="range"
                        min="0"
                        max="100"
                        value={tray.loadInput}
                        disabled={!tray.active || busy}
                        onChange={(event) => onStockChange(tray.id, Number(event.target.value))}
                        style={{ '--rack-range': `${tray.loadInput}%` }}
                      />
                      <span>100%</span>
                    </div>
                    <div className="rack-bay-bottom">
                      <span>Ngưỡng {number(tray.threshold)}%</span>
                      <div className="rack-bay-actions">
                        {tray.active && apiMode !== 'integrated' && (
                          <button type="button" onClick={() => onSend({ stockPercent: tray.loadInput }, tray.id)} disabled={busy}>
                            {busy ? <LoaderCircle className="spin" size={12} /> : <Radio size={12} />} Gửi tải
                          </button>
                        )}
                        <button
                          type="button"
                          className={`rack-toggle-button ${tray.active ? 'is-active' : 'is-inactive'}`}
                          aria-label={`${tray.active ? 'Tắt' : 'Bật'} hoạt động khay ${tray.index + 1}`}
                          onClick={() => onToggleTray(tray.id, !tray.active)}
                          disabled={busy}
                        >
                          {busy ? <LoaderCircle className="spin" size={12} /> : <Power size={12} />}
                          {tray.active ? 'Tắt' : 'Bật'}
                        </button>
                      </div>
                    </div>
                  </article>
                </div>
                <div className="rack-shelf-beam" />
              </div>
            ))}
          </div>
          <div className="rack-upright rack-upright-right"><span>{lowTrays.length ? 'ALERT' : 'NORMAL'}</span></div>
        </div>

        <footer className="rack-stage-footer">
          <span><i className={lowTrays.length ? 'alert' : ''} />{lowTrays.length ? 'LED KHAY THẤP NHẤP NHÁY · CÒI CHUNG BÁO' : 'LED KHAY TẮT · CÒI TẮT'}</span>
        </footer>
      </section>

      {notice && (
        <div className={`notice ${notice.startsWith('Đã') || notice.startsWith('Kịch bản đã') ? 'notice-success' : 'notice-warning'}`} role="status">
          <CheckCircle2 size={15} />{notice}
        </div>
      )}
    </section>
  )
}
