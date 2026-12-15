'use strict';
// Loaded into every Node dev server the app starts (NODE_OPTIONS --require, see devServers.ts). Many dev servers listen
// on every network interface by default (Next, webpack); a preview is for this Mac only, so they get 127.0.0.1 instead.
const net = require('node:net');

const HOST = '127.0.0.1';
const local = (host) => typeof host === 'string' && (host === 'localhost' || host === '::1' || host === '[::1]' || host.startsWith('127.'));
const isPort = (v) => typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v));

const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  const [first, second] = args;
  if (first && typeof first === 'object') {
    // { port, host, … }. A pipe ({ path }), a file descriptor or another server's handle is not a network port of its own.
    if (first.path === undefined && first.fd === undefined && !first._handle && typeof first.listen !== 'function' && !local(first.host)) {
      args[0] = { ...first, port: first.port ?? 0, host: HOST };
    }
  } else if (first === undefined || first === null || typeof first === 'function') {
    if (typeof first === 'function' || !args.length) args.unshift(0, HOST);
    else if (typeof second === 'string' || second === undefined || second === null) args.splice(0, 2, 0, local(second) ? second : HOST);
    else args.splice(0, 1, 0, HOST);
  } else if (isPort(first)) {
    // (port, [host], [backlog], [callback])
    if (typeof second === 'string' || second === undefined || second === null) { if (!local(second)) args.splice(1, 1, HOST); }
    else args.splice(1, 0, HOST);
  }
  return listen.apply(this, args);
};
