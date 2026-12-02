const LOW_STOCK_PERCENT = 15;
const RECOVERY_PERCENT = LOW_STOCK_PERCENT;
const DEFAULT_TRAY_ID = 'tray-demo-01';
const PREVIOUS_FIRST_TRAY_ID = 'tray-demo';
const DEMO_CONFIG_VERSION = 2;
const DEMO_RACK_SCHEMA = 3;
const WOKWI_FULL_SCALE_GRAMS = 5000;
const WOKWI_WEIGHT_TOLERANCE_GRAMS = 0.01;
const WOKWI_PRESENCE_TIMEOUT_MS = 30_000;
const LEGACY_TRAY_ID = 'K01-K01';
const WOKWI_PREFIX = 'rack30/wokwi/a6c13d8e/';
const LEGACY_PREFIX = 'iot/nhom10/K01-K01/';

const MAX_DEMO_TRAYS = 5;
const DEMO_TRAY_IDS = Array.from({ length: MAX_DEMO_TRAYS }, (_, index) => demoTrayId(index + 1));

function demoTrayId(index) {
  return `tray-demo-${String(index).padStart(2, '0')}`;
}

function isDemoTrayId(trayId) {
  return DEMO_TRAY_IDS.includes(trayId);
}

function defaultDemoTrayConfig(index, baseConfig) {
  return {
    ...baseConfig,
    id: demoTrayId(index),
    name: index === 1 ? baseConfig.name : `Khay linh kiện M3 ${index}`,
    sku: index === 1 ? baseConfig.sku : `M3-WASHER-${String(index).padStart(2, '0')}`,
    configVersion: DEMO_CONFIG_VERSION,
    active: true,
    recoveryThresholdPercent: index === 1 ? baseConfig.recoveryThresholdPercent : 20,
    demoRackIndex: index,
  };
}

function updateTrayRuntimeForActivation(store, trayId) {
  const runtime = store.trays[trayId];
  if (!runtime) return;

  store.trays[trayId] = {
    ...runtime,
    online: false,
    health: 'offline',
    sensorValid: false,
    isLowStock: false,
    actuatorLed: 'off',
  };
}

function calculateInventory({
  grossWeightGrams,
  tareWeightGrams,
  itemMassGrams,
  maxCapacityUnits,
}) {
  const values = [
    grossWeightGrams,
    tareWeightGrams,
    itemMassGrams,
    maxCapacityUnits,
  ];

  if (!values.every(Number.isFinite)) {
    throw new TypeError('Inventory inputs must be finite numbers');
  }
  if (grossWeightGrams < 0 || tareWeightGrams < 0 || itemMassGrams <= 0
    || maxCapacityUnits <= 0 || !Number.isInteger(maxCapacityUnits)) {
    throw new RangeError('Weights must be non-negative and capacity must be a positive integer');
  }

  const netWeightGrams = Math.max(0, grossWeightGrams - tareWeightGrams);
  const quantity = Math.min(
    maxCapacityUnits,
    Math.round(netWeightGrams / itemMassGrams),
  );
  const stockPercent = Math.min(100, 100 * quantity / maxCapacityUnits);

  return {
    netWeightGrams,
    quantity,
    stockPercent,
  };
}

function transitionStockAlert({
  stockPercent,
  isLowStock = false,
  episode = 0,
  lowThreshold = LOW_STOCK_PERCENT,
  recoveryThreshold = RECOVERY_PERCENT,
}) {
  if (![stockPercent, episode, lowThreshold, recoveryThreshold].every(Number.isFinite)) {
    throw new TypeError('Stock transition inputs must be finite numbers');
  }
  if (stockPercent < 0 || stockPercent > 100 || episode < 0 || !Number.isInteger(episode)
    || lowThreshold < 0 || lowThreshold >= 100 || recoveryThreshold > 100
    || recoveryThreshold < lowThreshold) {
    throw new RangeError('Recovery threshold must be at least the low threshold and at most 100%');
  }

  if (!isLowStock && stockPercent < lowThreshold) {
    return {
      isLowStock: true,
      episode: episode + 1,
      event: 'low_stock',
    };
  }

  if (isLowStock && stockPercent >= recoveryThreshold) {
    return {
      isLowStock: false,
      episode,
      event: 'recovered',
    };
  }

  return {
    isLowStock,
    episode,
    event: null,
  };
}

