/**
 * OpenConnector sidecar (DASH-351 spike, behind DASH_EXPERIMENTAL_CONNECTORS).
 *
 * A small helper program bundled inside Dash.app. Dash's main process
 * (dash-core `electron/connectors/openConnectorHost.js`) starts it on first
 * use and talks to it over 127.0.0.1 only. It runs on its own Bun runtime
 * because Electron 39's Node (22.22.1) is older than OpenConnector's
 * minimum (22.23.4, a Brotli CVE fix).
 *
 * Config comes only from the environment Dash passes (never argv, which
 * other processes can read):
 *   OC_PORT            port to listen on (Dash picks it; required)
 *   OC_DATA_DIR        writable folder for SQLite and transit files (required)
 *   OC_ENCRYPTION_KEY  encrypts stored credentials (required)
 *   OC_ADMIN_TOKEN     bearer token for management APIs (required)
 *   OC_RUNTIME_TOKEN   bearer token for /v1 and /mcp (required)
 *
 * On start it prints one JSON line to stdout: {"ready":true,"port":N,"ms":T}.
 */
import { serve } from "@hono/node-server";
import { createConnectorRuntime } from "@oomol-lab/open-connector";

const started = Date.now();
const HOST = "127.0.0.1";

function required(name) {
    const value = process.env[name];
    if (!value) {
        process.stderr.write(`open-connector sidecar: ${name} is required\n`);
        process.exit(2);
    }
    return value;
}

const port = Number(required("OC_PORT"));
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    process.stderr.write("open-connector sidecar: OC_PORT is not a port\n");
    process.exit(2);
}

const connector = await createConnectorRuntime({
    dataDir: required("OC_DATA_DIR"),
    publicOrigin: `http://${HOST}:${port}`,
    encryptionKey: required("OC_ENCRYPTION_KEY"),
    adminToken: required("OC_ADMIN_TOKEN"),
    runtimeToken: required("OC_RUNTIME_TOKEN"),
    apiReference: false,
    // One user, on their own Mac: apps they run at home (Home Assistant) are
    // at private addresses. This Mac itself and reserved ones stay blocked.
    network: { allowPrivateNetwork: true },
    oauthCloseDelaySeconds: 0,
    logger: {
        // Never log request bodies or tokens: messages only, to stderr.
        error: (msg) => process.stderr.write(`[oc:error] ${String(msg)}\n`),
        warn: (msg) => process.stderr.write(`[oc:warn] ${String(msg)}\n`),
        info: () => {},
    },
});

const server = serve(
    { fetch: (request) => connector.fetch(request), port, hostname: HOST },
    () => {
        process.stdout.write(
            `${JSON.stringify({
                ready: true,
                port,
                ms: Date.now() - started,
            })}\n`
        );
    }
);

let closing = false;
async function shutdown() {
    if (closing) return;
    closing = true;
    server.close();
    await connector.close();
    process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
// Dash closes our stdin when it quits or crashes: never outlive it.
process.stdin.on("end", shutdown);
process.stdin.resume();
