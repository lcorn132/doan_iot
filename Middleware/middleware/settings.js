const path = require('node:path');

process.env.INVENTORY_MQTT_HOST ||= '127.0.0.1';
process.env.INVENTORY_MQTT_PORT ||= '1883';
process.env.WOKWI_MQTT_HOST ||= 'broker.hivemq.com';
process.env.WOKWI_MQTT_PORT ||= '1883';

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