function createInitialStore() {
  const store = {
    demoRackSchema: DEMO_RACK_SCHEMA,
    configs: {
      [DEFAULT_TRAY_ID]: {
        id: DEFAULT_TRAY_ID,
        name: 'Khay linh kiện M3',
        sku: 'M3-WASHER',
        itemMassGrams: 2.5,
        maxCapacityUnits: 2000,
        tareWeightGrams: 0,
        lowThresholdPercent: LOW_STOCK_PERCENT,
        recoveryThresholdPercent: RECOVERY_PERCENT,
        configVersion: DEMO_CONFIG_VERSION,
      },
    },
    trays: {},
    orders: [],
    alerts: [],
    nextAlertId: 1,
  };
  return configureDemoRack(store, MAX_DEMO_TRAYS).store;
}

function ensureStore(store) {
  return store && store.configs && store.trays && Array.isArray(store.orders)
    ? store
    : createInitialStore();
}

function migrateDemoCalibration(store) {
  const previousConfig = store.configs[PREVIOUS_FIRST_TRAY_ID];
  if (previousConfig) {
    store.configs[DEFAULT_TRAY_ID] ??= { ...previousConfig, id: DEFAULT_TRAY_ID };
    delete store.configs[PREVIOUS_FIRST_TRAY_ID];
  }
  const previousState = store.trays[PREVIOUS_FIRST_TRAY_ID];
  if (previousState) {
    store.trays[DEFAULT_TRAY_ID] ??= { ...previousState, id: DEFAULT_TRAY_ID };
    delete store.trays[PREVIOUS_FIRST_TRAY_ID];
  }
  for (const entry of [...store.orders, ...(store.alerts || [])]) {
    if (entry.trayId !== PREVIOUS_FIRST_TRAY_ID) continue;
    entry.trayId = DEFAULT_TRAY_ID;
    if (entry.id.startsWith(`restock-${PREVIOUS_FIRST_TRAY_ID}-`)) {
      entry.id = entry.id.replace(PREVIOUS_FIRST_TRAY_ID, DEFAULT_TRAY_ID);
    }
  }

  const defaults = createInitialStore().configs;
  for (const [id, defaultConfig] of Object.entries(defaults)) {
    const config = store.configs[id] ?? { ...defaultConfig, active: defaultConfig.demoRackIndex <= (store.demoTrayCount ?? MAX_DEMO_TRAYS) };
    config.demoRackIndex = defaultConfig.demoRackIndex;
    if (config.itemMassGrams === 2.5 && config.maxCapacityUnits === 200 && config.tareWeightGrams === 350) {
      config.maxCapacityUnits = defaultConfig.maxCapacityUnits;
      config.tareWeightGrams = defaultConfig.tareWeightGrams;
    }
    config.configVersion = Math.max(DEMO_CONFIG_VERSION, (Number(config.configVersion) || 0) + 1);
    store.configs[id] = config;
  }
}

function migrateDemoRack(currentStore) {
  const store = ensureStore(currentStore);
  if (store.demoRackSchema === DEMO_RACK_SCHEMA) return store;

  if (store.demoRackSchema !== DEMO_CONFIG_VERSION) migrateDemoCalibration(store);
  for (const config of Object.values(store.configs)) {
    if (isDemoTrayId(config.id)) continue;
    config.active = false;
    updateTrayRuntimeForActivation(store, config.id);
  }
  store.demoTrayCount = DEMO_TRAY_IDS.filter(id => store.configs[id]?.active !== false).length;
  store.demoRackSchema = DEMO_RACK_SCHEMA;
  return store;
}

function configureDemoRack(currentStore, requestedCount) {
  const store = ensureStore(currentStore);
  const trayCount = Number(requestedCount);
  if (!Number.isInteger(trayCount) || trayCount < 1 || trayCount > MAX_DEMO_TRAYS) {
    throw new RangeError(`trayCount must be an integer between 1 and ${MAX_DEMO_TRAYS}`);
  }

  const baseConfig = store.configs[DEFAULT_TRAY_ID];
  const configs = [];
  for (let index = 1; index <= MAX_DEMO_TRAYS; index += 1) {
    const id = demoTrayId(index);
    const config = store.configs[id] || defaultDemoTrayConfig(index, baseConfig);
    const active = index <= trayCount;
    if (config.active !== active) config.configVersion += 1;
    config.active = active;
    config.demoRackIndex = index;
    store.configs[id] = config;
    if (!config.active) updateTrayRuntimeForActivation(store, id);
    configs.push(config);
  }

  store.demoTrayCount = trayCount;
  return { store, trayCount, configs };
}

