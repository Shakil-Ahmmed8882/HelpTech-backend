import dns from 'dns';
import { Server } from 'http';
import mongoose from 'mongoose';
import app from './app';
import config from './app/config';

// Node's resolver can't answer the SRV lookup that mongodb+srv:// needs on some networks
// (querySrv ECONNREFUSED). Use public DNS for it; set DNS_SERVERS=a,b to override.
dns.setServers(
  (process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()),
);

let server: Server;

async function main() {
  try {
    await mongoose.connect(config.database_url as string);

    server = app.listen(config.port, () => {
      console.log(`app is listening on port ${config.port}`);
    });
  } catch (err) {
    console.log(err);
    process.exit(1);
  }
}

main();

process.on('unhandledRejection', (err) => {
  console.log(`😈 unahandledRejection is detected , shutting down ...`, err);
  if (server) {
    server.close(() => {
      process.exit(1);
    });
  }
  process.exit(1);
});

process.on('uncaughtException', () => {
  console.log(`😈 uncaughtException is detected , shutting down ...`);
  process.exit(1);
});
