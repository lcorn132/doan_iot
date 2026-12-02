const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createInitialStore,
  calculateInventory,
  createSimulationPayload,
  processDeviceStatus,
  processConfigAck,
  processTelemetry,
  processSecondaryMqtt,
  expireLegacyPresence,
  transitionStockAlert,
  updateOrderStatus,
  updateTrayConfig,
} = require('../middleware/inventory');

test('calculates net weight, estimated units, and stock percentage', () => {
  assert.deepEqual(
    calculateInventory({
      grossWeightGrams: 1250,
      tareWeightGrams: 250,
      itemMassGrams: 10,
      maxCapacityUnits: 200,
    }),
    {
      netWeightGrams: 1000,
      quantity: 100,
      stockPercent: 50,
    },
  );
});

test('clamps empty and over-capacity measurements', () => {
  const empty = calculateInventory({
    grossWeightGrams: 100,
    tareWeightGrams: 150,
    itemMassGrams: 5,
    maxCapacityUnits: 10,
  });
  const full = calculateInventory({
    grossWeightGrams: 1000,
    tareWeightGrams: 0,
    itemMassGrams: 5,
    maxCapacityUnits: 10,
  });

  assert.deepEqual(empty, { netWeightGrams: 0, quantity: 0, stockPercent: 0 });
  assert.deepEqual(full, { netWeightGrams: 1000, quantity: 10, stockPercent: 100 });
});

test('rejects invalid calibration values', () => {
  assert.throws(
    () => calculateInventory({
      grossWeightGrams: 100,
      tareWeightGrams: 0,
      itemMassGrams: 0,
      maxCapacityUnits: 10,
    }),
    RangeError,
  );
  assert.throws(
    () => calculateInventory({
      grossWeightGrams: 100,
      tareWeightGrams: 0,
      itemMassGrams: 1,
      maxCapacityUnits: 10.5,
    }),
    RangeError,
  );
});

test('creates exactly one event per low-stock episode', () => {
  const first = transitionStockAlert({ stockPercent: 14.9 });
  const stillLow = transitionStockAlert({
    stockPercent: 12,
    isLowStock: first.isLowStock,
    episode: first.episode,
  });
  const recovered = transitionStockAlert({
    stockPercent: 20,
    isLowStock: stillLow.isLowStock,
    episode: stillLow.episode,
  });
  const secondEpisode = transitionStockAlert({
    stockPercent: 14,
    isLowStock: recovered.isLowStock,
    episode: recovered.episode,
  });

  assert.equal(first.event, 'low_stock');
  assert.equal(stillLow.event, null);
  assert.equal(recovered.event, 'recovered');
  assert.equal(secondEpisode.event, 'low_stock');
  assert.equal(secondEpisode.episode, 2);
});

test('does not alert at exactly 15% or re-arm below recovery threshold', () => {
  assert.equal(transitionStockAlert({ stockPercent: 15 }).event, null);
  assert.equal(transitionStockAlert({ stockPercent: 15, isLowStock: true, episode: 1 }).event, 'recovered');
  assert.equal(
    transitionStockAlert({ stockPercent: 19, isLowStock: true, episode: 1, recoveryThreshold: 20 }).event,
    null,
  );
  assert.throws(() => transitionStockAlert({ stockPercent: 101 }), RangeError);
});

test('creates one persistent restock request on low stock and re-arms after recovery', () => {
  let store = createInitialStore();
  const low = createSimulationPayload(store, { stockPercent: 10 });
  let result = processTelemetry(store, `inventory/${low.trayId}/telemetry`, low.telemetry, 't1');
  store = result.store;
  assert.equal(result.alertMessage.payload.type, 'low_stock');
  assert.equal(result.restockMessage.payload.status, 'pending');
  assert.equal(result.restockStateMessage.retain, true);
  assert.equal(result.restockStateMessage.topic, 'inventory/tray-demo-01/restock/state');

  result = processTelemetry(store, `inventory/${low.trayId}/telemetry`, low.telemetry, 't2');
  store = result.store;
  assert.equal(result.alertMessage, null);
  assert.equal(result.restockMessage, null);
  assert.equal(store.orders.length, 1);

  const full = createSimulationPayload(store, { stockPercent: 25 });
  result = processTelemetry(store, `inventory/${full.trayId}/telemetry`, full.telemetry, 't3');
  store = result.store;
  assert.equal(result.alertMessage.payload.type, 'recovered');
  assert.equal(result.restockStateMessage.payload.status, 'fulfilled');
  assert.equal(store.orders[0].id, 'restock-tray-demo-01-1');

  result = processTelemetry(store, `inventory/${low.trayId}/telemetry`, low.telemetry, 't4');
  assert.equal(result.restockMessage.payload.id, 'restock-tray-demo-01-2');
});

