import { connect } from 'node:net';
import { env } from '../config/env';

/*
 * Every CV is scanned by ClamAV (clamd) before it is kept. clamd runs as its own container next to the
 * API (CLAMAV_HOST / CLAMAV_PORT) and gets the file over its INSTREAM command, so the CV never leaves
 * the server.
 *
 * It fails closed: if clamd cannot be reached or answers oddly, the application is refused (503), never
 * taken unscanned. Dev and test without CLAMAV_HOST skip the scan; production without it refuses.
 */

export type ScanResult = { clean: true } | { clean: false; virus: string };

export interface VirusScanner {
  scan(bytes: Buffer): Promise<ScanResult>;
}

/** clamd could not scan the file: the caller answers 503 */
export class ScanUnavailableError extends Error {}

const CHUNK = 64 * 1024;

/** clamd's INSTREAM: "zINSTREAM\0", then <4-byte length><bytes> chunks, then a zero length */
export function clamav(host: string, port: number, timeoutMs = 30_000): VirusScanner {
  return {
    scan: (bytes) =>
      new Promise<ScanResult>((resolve, reject) => {
        const socket = connect({ host, port });
        const replies: Buffer[] = [];
        const fail = (why: string) => {
          socket.destroy();
          reject(new ScanUnavailableError(why));
        };
        socket.setTimeout(timeoutMs, () => fail('clamd timed out'));
        socket.on('error', (e) => fail(`clamd: ${e.message}`));
        socket.on('data', (d) => replies.push(d));
        socket.on('end', () => {
          const reply = Buffer.concat(replies).toString('utf8').replace(/\0/g, '').trim();
          // "stream: OK" | "stream: Eicar-Test-Signature FOUND" | "INSTREAM size limit exceeded. ERROR"
          if (/^stream: OK$/.test(reply)) return resolve({ clean: true });
          const found = /^stream: (.+) FOUND$/.exec(reply);
          if (found) return resolve({ clean: false, virus: found[1]! });
          fail(`clamd answered: ${reply.slice(0, 200) || '(nothing)'}`);
        });
        socket.on('connect', () => {
          socket.write('zINSTREAM\0');
          for (let i = 0; i < bytes.length; i += CHUNK) {
            const part = bytes.subarray(i, i + CHUNK);
            const len = Buffer.alloc(4);
            len.writeUInt32BE(part.length);
            socket.write(len);
            socket.write(part);
          }
          socket.end(Buffer.alloc(4)); // zero length: the file is done
        });
      }),
  };
}

/** Dev and test without clamd: every file passes */
export const noScan: VirusScanner = { scan: async () => ({ clean: true }) };

/** Not set in production: no scanner, so applications are refused (503) */
function fromEnv(): VirusScanner | null {
  if (env.CLAMAV_HOST) return clamav(env.CLAMAV_HOST, env.CLAMAV_PORT);
  return env.isProd ? null : noScan;
}

let current: VirusScanner | null | undefined;
export function virusScanner(): VirusScanner | null {
  if (current === undefined) current = fromEnv();
  return current;
}
/** Tests: swap the scanner (null = not set up) */
export function setVirusScanner(s: VirusScanner | null | undefined) {
  current = s;
}