function appendAlert(store, trayId, type, message, timestamp) {
  const alert = {
    id: `alert-${store.nextAlertId++}`,
    trayId,
    type,
    message,
    createdAt: timestamp,
    acknowledged: false,
  };
  store.alerts.unshift(alert);
  store.alerts = store.alerts.slice(0, 100);
  return alert;
}

function processTelemetry(currentStore, topic, payload, timestamp = new Date().toISOString(), legacy) {
  const store = ensureStore(currentStore);
  const match = /^inventory\/([^/]+)\/telemetry$/.exec(topic || '');
  if (!match || !payload || typeof payload !== 'object') {
    return { store, stateMessage: null, alertMessage: null, restockMessage: null };
  }

  const trayId = match[1];
  const config = legacy?.config || store.configs[trayId];
  if (config?.active === false || (trayId.startsWith('tray-demo-') && !isDemoTrayId(trayId))) return { store };
  const previous = store.trays[trayId] || {
    id: trayId,
    online: true,
    health: 'online',
    isLowStock: false,
    episode: 0,
  };
  const rawWeight = payload.grossWeightGrams;
  const grossWeightGrams = typeof rawWeight === 'number' || (typeof rawWeight === 'string' && rawWeight.trim())
    ? Number(rawWeight)
    : NaN;
  const configuredLimit = config
    ? config.tareWeightGrams + config.maxCapacityUnits * config.itemMassGrams * 1.1
    : Infinity;
  const maxGrossWeight = config?.demoRackIndex
    ? Math.min(configuredLimit, WOKWI_FULL_SCALE_GRAMS) + WOKWI_WEIGHT_TOLERANCE_GRAMS
    : configuredLimit;
  const weightInRange = Number.isFinite(grossWeightGrams) && (!config || (
      grossWeightGrams >= config.tareWeightGrams - Math.max(5, config.itemMassGrams)
      && grossWeightGrams <= maxGrossWeight
    ));
  const sensorValid = payload.sensorValid !== false && (Boolean(legacy) || weightInRange);
  let alertMessage = null;
  let restockMessage = null;
  let restockStateMessage = null;
  let next = {
    ...previous,
    id: trayId,
    online: true,
    source: payload.source === 'simulation' ? 'simulation' : 'real',
    inputSource: payload.inputSource || 'inventory_mqtt',
    updatedAt: timestamp,
    telemetryAt: timestamp,
    sensorValid,
    stable: sensorValid && payload.stable !== false,
    ...(config?.configVersion && { configVersion: config.configVersion }),
    ...(legacy?.heartbeat && { legacyHeartbeat: legacy.heartbeat }),
  };

  if (!sensorValid) {
    next.health = 'sensor_error';
    if (previous.health !== 'sensor_error') {
      const alert = appendAlert(store, trayId, 'sensor_error', 'Cảm biến cân lỗi hoặc dữ liệu không hợp lệ.', timestamp);
      alertMessage = { topic: `inventory/${trayId}/alert`, payload: alert };
    }
  } else if (!next.stable) {
    next.health = 'stabilizing';
  } else if (config) {
    const inventory = legacy?.inventory || calculateInventory({
      grossWeightGrams,
      tareWeightGrams: config.tareWeightGrams,
      itemMassGrams: config.itemMassGrams,
      maxCapacityUnits: config.maxCapacityUnits,
    });
    const transition = transitionStockAlert({
      stockPercent: inventory.stockPercent,
      isLowStock: previous.isLowStock,
      episode: previous.episode,
      lowThreshold: config.lowThresholdPercent,
      recoveryThreshold: config.recoveryThresholdPercent,
    });
    next = {
      ...next,
      ...inventory,
      sku: config.sku,
      name: config.name,
      maxCapacityUnits: config.maxCapacityUnits,
      health: 'online',
      isLowStock: transition.isLowStock,
      episode: transition.episode,
      actuatorLed: transition.isLowStock ? 'blinking' : 'off',
    };

    if (transition.event === 'low_stock') {
      const alert = appendAlert(store, trayId, 'low_stock', `Tồn kho ${inventory.stockPercent.toFixed(1)}%, dưới ngưỡng ${config.lowThresholdPercent}%.`, timestamp);
      const orderId = `restock-${trayId}-${transition.episode}`;
      let order = store.orders.find((item) => item.id === orderId);
      if (!order) {
        order = {
          id: orderId,
          trayId,
          sku: config.sku,
          quantityToOrder: Math.max(0, config.maxCapacityUnits - inventory.quantity),
          status: 'pending',
          createdAt: timestamp,
        };
        store.orders.unshift(order);
        store.orders = store.orders.slice(0, 100);
      }
      alertMessage = { topic: `inventory/${trayId}/alert`, payload: alert };
      restockMessage = { topic: `inventory/${trayId}/restock`, payload: order };
      restockStateMessage = {
        topic: `inventory/${trayId}/restock/state`,
        payload: order,
        retain: true,
      };
    } else if (transition.event === 'recovered') {
      const alert = appendAlert(store, trayId, 'recovered', `Tồn kho đã phục hồi lên ${inventory.stockPercent.toFixed(1)}%.`, timestamp);
      alertMessage = { topic: `inventory/${trayId}/alert`, payload: alert };
      const orderId = `restock-${trayId}-${transition.episode}`;
      const order = store.orders.find(item => item.id === orderId);
      if (order && ['pending', 'acknowledged'].includes(order.status)) {
        restockStateMessage = updateOrderStatus(store, orderId, 'fulfilled', timestamp).stateMessage;
      }
    }
  } else {
    next.health = 'unconfigured';
  }

  store.trays[trayId] = next;
  return {
    store,
    stateMessage: {
      topic: `inventory/${trayId}/state`,
      payload: next,
      retain: true,
    },
    alertMessage,
    restockMessage,
    restockStateMessage,
  };
}

