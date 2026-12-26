import type { Socket } from 'node:net';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { defineConfig, type Plugin } from 'vitest/config';

const SAMPLE_MS = 1000;
const DELAY_SAMPLES_KEPT = 60;

interface Connection {
  socket: Socket;
  openedAt: number;
  bytesRead: number;
  lastDataAt: number;
  events: string[];
  closedAt?: number;
  reported?: boolean;
}

function noteNewData(connection: Connection) {
  if (connection.socket.bytesRead === connection.bytesRead) return;
  connection.bytesRead = connection.socket.bytesRead;
  connection.lastDataAt = Date.now();
}

// No `data` listener: it could take bytes away from `ws`
function track(socket: Socket): Connection {
  const now = Date.now();
  const connection: Connection = { socket, openedAt: now, bytesRead: socket.bytesRead, lastDataAt: now, events: [] };
  socket.on('end', () => connection.events.push('end'));
  socket.on('error', (error: NodeJS.ErrnoException) => connection.events.push(`error ${error.code}`));
  socket.on('close', () => {
    noteNewData(connection);
    connection.closedAt = Date.now();
  });
  return connection;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

// `end` comes from the page side, `error ECONNRESET` is a reset. With neither, the server dropped the
// connection itself: its heartbeat does that after 30 to 45 s without data.
function describeLoss(lost: Connection, all: Iterable<Connection>, loopDelayMs: number): string {
  const lostAt = lost.closedAt ?? Date.now();
  const how = lost.closedAt
    ? `closed at ${new Date(lostAt).toISOString()} with: ${lost.events.join(', ') || 'no end and no error'}`
    : 'not closed on the server side yet';
  const others = [...all].filter(other => other !== lost && Math.abs((other.closedAt ?? Infinity) - lostAt) < 1000);
  return [
    `Connection ${how}`,
    `Open for ${seconds(lostAt - lost.openedAt)}, no data for the last ${seconds(lostAt - lost.lastDataAt)}, ` +
      `reconnected ${seconds(Date.now() - lostAt)} later`,
    `Longest event loop delay of Vitest in the last minute: ${Math.round(loopDelayMs)} ms`,
    `Other pages lost in the same second: ${others.length}`,
    'Add these lines to the all.tooling.test-ci-stalls-with-idle-browsers entry of the Process improvement log.'
  ]
    .map(line => `[lost-test-page] ${line}`)
    .join('\n');
}

// A page reconnects after its WebSocket drops, but Vitest waits for ever for the calls lost with a test page.
// Every page load gets a new rpcId, so a repeated one is a reconnect.
function failOnLostTestPage(): Plugin {
  const connections = new Map<string | null, Connection>();
  let runningSpecFiles = (): string[] => [];
  return {
    name: 'fail-on-lost-test-page',
    configureVitest({ vitest }) {
      runningSpecFiles = () => vitest.state.getFiles().filter(file => file.result?.state === 'run').map(file => file.name);
    },
    configureServer(server) {
      if (!server.httpServer) return;

      const loopDelay = monitorEventLoopDelay();
      const recentDelays: number[] = [];
      loopDelay.enable();
      setInterval(() => {
        recentDelays.push(loopDelay.max);
        loopDelay.reset();
        if (recentDelays.length > DELAY_SAMPLES_KEPT) recentDelays.shift();
        connections.forEach(connection => {
          if (!connection.closedAt) noteNewData(connection);
        });
      }, SAMPLE_MS).unref();

      server.httpServer.on('upgrade', (request, socket: Socket) => {
        const query = new URL(request.url, 'http://localhost').searchParams;
        const type = query.get('type');
        if (type !== 'tester' && type !== 'orchestrator') return;
        const pageId = query.get('rpcId');
        const lost = connections.get(pageId);
        if (!lost) {
          connections.set(pageId, track(socket));
          return;
        }
        // Vitest refuses a main page it has given up on, and the page tries again about ten times
        if (lost.reported) return;
        lost.reported = true;

        const loopDelayMs = Math.max(loopDelay.max, ...recentDelays) / 1e6;
        const details = describeLoss(lost, connections.values(), loopDelayMs);
        if (type === 'orchestrator') {
          console.error(
            '\n[lost-test-page] The main page lost its connection to Vitest and is connecting again. ' +
              `The run is not stopped.\n${details}`
          );
          return;
        }
        console.error(
          '\n[lost-test-page] A test page lost its connection to Vitest, so the run cannot finish. ' +
            'This is not a failed test: run it again.\n' +
            `[lost-test-page] Spec files running at that moment: ${runningSpecFiles().join(', ') || 'unknown'}\n` +
            details
        );
        process.exit(1);
      });
    }
  };
}

// zone.js cannot track native async/await, so fakeAsync cannot flush it. The Angular build lowers it in
// the app and in its dependencies; the dependency optimizer of Vitest needs the same target.
export default defineConfig({
  plugins: [failOnLostTestPage()],
  optimizeDeps: {
    rolldownOptions: {
      transform: { target: 'es2016' }
    }
  }
});
