const assert = require('node:assert/strict');
const test = require('node:test');
const service = require('../middleware/inventory.js');
const flows = require('../middleware/flows.json');

const prefix = 'rack30/wokwi/a6c13d8e/';

test('five trays are active by default and reports affect only their own tray', () => {
  const store = service.createInitialStore();
  assert.equal(Object.values(store.configs).filter(tray => tray.active).length, 5);
  const publish = (trayId, stockPercent) => {
    const { telemetry } = service.createSimulationPayload(store, { trayId, stockPercent });
    return service.processSecondaryMqtt(store, prefix + 'telemetry', {
      ...telemetry, deviceId: 'tray-demo-01', trayId, inputSource: 'wokwi_hx711',
    });
  };
  assert.equal(publish('tray-demo-01', 62).stateMessage.payload.isLowStock, false);
  const result = publish('tray-demo-02', 14);
  assert.equal(result.stateMessage.topic, 'inventory/tray-demo-02/state');
  assert.equal(result.stateMessage.payload.stockPercent, 14);
  assert.equal(result.stateMessage.payload.isLowStock, true);
  assert.equal(result.stateMessage.payload.inputSource, 'wokwi_hx711');
  assert.equal(result.restockStateMessage.payload.quantityToOrder, 1720);
  assert.equal(publish('tray-demo-02', 15).stateMessage.payload.isLowStock, true);
  assert.equal(publish('tray-demo-02', 20).stateMessage.payload.isLowStock, false);
  assert.equal(store.trays['tray-demo-01'].stockPercent, 62);
});

test('Home Assistant acknowledges only the pending request for the selected tray', () => {
  const store = service.createInitialStore();
  const trayId = 'tray-demo-05';
  const msg = service.createSimulationPayload(store, { trayId, stockPercent: 14 });
  const telemetryTopic = `inventory/${trayId}/telemetry`;
  const low = service.processTelemetry(store, telemetryTopic, msg.telemetry);
  const command = `inventory/${trayId}/restock/ack`;
  const payload = { orderId: low.restockMessage.payload.id };

  const global = { get: key => key === 'inventory' ? service : store, set: () => {} };
  const handler = flows.find(node => node.id === 'process-restock-ack');
  const run = details => new Function('global', 'msg', handler.func)(global, details);
  assert.equal(run({ topic: command, payload, retain: true }), null);
  assert.equal(run({ topic: 'inventory/tray-demo-04/restock/ack', payload }), null);
  assert.equal(run({ topic: command, payload: { orderId: 'old-order' } }), null);

  const acknowledged = run({ topic: command, payload });
  assert.equal(acknowledged.topic, `inventory/${trayId}/restock/state`);
  assert.equal(acknowledged.payload.status, 'acknowledged');
  assert.equal(acknowledged.payload.quantityToOrder, 1720);
  assert.equal(acknowledged.retain, true);
  assert.equal(run({ topic: command, payload }), null);
  assert.equal(store.orders.length, 1);

  const recovered = service.createSimulationPayload(store, { trayId, stockPercent: 20 });
  service.processTelemetry(store, telemetryTopic, recovered.telemetry);
  assert.equal(store.orders[0].status, 'fulfilled');
  assert.equal(run({ topic: command, payload }), null);

  const [, , states, restock] = new Function('global', 'env', flows.find(node => node.id === 'seed-config').func)(global, {get: () => 'true'});
  assert.equal(states.length, 5);
  assert.equal(restock.length, 5);
  assert.equal(restock[0].payload.status, 'none');
  assert.equal(restock[4].payload.status, 'fulfilled');
});

test('Wokwi telemetry timeout publishes an offline transition once without losing stock', () => {
  const store = service.createInitialStore();
  const time = '2026-11-30T00:00:00Z';
  service.processSecondaryMqtt(store, prefix + 'telemetry', {
    deviceId: 'tray-demo-01', trayId: 'tray-demo-01',
    source: 'simulation', inputSource: 'wokwi_hx711', grossWeightGrams: 1000,
  }, false, time);
  assert.equal(service.expirePresence(store, '2026-11-30T00:00:29Z').stateMessages.length, 0);
  const timedOut = service.expirePresence(store, '2026-11-30T00:00:30Z');
  assert.equal(timedOut.stateMessages.length, 1);
  assert.equal(timedOut.stateMessages[0].payload.online, false);
  assert.equal(timedOut.stateMessages[0].payload.quantity, 400);
  assert.equal(timedOut.alertMessages[0].payload.type, 'device_offline');
  assert.equal(store.wokwi.lastSeenAt, time);
  assert.equal(service.expirePresence(store, '2026-11-30T00:00:35Z').alertMessages.length, 0);
});

