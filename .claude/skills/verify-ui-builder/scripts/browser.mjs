#!/usr/bin/env node
/**
 * CLI client for the verify-ui-builder browser driver. Run it through `vub browser <command> ...`,
 * which sets VUB_DRIVER_URL and VUB_DRIVER_TOKEN. Command list: header of ./lib/browser-commands.mjs.
 */
import http from 'node:http';
import path from 'node:path';

import { parseArgs } from './lib/browser-commands.mjs';

const driverUrl = process.env.VUB_DRIVER_URL;
const token = process.env.VUB_DRIVER_TOKEN;
if (!driverUrl || !token) {
  console.error("browser: VUB_DRIVER_URL/VUB_DRIVER_TOKEN not set; run this through 'vub browser' after 'vub launch'");
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2));
if (!args.command) {
  console.error('browser: missing command (see scripts/lib/browser-commands.mjs)');
  process.exit(1);
}
// The driver runs in another working directory, so local file arguments must be absolute.
if (typeof args.flags.file === 'string') args.flags.file = path.resolve(args.flags.file);

const body = JSON.stringify(args);
const request = http.request(
  `${driverUrl}/command`,
  {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(body),
      'x-vub-token': token,
    },
  },
  (response) => {
    let raw = '';
    response.on('data', (chunk) => (raw += chunk));
    response.on('end', () => {
      const result = JSON.parse(raw || '{"ok":false,"error":"empty response from driver"}');
      if (result.ok) {
        if (result.output) console.log(result.output);
        process.exit(0);
      }
      console.error(`browser: ${result.error}`);
      process.exit(1);
    });
  }
);
request.on('error', (error) => {
  console.error(`browser: driver unreachable at ${driverUrl} (${error.message}); run 'vub doctor'`);
  process.exit(1);
});
request.end(body);