function getWokwiStatus(store, now = Date.now()) {
  const lastSeenAt = store.wokwi?.lastSeenAt;
  const age = now - Date.parse(lastSeenAt);
  return {
    connected: store.wokwi?.connected === true && age >= 0 && age < WOKWI_PRESENCE_TIMEOUT_MS,
    ...(lastSeenAt && { lastSeenAt }),
  };
}

function processSecondaryMqtt(currentStore, topic, payload, retained, timestamp = new Date().toISOString()) {
  const store = ensureStore(currentStore);
  const ignored = { store };
  if (topic === WOKWI_PREFIX + 'telemetry') {
    const trayId = payload?.trayId ?? payload?.deviceId;
    if (retained || payload?.deviceId !== DEFAULT_TRAY_ID || payload.source !== 'simulation'
      || !store.configs[trayId]?.demoRackIndex || store.configs[trayId].active === false) return ignored;
    const { inputSource } = payload;
    if (!['wokwi_hx711', 'wokwi_web', 'wokwi_test', undefined].includes(inputSource)) return ignored;
    if (inputSource === 'wokwi_hx711' || inputSource === 'wokwi_web') {
      store.wokwi = { connected: true, lastSeenAt: timestamp };
    }
    return processTelemetry(store, `inventory/${trayId}/telemetry`, {
      ...payload,
      inputSource: inputSource || 'wokwi_mqtt',
    }, timestamp);
  }
  if (topic === WOKWI_PREFIX + 'status') {
    if (payload?.deviceId !== DEFAULT_TRAY_ID || typeof payload.online !== 'boolean'
      || (retained && payload.online)) return ignored;
    return updateWokwiPresence(store, payload.online, timestamp);
  }
  const legacyTopic = `inventory/${LEGACY_TRAY_ID}`;
  const previous = store.trays[LEGACY_TRAY_ID];
  if (topic === LEGACY_PREFIX + 'availability') {
    const status = String(payload).trim();
    if (!['online', 'offline'].includes(status) || (retained && status === 'online')) return ignored;
    if (status === 'offline' && previous?.online && previous.telemetryAt
      && Date.parse(timestamp) - Date.parse(previous.telemetryAt) < 30_000) return ignored;
    return processDeviceStatus(store, legacyTopic + '/status', { online: status === 'online' }, timestamp);
  }
  if (topic !== LEGACY_PREFIX + 'telemetry' || retained || payload?.tray_id !== LEGACY_TRAY_ID
    || typeof payload.stable !== 'boolean' || typeof payload.valid !== 'boolean') return ignored;

  let heartbeat;
  if (typeof payload.boot_id === 'string' && Number.isFinite(payload.uptime_ms) && payload.uptime_ms >= 0) {
    heartbeat = { boot: payload.boot_id, uptime: payload.uptime_ms };
    if (previous?.legacyHeartbeat?.boot === heartbeat.boot
      && previous.legacyHeartbeat.uptime >= heartbeat.uptime) return ignored;
  }
  const { mass_g: mass, quantity, standard_qty: capacity, percent, threshold_pct: threshold } = payload;
  const normalized = {
    source: 'simulation',
    inputSource: payload.inputSource === 'legacy_test' ? 'legacy_test' : 'legacy_mqtt',
    sensorValid: payload.valid || !payload.stable,
    stable: payload.stable,
  };
  if (!payload.valid || !payload.stable) {
    return processTelemetry(store, legacyTopic + '/telemetry', normalized, timestamp, { heartbeat });
  }
  if (!Number.isFinite(mass) || mass < 0 || !Number.isInteger(capacity) || capacity <= 0
    || !Number.isInteger(quantity) || quantity < 0 || quantity > capacity
    || !Number.isFinite(percent) || percent < 0 || percent > 100
    || threshold !== LOW_STOCK_PERCENT) return ignored;
  const item = typeof payload.item === 'string' && payload.item.trim() ? payload.item : LEGACY_TRAY_ID;
  return processTelemetry(store, legacyTopic + '/telemetry', normalized, timestamp, {
    heartbeat,
    config: { name: item, sku: item, maxCapacityUnits: capacity, lowThresholdPercent: threshold, recoveryThresholdPercent: threshold },
    inventory: { netWeightGrams: mass, quantity, stockPercent: percent },
  });
}