test('MQTT test telemetry updates inventory without reporting Wokwi online', () => {
  const store = service.createInitialStore();
  const timestamp = '2026-11-30T00:00:00Z';
  const now = Date.parse(timestamp);
  const payload = {
    deviceId: 'tray-demo-01', trayId: 'tray-demo-01', source: 'simulation',
    inputSource: 'wokwi_test', sensorValid: true, stable: true, grossWeightGrams: 1000,
  };

  const result = service.processSecondaryMqtt(store, prefix + 'telemetry', payload, false, timestamp);
  assert.equal(result.stateMessage.payload.stockPercent, 20);
  assert.equal(service.getWokwiStatus(store, now).connected, false);

  service.processSecondaryMqtt(store, prefix + 'telemetry', {
    ...payload, inputSource: 'wokwi_hx711',
  }, false, timestamp);
  assert.equal(service.getWokwiStatus(store, now + 2000).connected, true);

  service.processSecondaryMqtt(store, prefix + 'telemetry', payload, false, '2026-11-30T00:00:25Z');
  assert.equal(service.getWokwiStatus(store, now + 30_000).connected, false);
});

test('Node-RED sends separate tray configuration, ACKs and loads', () => {
  let store = service.createInitialStore();
  const get = (name) => ({ inventory: service, inventoryStore: store })[name];
  const global = { get, set: (name, value) => { if (name === 'inventoryStore') store = value; } };
  const env = { get: () => 'true' };
  const run = (id, msg) => new Function('global', 'env', 'msg', flows.find(node => node.id === id).func)(global, env, msg);
  const [, setups] = run('seed-config', {});
  assert.equal(setups.length, 5);
  assert.equal(setups[1].topic, prefix + 'config/tray-demo-02/set');
  const [, , response, load] = run('api-simulation-handler', {
    payload: { trayId: 'tray-demo-02', stockPercent: 14, driveWokwi: true },
  });
  assert.equal(response.statusCode, 202);
  assert.equal(load.topic, prefix + 'load');
  assert.equal(load.payload.trayId, 'tray-demo-02');
  const [ack] = run('process-config-ack', { topic: prefix + 'config/ack', payload: {
    deviceId: 'tray-demo-01', trayId: 'tray-demo-02', applied: true, configVersion: setups[1].payload.configVersion,
  } });
  assert.equal(ack.topic, 'inventory/tray-demo-02/state');
  assert.equal(ack.payload.lastWokwiConfigAck.applied, true);
  run('api-demo-rack-handler', { payload: { trayCount: 1 } });
  assert.equal(run('api-simulation-handler', {
    payload: { trayId: 'tray-demo-02', stockPercent: 14, driveWokwi: true },
  })[2].statusCode, 400);
});

test('HX711 settling keeps the last confirmed stock and cannot raise a new low-stock alert', () => {
  const store = service.createInitialStore();
  const trayId = 'tray-demo-02';
  function send(stockPercent, stable) {
    const { telemetry } = service.createSimulationPayload(store, { trayId, stockPercent });
    return service.processSecondaryMqtt(store, prefix + 'telemetry', {
      ...telemetry, deviceId: 'tray-demo-01', trayId, inputSource: 'wokwi_hx711', stable,
    });
  }
  assert.equal(send(62, true).stateMessage.payload.stockPercent, 62);
  const waiting = send(0, false);
  assert.equal(waiting.stateMessage.payload.health, 'stabilizing');
  assert.equal(waiting.stateMessage.payload.stockPercent, 62);
  assert.equal(waiting.stateMessage.payload.isLowStock, false);
  assert.equal(waiting.restockStateMessage, null);
  const settled = send(10, true);
  assert.equal(settled.stateMessage.payload.stockPercent, 10);
  assert.equal(settled.stateMessage.payload.isLowStock, true);
  assert.equal(settled.restockStateMessage.payload.quantityToOrder, 1800);
  const recovering = send(62, false);
  assert.equal(recovering.stateMessage.payload.isLowStock, true);
  assert.equal(send(62, true).stateMessage.payload.isLowStock, false);
});

