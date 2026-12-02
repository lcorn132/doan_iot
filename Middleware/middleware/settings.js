const fs = require('node:fs');
const path = require('node:path');
const brokerDir = path.resolve(__dirname, '../../Network/mqtt');
const emqx = require(path.join(brokerDir, 'emqx.json'));
const profilePath = path.join(brokerDir, 'emqx.local.json');
const profile = fs.existsSync(profilePath) ? require(profilePath) : {};

process.env.INVENTORY_MQTT_HOST ||= emqx.host;
process.env.INVENTORY_MQTT_PORT ||= process.env.INVENTORY_MQTT_HOST === emqx.host ? String(emqx.port) : '1883';
process.env.WOKWI_MQTT_HOST ||= process.env.INVENTORY_MQTT_HOST;
process.env.WOKWI_MQTT_PORT ||= process.env.WOKWI_MQTT_HOST === process.env.INVENTORY_MQTT_HOST
  ? process.env.INVENTORY_MQTT_PORT : process.env.WOKWI_MQTT_HOST === emqx.host ? String(emqx.port) : '1883';

for (const prefix of ['INVENTORY_MQTT', 'WOKWI_MQTT']) {
  const host = process.env[prefix + '_HOST'];
  const port = process.env[prefix + '_PORT'];
  const useEmqx = host === emqx.host;
  const protocol = useEmqx || process.env[prefix + '_TLS'] === 'true' ? 'mqtts' : 'mqtt';
  process.env[prefix + '_URL'] = new URL(protocol + '://' + host + ':' + port).href;
  process.env[prefix + '_USERNAME'] ??= useEmqx ? profile.username || '' : '';
  process.env[prefix + '_PASSWORD'] ??= useEmqx ? profile.password || '' : '';

  if (useEmqx && (!process.env[prefix + '_USERNAME'] || !process.env[prefix + '_PASSWORD'])) {
    throw new Error('Thieu tai khoan MQTT trong Network/mqtt/emqx.local.json');
  }
}
process.env.WOKWI_BRIDGE_ENABLED ||= 'true';

module.exports = {
  flowFile: process.env.FLOWS || path.join(__dirname, 'flows.json'),
  flowFilePretty: true,
  uiHost: process.env.NODE_RED_BIND_HOST || '127.0.0.1',
  uiPort: 1880,
  httpStatic: process.env.WEB_ROOT || path.resolve(__dirname, '../../Application/web/dist'),
  httpStaticRoot: '/app',
  contextStorage: {
    default: {
      module: 'localfilesystem',
    },
  },
  functionGlobalContext: {
    inventory: require(path.join(__dirname, 'inventory.js')),
  },
  logging: {
    console: {
      level: process.env.NODE_RED_LOG_LEVEL || 'info',
      metrics: false,
      audit: false,
    },
  },
};
