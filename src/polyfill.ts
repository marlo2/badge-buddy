// jpeg-js returns a Node Buffer; give the browser one.
import { Buffer } from 'buffer'
;(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer
