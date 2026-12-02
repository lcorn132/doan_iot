const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const composeProject = process.env.COMPOSE_PROJECT_NAME || 'nhom10_iot_verify';
const composeFile = join(__dirname, '../../Network/docker-compose.yml');
const baseUrl = `http://127.0.0.1:${process.env.NODE_RED_HOST_PORT || '1886'}`;
const tray = 'inventory/tray-demo-01';
const wokwi = 'rack30/wokwi/a6c13d8e';

function mqtt(command, args, payload) {
  const result = spawnSync('docker', [
    'compose', '-f', composeFile, '-p', composeProject, 'exec', '-T', 'mosquitto', command,
    '-h', '127.0.0.1', ...args,
  ], { input: payload && JSON.stringify(payload), encoding: 'utf8', timeout: 12000 });
  assert.equal(result.status, 0, result.error || result.stderr);
  return result.stdout.trim();
}

function retained(topic) {
  return JSON.parse(mqtt('mosquitto_sub', ['-t', topic, '-C', '1', '-W', '5']));
}

function publish(topic, payload) {
  mqtt('mosquitto_pub', ['-q', '1', '-t', topic, '-s'], payload);
}

async function api(path, method = 'GET', body) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: { 'content-type': 'application/json', connection: 'close' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  assert.ok(response.ok, `${method} ${path}: ${response.status}`);
  return response.json();
}

async function waitForTray(predicate) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const tray = (await api('/api/trays')).find(({ id }) => id === 'tray-demo-01');
    if (predicate(tray)) return tray;
    await delay(150);
  }
  assert.fail('Node-RED did not expose the expected tray state');
}

async function waitForRetained(topic, predicate) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const state = retained(topic);
    if (predicate(state)) return state;
    await delay(150);
  }
  assert.fail(`MQTT did not publish the expected retained state on ${topic}`);
}

async function main() {
  const page = await fetch(baseUrl + '/app/', { headers: { connection: 'close' } });
  assert.ok(page.ok);
  assert.match(await page.text(), /\/app\/assets\//);
  await api('/api/simulation', 'POST', { stockPercent: 25 });
  await waitForTray(state => state.stable && state.stockPercent === 25);
  const baselineOrders = (await api('/api/orders')).map(order => order.id);

  const { config } = await api('/api/trays/tray-demo-01/config', 'PUT', {
    lowThresholdPercent: 15, recoveryThresholdPercent: 15,
    maxCapacityUnits: 200, itemMassGrams: 2.5, tareWeightGrams: 350,
  });
  const version = config.configVersion;
  assert.equal(retained(tray + '/config/set').configVersion, version);
  assert.equal(retained(wokwi + '/config/tray-demo-01/set').configVersion, version);
  assert.equal(retained(tray + '/state').configVersion, version);

  const ack = { schema: '1', deviceId: 'tray-demo-01', configVersion: version, applied: true, source: 'simulation' };
  publish(wokwi + '/config/ack', ack);
  const simulated = await waitForTray(state => state.lastWokwiConfigAck?.configVersion === version);
  assert.equal(simulated.lastWokwiConfigAck.source, 'simulation');
  assert.notEqual(simulated.lastConfigAck?.configVersion, version);
  publish(tray + '/config/ack', ack);
  await waitForTray(state => state.lastConfigAck?.configVersion === version);
  assert.equal(retained(tray + '/state').lastConfigAck.applied, true);
  assert.equal(retained(tray + '/state').lastConfigAck.source, 'simulation');
  console.log(`PASS MQTT config/set → config/ack v${version}, local and simulated Wokwi topics`);

  await api('/api/simulation', 'POST', { stockPercent: 10, stable: false });
  await waitForTray(state => state.health === 'stabilizing' && state.stockPercent === 25);
  assert.deepEqual((await api('/api/orders')).map(order => order.id), baselineOrders);
  assert.equal(retained(tray + '/state').stable, false);
  await api('/api/simulation', 'POST', { stockPercent: 10 });
  await waitForTray(state => state.stable && state.isLowStock && state.stockPercent === 10);
  const restock = retained(tray + '/restock/state');
  assert.equal(restock.status, 'pending');
  assert.equal(restock.quantityToOrder, 180);
  assert.ok(!baselineOrders.includes(restock.id));
  assert.equal(retained(tray + '/state').actuatorLed, 'blinking');
  console.log('PASS unstable reading keeps last valid stock; stable 10% creates one restock with 180 units');

  await api('/api/simulation', 'POST', { stockPercent: 15 });
  await waitForTray(state => state.stockPercent === 15 && !state.isLowStock);
  assert.equal(retained(tray + '/state').actuatorLed, 'off');
  const closed = retained(tray + '/restock/state');
  assert.equal(closed.id, restock.id);
  assert.equal(closed.status, 'fulfilled');
  console.log('PASS recovery at 15% closes the same simulated restock and turns the LED off');

  publish(wokwi + '/telemetry', {
    deviceId: 'tray-demo-01', source: 'simulation', inputSource: 'wokwi_test',
    grossWeightGrams: 400, stable: true, sensorValid: true,
  });
  await waitForTray(state => state.stockPercent === 10 && state.inputSource === 'wokwi_test');
  assert.equal(retained(tray + '/state').inputSource, 'wokwi_test');
  await api('/api/simulation', 'POST', { stockPercent: 15 });
  await waitForTray(state => state.stockPercent === 15 && state.inputSource === 'web');

  const legacyTopic = 'iot/nhom10/K01-K01/telemetry';
  const legacy = { tray_id: 'K01-K01', standard_qty: 100, mass_g: 12, quantity: 12,
    percent: 12, threshold_pct: 15, valid: true, stable: true, boot_id: String(Date.now()),
    uptime_ms: 1000, inputSource: 'legacy_test' };
  publish(legacyTopic, legacy);
  await waitForRetained('inventory/K01-K01/state', state => state.stockPercent === 12);
  const legacyRestock = await waitForRetained('inventory/K01-K01/restock/state', state => state.status === 'pending');
  publish(legacyTopic, { ...legacy, mass_g: 15, quantity: 15, percent: 15, uptime_ms: 2000 });
  await waitForRetained('inventory/K01-K01/state', state => state.stockPercent === 15);
  await waitForRetained('inventory/K01-K01/restock/state', state => state.id === legacyRestock.id && state.status === 'fulfilled');
  console.log('PASS Wokwi firmware topic and legacy K01-K01 topic reach their normalized dashboard states');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
