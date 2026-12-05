// Local stand-in for a website's revalidate endpoint: prints every call.
//   pnpm exec tsx scripts/mock-revalidate.ts   → http://localhost:3999/api/revalidate
// Point a site's revalidationUrl at it (dashboard → Websites), then edit content mapped to that site.
// MOCK_STATUS=500 makes it fail, to see ok:false in the logs.
import { createServer } from 'node:http';

const port = Number(process.env.MOCK_PORT ?? 3999);
const status = Number(process.env.MOCK_STATUS ?? 200);

createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const secret = String(req.headers['x-revalidation-secret'] ?? '');
    // only the start of the secret: enough to tell sites apart, without printing it whole
    console.log(new Date().toISOString(), req.method, req.url, `secret=${secret.slice(0, 6)}…`, body);
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: status < 400 }));
  });
}).listen(port, () => console.log(`mock revalidate receiver on http://localhost:${port}/api/revalidate`));