function updateWokwiPresence(store, online, timestamp, lastSeenAt = timestamp) {
  store.wokwi = { connected: online, lastSeenAt };
  const configs = Object.values(store.configs).filter(config => {
    if (!isDemoTrayId(config.id) || config.active === false) return false;
    const tray = store.trays[config.id];
    return (!tray?.inputSource || tray.inputSource.startsWith('wokwi_'))
      && (online || tray?.online === true);
  });
  const results = configs.map(config =>
    processDeviceStatus(store, `inventory/${config.id}/status`, { online }, timestamp));
  return {
    store,
    stateMessages: results.map(item => item.stateMessage),
    alertMessages: results.map(item => item.alertMessage).filter(Boolean),
  };
}

function expirePresence(currentStore, timestamp = new Date().toISOString()) {
  const store = ensureStore(currentStore);
  const wokwi = store.wokwi?.connected === true && !getWokwiStatus(store, Date.parse(timestamp)).connected
    ? updateWokwiPresence(store, false, timestamp, store.wokwi.lastSeenAt)
    : { stateMessages: [], alertMessages: [] };
  const legacy = expireLegacyPresence(store, timestamp);
  return {
    store,
    stateMessages: [...wokwi.stateMessages, legacy.stateMessage].filter(Boolean),
    alertMessages: [...wokwi.alertMessages, legacy.alertMessage].filter(Boolean),
  };
}

function expireLegacyPresence(store, timestamp = new Date().toISOString()) {
  const previous = store.trays[LEGACY_TRAY_ID];
  const lastSeen = previous?.telemetryAt || previous?.updatedAt;
  if (!previous?.online || Date.parse(timestamp) - Date.parse(lastSeen) < 30_000) return { store };
  return processDeviceStatus(store, `inventory/${LEGACY_TRAY_ID}/status`, { online: false }, timestamp);
}

function processDeviceStatus(currentStore, topic, payload, timestamp = new Date().toISOString()) {
  const store = ensureStore(currentStore);
  const match = /^inventory\/([^/]+)\/status$/.exec(topic || '');
  if (!match || !payload || typeof payload.online !== 'boolean') {
    return { store, stateMessage: null, alertMessage: null };
  }

  const trayId = match[1];
  if (trayId.startsWith('tray-demo-') && !isDemoTrayId(trayId)) {
    return { store, stateMessage: null, alertMessage: null };
  }
  const previous = store.trays[trayId] || { id: trayId, online: true, isLowStock: false, episode: 0 };
  const next = {
    ...previous,
    online: payload.online,
    health: payload.online
      ? previous.sensorValid === false ? 'sensor_error' : previous.stable === false ? 'stabilizing' : 'online'
      : 'offline',
    updatedAt: timestamp,
  };
  let alertMessage = null;

  if (payload.online !== previous.online) {
    const type = payload.online ? 'device_online' : 'device_offline';
    const text = payload.online ? 'Thiết bị đã kết nối lại.' : 'Thiết bị đang ngoại tuyến.';
    const alert = appendAlert(store, trayId, type, text, timestamp);
    alertMessage = { topic: `inventory/${trayId}/alert`, payload: alert };
  }

  store.trays[trayId] = next;
  return {
    store,
    stateMessage: {
      topic: `inventory/${trayId}/state`,
      payload: next,
      retain: true,
    },
    alertMessage,
  };
}