test('all five HX711 trays accept a full 5 kg load', () => {
  const store = service.createInitialStore();
  const publish = (trayId, grossWeightGrams) => service.processSecondaryMqtt(store, prefix + 'telemetry', {
    deviceId: 'tray-demo-01', trayId, source: 'simulation', inputSource: 'wokwi_hx711',
    sensorValid: true, stable: true, grossWeightGrams,
  }).stateMessage.payload;

  for (const { id } of Object.values(store.configs)) {
    const full = publish(id, 5000);
    assert.equal(full.health, 'online');
    assert.equal(full.quantity, 2000);
    assert.equal(full.stockPercent, 100);
  }
  assert.equal(publish('tray-demo-01', 4338.1).quantity, 1735);
  assert.equal(publish('tray-demo-01', 5001).health, 'sensor_error');
});

test('migrates the old tray ID and default capacity while retaining custom settings and orders', () => {
  const store = service.createInitialStore();
  delete store.demoRackSchema;
  const first = store.configs['tray-demo-01'];
  delete store.configs['tray-demo-01'];
  store.configs['tray-demo'] = { ...first, id: 'tray-demo', maxCapacityUnits: 200, tareWeightGrams: 350 };
  store.trays['tray-demo'] = { id: 'tray-demo', episode: 1 };
  store.orders.push({ id: 'restock-tray-demo-1', trayId: 'tray-demo', status: 'acknowledged' });
  Object.assign(store.configs['tray-demo-02'], { maxCapacityUnits: 100, active: false });

  service.migrateDemoRack(store);
  assert.equal(store.configs['tray-demo'], undefined);
  assert.equal(store.configs['tray-demo-01'].maxCapacityUnits, 2000);
  assert.equal(store.configs['tray-demo-01'].tareWeightGrams, 0);
  assert.equal(store.configs['tray-demo-02'].maxCapacityUnits, 100);
  assert.equal(store.configs['tray-demo-02'].active, false);
  assert.equal(store.trays['tray-demo-01'].episode, 1);
  assert.deepEqual(store.orders, [{ id: 'restock-tray-demo-01-1', trayId: 'tray-demo-01', status: 'acknowledged' }]);
  const { configVersion } = store.configs['tray-demo-01'];
  service.migrateDemoRack(store);
  assert.equal(store.configs['tray-demo-01'].configVersion, configVersion);
});

test('retires old slots while preserving their history and rejects a sixth tray', () => {
  const store = service.createInitialStore();
  const trayId = 'tray-demo-06';
  store.demoRackSchema = 2;
  store.demoTrayCount = 10;
  store.configs[trayId] = { ...store.configs['tray-demo-05'], id: trayId, demoRackIndex: 6 };
  store.trays[trayId] = { id: trayId, online: true, quantity: 100 };
  store.orders.push({ id: `restock-${trayId}-1`, trayId, status: 'pending' });

  service.migrateDemoRack(store);
  assert.equal(store.demoTrayCount, 5);
  assert.equal(store.configs[trayId].active, false);
  assert.equal(store.trays[trayId].online, false);
  assert.equal(store.trays[trayId].quantity, 100);
  assert.equal(store.orders[0].trayId, trayId);
  assert.throws(() => service.configureDemoRack(store, 6), RangeError);
  assert.throws(() => service.updateTrayConfig(store, trayId, { active: true }), RangeError);
  assert.throws(() => service.createSimulationPayload(store, { trayId }), RangeError);
  assert.equal(service.processSecondaryMqtt(store, prefix + 'telemetry', {
    deviceId: 'tray-demo-01', trayId, source: 'simulation', grossWeightGrams: 500,
  }).stateMessage, undefined);
});