test('reports sensor failures and offline/recovery transitions once', () => {
  let store = createInitialStore();
  const invalid = createSimulationPayload(store, { sensorValid: false });
  let result = processTelemetry(store, `inventory/${invalid.trayId}/telemetry`, invalid.telemetry, 't1');
  store = result.store;
  assert.equal(result.alertMessage.payload.type, 'sensor_error');

  result = processTelemetry(store, `inventory/${invalid.trayId}/telemetry`, invalid.telemetry, 't2');
  store = result.store;
  assert.equal(result.alertMessage, null);

  result = processDeviceStatus(store, `inventory/${invalid.trayId}/status`, { online: false }, 't3');
  store = result.store;
  assert.equal(result.alertMessage.payload.type, 'device_offline');
  result = processDeviceStatus(store, `inventory/${invalid.trayId}/status`, { online: true }, 't4');
  assert.equal(result.alertMessage.payload.type, 'device_online');
  assert.equal(result.store.trays[invalid.trayId].health, 'sensor_error');

  const validTelemetry = createSimulationPayload(result.store, { stockPercent: 60 });
  result = processTelemetry(result.store, `inventory/${validTelemetry.trayId}/telemetry`, validTelemetry.telemetry, 't5');
  assert.equal(result.store.trays[validTelemetry.trayId].health, 'online');
});

test('validates tray configuration and restock lifecycle', () => {
  let store = createInitialStore();
  const updated = updateTrayConfig(store, 'tray-demo-01', { name: 'Khớp M4', sku: 'M4-NUT' });
  store = updated.store;
  assert.equal(updated.config.sku, 'M4-NUT');
  assert.throws(
    () => updateTrayConfig(store, 'tray-demo-01', { itemMassGrams: 0 }),
    RangeError,
  );

  const low = createSimulationPayload(store, { stockPercent: 5 });
  const telemetry = processTelemetry(store, `inventory/${low.trayId}/telemetry`, low.telemetry, 't1');
  const result = updateOrderStatus(telemetry.store, 'restock-tray-demo-01-1', 'acknowledged', 't2');
  assert.equal(result.order.status, 'acknowledged');
  assert.equal(result.stateMessage.topic, 'inventory/tray-demo-01/restock/state');
  assert.equal(result.stateMessage.retain, true);
});

test('reports out-of-range measurements and rejected configuration acknowledgements', () => {
  let store = createInitialStore();
  let result = processTelemetry(store, 'inventory/tray-demo-01/telemetry', {
    source: 'simulation',
    grossWeightGrams: 9000,
  }, 't1');
  store = result.store;
  assert.equal(result.alertMessage.payload.type, 'sensor_error');

  const sent = updateTrayConfig(store, 'tray-demo-01', {});
  const version = sent.config.configVersion;
  result = processConfigAck(store, 'inventory/tray-demo-01/config/ack', {
    configVersion: version,
    applied: false,
    message: 'invalid item mass',
  }, 't2');
  assert.equal(result.store.trays['tray-demo-01'].lastConfigAck.configVersion, version);
  assert.equal(result.alertMessage.payload.type, 'config_error');
  assert.equal(result.store.trays['tray-demo-01'].health, 'sensor_error');

  result = processConfigAck(result.store, 'inventory/tray-demo-01/config/ack', {
    configVersion: version,
    applied: true,
  }, 't3');
  assert.equal(result.alertMessage, null);
  assert.equal(result.store.trays['tray-demo-01'].lastConfigAck.applied, true);
  assert.equal(result.store.trays['tray-demo-01'].health, 'sensor_error');
});