function processConfigAck(currentStore, topic, payload, timestamp = new Date().toISOString()) {
  const store = ensureStore(currentStore);
  const local = /^inventory\/([^/]+)\/config\/ack$/.exec(topic || '');
  const wokwi = topic === 'rack30/wokwi/a6c13d8e/config/ack';
  const trayId = wokwi ? payload?.trayId ?? DEFAULT_TRAY_ID : local?.[1];
  const config = store.configs[trayId];
  if (!isDemoTrayId(trayId) || !config || !payload || typeof payload.applied !== 'boolean'
    || (wokwi && !config.demoRackIndex)
    || (payload.deviceId !== undefined && payload.deviceId !== (wokwi ? DEFAULT_TRAY_ID : trayId))
    || payload.configVersion !== config.configVersion) {
    return { store, stateMessage: null, alertMessage: null };
  }

  const previous = store.trays[trayId] || { id: trayId, online: false, health: 'awaiting_data', isLowStock: false, episode: 0 };
  const ackKey = wokwi ? 'lastWokwiConfigAck' : 'lastConfigAck';
  const lastAck = previous[ackKey];
  const source = wokwi || payload.source === 'simulation' ? 'simulation' : undefined;
  if (lastAck?.configVersion === payload.configVersion && lastAck.applied === payload.applied
    && lastAck.source === source) {
    return { store, stateMessage: null, alertMessage: null };
  }
  const next = {
    ...previous,
    configVersion: config.configVersion,
    [ackKey]: {
      configVersion: payload.configVersion,
      applied: payload.applied,
      ...(source && { source }),
      message: String(payload.message || ''),
      updatedAt: timestamp,
    },
  };
  let alertMessage = null;

  if (!payload.applied) {
    const alert = appendAlert(
      store,
      trayId,
      'config_error',
      `${wokwi ? 'Mô phỏng Wokwi' : 'Thiết bị'} từ chối cấu hình: ${next[ackKey].message || 'không rõ nguyên nhân'}.`,
      timestamp,
    );
    alertMessage = { topic: `inventory/${trayId}/alert`, payload: alert };
  }

  store.trays[trayId] = next;
  return {
    store,
    stateMessage: { topic: `inventory/${trayId}/state`, payload: next, retain: true },
    alertMessage,
  };
}

function createSimulationPayload(currentStore, input = {}) {
  const store = ensureStore(currentStore);
  const trayId = input.trayId || DEFAULT_TRAY_ID;
  const config = store.configs[trayId];
  if (!isDemoTrayId(trayId) || !config || config.active === false) {
    throw new RangeError(`Unknown or inactive tray: ${trayId}`);
  }
  if (input.sensorValid === false) {
    return {
      trayId,
      telemetry: {
        source: 'simulation',
        inputSource: 'web',
        sensorValid: false,
      },
      status: { online: input.online !== false, source: 'simulation' },
    };
  }

  const stockPercent = input.stockPercent === undefined ? 100 : Number(input.stockPercent);
  if (!Number.isFinite(stockPercent) || stockPercent < 0 || stockPercent > 100) {
    throw new RangeError('stockPercent must be between 0 and 100');
  }

  return {
    trayId,
    telemetry: {
      source: 'simulation',
      inputSource: 'web',
      sensorValid: true,
      stable: input.stable !== false,
      grossWeightGrams: config.tareWeightGrams
        + config.maxCapacityUnits * config.itemMassGrams * stockPercent / 100,
    },
    status: { online: input.online !== false, source: 'simulation' },
  };
}

function createWokwiConfigMessage(config) {
  return {
    topic: WOKWI_PREFIX + `config/${config.id}/set`,
    payload: { schema: '1', ...config },
    qos: 1,
    retain: true,
  };
}

