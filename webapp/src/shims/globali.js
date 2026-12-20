// Variabili globali di Node che alcuni moduli si aspettano.
import { Buffer } from 'buffer';
globalThis.Buffer ??= Buffer;
globalThis.process ??= { env: {}, platform: 'browser', cwd: () => '/', execPath: '', argv: [], chdir() {} };
