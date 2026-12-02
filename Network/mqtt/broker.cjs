const { createServer } = require('node:net');
const createBroker = require('aedes');

const host = '127.0.0.1';
const port = Number(process.env.INVENTORY_MQTT_PORT || 1883);
const broker = createBroker();
const server = createServer(broker.handle);

server.on('error', error => {
  console.error(`MQTT ${host}:${port}: ${error.message}`);
  process.exitCode = 1;
  broker.close();
});

server.listen(port, host, () => {
  console.log(`MQTT ${host}:${server.address().port}`);
});

function stop() {
  server.close();
  broker.close();
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