function updateTrayConfig(currentStore, trayId, input) {
  const store = ensureStore(currentStore);
  if (!isDemoTrayId(trayId)) throw new RangeError(`Unknown tray: ${trayId}`);
  const previous = store.configs[trayId];
  const config = {
    ...previous,
    ...input,
    id: trayId,
    configVersion: (Number(previous.configVersion) || 0) + 1,
  };
  if (config.active !== undefined && typeof config.active !== 'boolean') {
    throw new TypeError('active must be a boolean');
  }
  const numericFields = [
    'itemMassGrams',
    'maxCapacityUnits',
    'tareWeightGrams',
    'lowThresholdPercent',
    'recoveryThresholdPercent',
  ];
  for (const field of numericFields) {
    if (!Number.isFinite(Number(config[field]))) {
      throw new TypeError(`${field} must be a finite number`);
    }
    config[field] = Number(config[field]);
  }
  if (config.itemMassGrams <= 0 || config.maxCapacityUnits <= 0
    || !Number.isInteger(config.maxCapacityUnits) || config.tareWeightGrams < 0) {
    throw new RangeError('Item mass/capacity must be positive and tare weight cannot be negative');
  }
  if (config.demoRackIndex
    && config.tareWeightGrams + config.maxCapacityUnits * config.itemMassGrams > WOKWI_FULL_SCALE_GRAMS + WOKWI_WEIGHT_TOLERANCE_GRAMS) {
    throw new RangeError('Tổng khối lượng linh kiện và khay không được vượt quá 5 kg');
  }
  if (config.lowThresholdPercent < 0 || config.lowThresholdPercent >= 100
    || config.recoveryThresholdPercent < config.lowThresholdPercent
    || config.recoveryThresholdPercent > 100) {
    throw new RangeError('Recovery threshold must be at least the low threshold and at most 100%');
  }
  if (!config.sku || !config.name) {
    throw new TypeError('Tray name and SKU are required');
  }
  store.configs[trayId] = config;
  if (previous.active !== config.active) updateTrayRuntimeForActivation(store, trayId);
  const state = {
    ...(store.trays[trayId] || { id: trayId, online: false, health: 'awaiting_data', isLowStock: false, episode: 0 }),
    configVersion: config.configVersion,
  };
  store.trays[trayId] = state;
  return {
    store,
    config,
    stateMessage: { topic: `inventory/${trayId}/state`, payload: state, retain: true },
  };
}

function acknowledgeRestock(currentStore, topic, payload, retained, timestamp = new Date().toISOString()) {
  const store = ensureStore(currentStore);
  const trayId = /^inventory\/([^/]+)\/restock\/ack$/.exec(topic || '')?.[1];
  if (retained || !isDemoTrayId(trayId) || store.configs[trayId]?.active === false
    || typeof payload?.orderId !== 'string') return { store };

  const latest = store.orders.find(order => order.trayId === trayId);
  if (latest?.id !== payload.orderId || latest.status !== 'pending') return { store };
  return updateOrderStatus(store, latest.id, 'acknowledged', timestamp);
}

function updateOrderStatus(currentStore, orderId, status, timestamp = new Date().toISOString()) {
  const store = ensureStore(currentStore);
  const allowed = ['pending', 'acknowledged', 'fulfilled', 'cancelled'];
  if (!allowed.includes(status)) {
    throw new RangeError('Invalid restock order status');
  }
  const order = store.orders.find((item) => item.id === orderId);
  if (!order) {
    throw new RangeError(`Unknown restock order: ${orderId}`);
  }
  order.status = status;
  order.updatedAt = timestamp;
  return {
    store,
    order,
    stateMessage: {
      topic: `inventory/${order.trayId}/restock/state`,
      payload: order,
      retain: true,
    },
  };
}

module.exports = {
  DEFAULT_TRAY_ID,
  LOW_STOCK_PERCENT,
  RECOVERY_PERCENT,
  createInitialStore,
  isDemoTrayId,
  migrateDemoRack,
  configureDemoRack,
  calculateInventory,
  transitionStockAlert,
  processTelemetry,
  getWokwiStatus,
  processSecondaryMqtt,
  expireLegacyPresence,
  expirePresence,
  processDeviceStatus,
  processConfigAck,
  createWokwiConfigMessage,
  createSimulationPayload,
  updateTrayConfig,
  acknowledgeRestock,
  updateOrderStatus,
};
