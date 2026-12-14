#!/usr/bin/env node
// Local check for the network-wait cap (RENDER_NETWORK_WAIT_MS).
//
// Starts a TCP server that accepts connections and never answers (a
// "blackhole", like a tracking-pixel host that hangs), starts server.js on a
// spare port, then posts two emails to /convert-api:
//   1. an email whose <img> points at the blackhole -> must return a JPEG
//      within the cap, with X-Render-Network-Incomplete: true
//   2. a plain email with no remote resources -> must return a JPEG with
//      X-Render-Network-Incomplete: false
// With OFFLINE_MODE=1 the pixel is blocked, so (1) also expects false.
//
// Usage: node scripts/verify-render-wait-cap.js   (needs Puppeteer's Chrome)
// Env: RENDER_NETWORK_WAIT_MS (default here 3000), VERIFY_PORT (default 5099)

const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const WAIT_MS = parseInt(process.env.RENDER_NETWORK_WAIT_MS || '3000', 10);
const PORT = parseInt(process.env.VERIFY_PORT || '5099', 10);

function eml(subject, html) {
    return [
        'From: Sender <sender@example.test>',
        'To: Recipient <recipient@example.test>',
        `Subject: ${subject}`,
        'Message-ID: <verify-' + Date.now() + '@example.test>',
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=utf-8',
        '',
        html,
        ''
    ].join('\r\n');
}

async function waitForServer(url, ms) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        try {
            const res = await fetch(url);
            if (res.ok) return;
        } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`server did not come up at ${url}`);
}

async function convert(name, emlText) {
    const started = Date.now();
    const res = await fetch(`http://127.0.0.1:${PORT}/convert-api`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eml_content: Buffer.from(emlText).toString('base64') }),
        signal: AbortSignal.timeout(60000)
    });
    const body = Buffer.from(await res.arrayBuffer());
    const result = {
        name,
        status: res.status,
        elapsedMs: Date.now() - started,
        contentType: res.headers.get('content-type'),
        networkIncomplete: res.headers.get('x-render-network-incomplete'),
        bytes: body.length,
        isJpeg: body[0] === 0xff && body[1] === 0xd8
    };
    console.log(JSON.stringify(result));
    return result;
}

async function main() {
    // Blackhole: accept, read, never reply, never close.
    const sockets = new Set();
    const blackhole = net.createServer((socket) => {
        sockets.add(socket);
        socket.on('data', () => {});
        socket.on('close', () => sockets.delete(socket));
    });
    await new Promise((r) => blackhole.listen(0, '127.0.0.1', r));
    const bhPort = blackhole.address().port;
    console.log(`blackhole listening on 127.0.0.1:${bhPort}; RENDER_NETWORK_WAIT_MS=${WAIT_MS}`);

    const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
        env: { ...process.env, PORT: String(PORT), RENDER_NETWORK_WAIT_MS: String(WAIT_MS), LOG_FORMAT: 'json' },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    const logLines = [];
    server.stdout.on('data', (d) => logLines.push(...d.toString().split('\n').filter(Boolean)));
    server.stderr.on('data', (d) => logLines.push(...d.toString().split('\n').filter(Boolean)));

    let ok = true;
    try {
        await waitForServer(`http://127.0.0.1:${PORT}/ping`, 20000);

        const hung = await convert('blackhole-pixel', eml('Hung pixel',
            `<html><body><h1>Hello</h1><p>Body text renders.</p>` +
            `<img src="http://127.0.0.1:${bhPort}/pixel.gif" width="1" height="1"></body></html>`));
        // In OFFLINE_MODE the pixel is blocked outright, so the page completes.
        const expectIncomplete = process.env.OFFLINE_MODE === '1' ? 'false' : 'true';
        ok = ok && hung.status === 200 && hung.isJpeg && hung.networkIncomplete === expectIncomplete
            && hung.elapsedMs < WAIT_MS + 10000;

        const normal = await convert('normal', eml('Normal',
            '<html><body><h1>Normal email</h1><p>No remote resources.</p></body></html>'));
        ok = ok && normal.status === 200 && normal.isJpeg && normal.networkIncomplete === 'false';

        console.log('--- server log lines (success / close / errors) ---');
        for (const line of logLines) {
            if (/Successfully transformed|page closed|Failed to close|Error processing|Network wait cap/.test(line)) {
                console.log(line);
            }
        }
    } finally {
        server.kill('SIGTERM');
        for (const s of sockets) s.destroy();
        blackhole.close();
    }
    console.log(ok ? 'PASS' : 'FAIL');
    process.exit(ok ? 0 : 1);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