test('ignores stale/wrong-device ACKs and keeps Wokwi feedback separate', () => {
  const store = createInitialStore();
  const { config } = updateTrayConfig(store, 'tray-demo-01', {});
  const topic = 'inventory/tray-demo-01/config/ack';
  const ack = { deviceId: 'tray-demo-01', configVersion: config.configVersion, applied: true };

  assert.equal(processConfigAck(store, topic, { ...ack, configVersion: 1 }).stateMessage, null);
  assert.equal(processConfigAck(store, topic, { ...ack, deviceId: 'other' }).stateMessage, null);
  const wokwi = processConfigAck(store, 'rack30/wokwi/a6c13d8e/config/ack', ack, 't1');
  assert.equal(wokwi.stateMessage.payload.lastWokwiConfigAck.source, 'simulation');
  assert.equal(wokwi.stateMessage.payload.lastConfigAck, undefined);
  assert.equal(processConfigAck(store, topic, ack, 't2').stateMessage.payload.lastConfigAck.applied, true);
  assert.equal(processConfigAck(store, topic, ack, 't3').stateMessage, null);
});

test('does not update inventory or trigger restock while the weight is unstable', () => {
  const store = createInitialStore();
  const topic = 'inventory/tray-demo-01/telemetry';
  const normal = createSimulationPayload(store, { stockPercent: 25 }).telemetry;
  processTelemetry(store, topic, normal, 't1');
  const low = createSimulationPayload(store, { stockPercent: 10, stable: false }).telemetry;
  const unstable = processTelemetry(store, topic, low, 't2');
  assert.equal(unstable.stateMessage.payload.health, 'stabilizing');
  assert.equal(unstable.stateMessage.payload.stockPercent, 25);
  assert.equal(unstable.alertMessage, null);
  assert.equal(unstable.restockMessage, null);
  assert.equal(store.orders.length, 0);

  const stable = processTelemetry(store, topic, { ...low, stable: true }, 't3');
  assert.equal(stable.stateMessage.payload.stockPercent, 10);
  assert.equal(stable.restockMessage.payload.status, 'pending');
});

test('imports original K01-K01 data with the original recovery threshold and presence', () => {
  const store = createInitialStore();
  const topic = 'iot/nhom10/K01-K01/telemetry';
  const payload = { tray_id: 'K01-K01', standard_qty: 100, mass_g: 10, quantity: 10,
    percent: 10, threshold_pct: 15, valid: true, stable: true, boot_id: 'demo', uptime_ms: 1000 };
  assert.equal(processSecondaryMqtt(store, topic, payload, true).stateMessage, undefined);
  const first = processSecondaryMqtt(store, topic, payload, false, '2026-11-25T00:00:00Z');
  assert.equal(first.stateMessage.topic, 'inventory/K01-K01/state');
  assert.equal(first.restockMessage.payload.quantityToOrder, 90);
  assert.equal(processSecondaryMqtt(store, topic, payload, false).stateMessage, undefined);
  const waiting = processSecondaryMqtt(store, topic,
    { ...payload, mass_g: null, percent: null, valid: false, stable: false, uptime_ms: 2000 },
    false, '2026-11-25T00:00:02Z');
  assert.equal(waiting.stateMessage.payload.health, 'stabilizing');
  assert.equal(waiting.stateMessage.payload.stockPercent, 10);
  const recovered = processSecondaryMqtt(store, topic,
    { ...payload, mass_g: 15, quantity: 15, percent: 15, uptime_ms: 3000 },
    false, '2026-11-25T00:00:03Z');
  assert.equal(recovered.restockStateMessage.payload.status, 'fulfilled');
  assert.equal(expireLegacyPresence(store, '2026-11-25T00:00:32Z').stateMessage, undefined);
  assert.equal(expireLegacyPresence(store, '2026-11-25T00:00:33Z').stateMessage.payload.online, false);
});

test('accepts Wokwi firmware telemetry and distinguishes HX711 input from web simulation', () => {
  const store = createInitialStore();
  const topic = 'rack30/wokwi/a6c13d8e/telemetry';
  const payload = { deviceId: 'tray-demo-01', source: 'simulation', inputSource: 'wokwi_hx711',
    sensorValid: true, stable: true, grossWeightGrams: 500 };
  assert.equal(processSecondaryMqtt(store, topic, { ...payload, deviceId: 'wrong' }, false).stateMessage, undefined);
  const result = processSecondaryMqtt(store, topic, payload, false);
  assert.equal(result.stateMessage.payload.stockPercent, 10);
  assert.equal(result.stateMessage.payload.inputSource, 'wokwi_hx711');
});
