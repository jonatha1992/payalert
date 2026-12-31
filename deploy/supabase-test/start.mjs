import { createGateway } from './gateway.mjs';

const server = createGateway();
server.listen(13935, '0.0.0.0');
process.once('SIGTERM', () => server.close());
