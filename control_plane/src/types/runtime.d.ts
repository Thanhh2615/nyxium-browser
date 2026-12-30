// Minimal strict runtime type declarations for standalone `tsc --noEmit` without node_modules.
declare namespace NodeJS {
  interface ErrnoException extends Error {
    errno?: number | undefined;
    code?: string | undefined;
    path?: string | undefined;
    syscall?: string | undefined;
  }
  interface ProcessEnv {
    [key: string]: string | undefined;
  }
}

interface ImportMeta {
  readonly dir: string;
  readonly dirname: string;
  readonly main?: boolean | undefined;
}

declare const process: {
  readonly env: NodeJS.ProcessEnv;
  readonly argv: readonly string[];
  readonly platform?: string | undefined;
  readonly arch?: string | undefined;
  readonly execPath: string;
  readonly pid: number;
  readonly versions: Record<string, string | undefined>;
  cwd(): string;
  exit(code?: number): never;
  kill(pid: number, signal?: string | number): boolean;
};

declare const Bun: {
  sleep(ms: number): Promise<void>;
  write(dest: string, input: string | Uint8Array | ArrayBuffer | Blob | Response): Promise<number>;
  spawn(
    cmd: readonly string[],
    opts?: {
      stdin?: Blob | Uint8Array | "ignore" | "pipe" | "inherit" | undefined;
      stdout?: "ignore" | "pipe" | "inherit" | undefined;
      stderr?: "ignore" | "pipe" | "inherit" | undefined;
      env?: Record<string, string | undefined> | undefined;
      cwd?: string | undefined;
    }
  ): {
    readonly pid: number;
    readonly stdout: ReadableStream<Uint8Array>;
    readonly stderr: ReadableStream<Uint8Array>;
    readonly exited: Promise<number>;
    kill(signal?: string | number): void;
  };
};

declare class Buffer extends Uint8Array {
  static alloc(size: number, fill?: string | number): Buffer;
  static from(value: string, encoding?: string): Buffer;
  static from(value: readonly number[] | Uint8Array): Buffer;
  static concat(list: readonly Uint8Array[]): Buffer;
  static isBuffer(obj: unknown): obj is Buffer;
  static byteLength(value: string, encoding?: string): number;
  toString(encoding?: string): string;
  writeUInt16BE(value: number, offset?: number): number;
  writeUInt16LE(value: number, offset?: number): number;
  writeUInt32BE(value: number, offset?: number): number;
  writeUInt32LE(value: number, offset?: number): number;
  writeBigUInt64BE(value: bigint, offset?: number): number;
  copy(target: Uint8Array, targetStart?: number, sourceStart?: number, sourceEnd?: number): number;
  readUInt16BE(offset?: number): number;
  readUInt32BE(offset?: number): number;
  writeUInt8(value: number, offset?: number): number;
  equals(otherBuffer: Uint8Array): boolean;
  subarray(start?: number, end?: number): Buffer;
  indexOf(value: string | Uint8Array | number, byteOffset?: number): number;
}

declare module "node:path" {
  export const sep: string;
  export const delimiter: string;
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
  export function dirname(p: string): string;
  export function basename(p: string, suffix?: string): string;
  export function relative(from: string, to: string): string;
  export function isAbsolute(p: string): boolean;
  export function normalize(p: string): string;
  export const win32: {
    join(...paths: string[]): string;
  };
  const path: {
    readonly sep: string;
    readonly delimiter: string;
    resolve(...paths: string[]): string;
    join(...paths: string[]): string;
    dirname(p: string): string;
    basename(p: string, suffix?: string): string;
    relative(from: string, to: string): string;
    isAbsolute(p: string): boolean;
    normalize(p: string): string;
    win32: {
      join(...paths: string[]): string;
    };
  };
  export default path;
}

declare module "node:fs" {
  export interface Dirent {
    name: string;
    isFile(): boolean;
    isDirectory(): boolean;
  }
  export interface ReadStream {
    on(event: "data", listener: (chunk: Buffer) => void): this;
    on(event: "error", listener: (err: Error) => void): this;
    on(event: "end", listener: () => void): this;
  }
  export interface WriteFileOptions {
    encoding?: string | undefined;
    mode?: number | undefined;
  }
  export function existsSync(p: string): boolean;
  export function statSync(p: string): { isFile(): boolean; isDirectory(): boolean; mtimeMs: number; size: number };
  export function accessSync(p: string, mode?: number): void;
  export function mkdirSync(p: string, opts?: { recursive?: boolean }): string | undefined;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(p: string, opts?: { recursive?: boolean; force?: boolean }): void;
  export function renameSync(oldPath: string, newPath: string): void;
  export function chmodSync(p: string, mode: number): void;
  export function copyFileSync(src: string, dest: string): void;
  export function cpSync(src: string, dest: string, opts?: { recursive?: boolean; force?: boolean; errorOnExist?: boolean }): void;
  export function readdirSync(p: string, opts: { withFileTypes: true }): Dirent[];
  export function readdirSync(p: string): string[];
  export function openSync(p: string, flags: string): number;
  export function readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number;
  export function writeSync(fd: number, data: Uint8Array): number;
  export function writeSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number;
  export function fsyncSync(fd: number): void;
  export function closeSync(fd: number): void;
  export function readFileSync(p: string, encoding: "utf8"): string;
  export function readFileSync(p: string): Buffer;
  export function writeFileSync(p: string, data: string | Uint8Array, options?: string | WriteFileOptions): void;
  export function createReadStream(p: string): ReadStream;
  const fs: {
    existsSync: typeof existsSync;
    statSync: typeof statSync;
    accessSync: typeof accessSync;
    mkdirSync: typeof mkdirSync;
    mkdtempSync: typeof mkdtempSync;
    rmSync: typeof rmSync;
    renameSync: typeof renameSync;
    chmodSync: typeof chmodSync;
    copyFileSync: typeof copyFileSync;
    cpSync: typeof cpSync;
    readdirSync: typeof readdirSync;
    openSync: typeof openSync;
    readSync: typeof readSync;
    writeSync: typeof writeSync;
    fsyncSync: typeof fsyncSync;
    closeSync: typeof closeSync;
    readFileSync: typeof readFileSync;
    writeFileSync: typeof writeFileSync;
    createReadStream: typeof createReadStream;
  };
  export default fs;
}

declare module "node:os" {
  const os: {
    networkInterfaces(): Record<
      string,
      Array<{ address: string; family: string | number; internal: boolean }> | undefined
    >;
    tmpdir(): string;
  };
  export default os;
}

declare module "node:crypto" {
  interface Hash {
    update(data: string | Uint8Array, inputEncoding?: string): Hash;
    digest(): Buffer;
    digest(encoding: "hex" | "base64" | "base64url"): string;
  }
  interface Hmac {
    update(data: string | Uint8Array, inputEncoding?: string): Hmac;
    digest(): Buffer;
    digest(encoding: "hex" | "base64" | "base64url"): string;
  }
  interface Verify {
    update(data: string | Uint8Array): Verify;
    end(): void;
    verify(key: unknown, signature: Uint8Array): boolean;
  }
  interface CipherGCM {
    update(data: Uint8Array | string, inputEncoding?: string): Buffer;
    final(): Buffer;
    getAuthTag(): Buffer;
  }
  interface DecipherGCM {
    setAuthTag(tag: Uint8Array): this;
    update(data: Uint8Array): Buffer;
    final(): Buffer;
  }
  export function createHash(algorithm: string): Hash;
  export function createHmac(algorithm: string, key: string | Uint8Array): Hmac;
  export function createPublicKey(input: { key: Uint8Array | string; format?: string; type?: string }): unknown;
  export function createVerify(algorithm: string): Verify;
  export function createCipheriv(
    algorithm: "aes-256-gcm",
    key: Uint8Array,
    iv: Uint8Array,
    options?: { authTagLength?: number | undefined }
  ): CipherGCM;
  export function createDecipheriv(
    algorithm: "aes-256-gcm",
    key: Uint8Array,
    iv: Uint8Array,
    options?: { authTagLength?: number | undefined }
  ): DecipherGCM;
  export function pbkdf2Sync(
    password: string | Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keylen: number,
    digest: string
  ): Buffer;
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
  export function randomBytes(size: number): Buffer;
  const crypto: {
    createHash: typeof createHash;
    createHmac: typeof createHmac;
    createPublicKey: typeof createPublicKey;
    createVerify: typeof createVerify;
    createCipheriv: typeof createCipheriv;
    createDecipheriv: typeof createDecipheriv;
    pbkdf2Sync: typeof pbkdf2Sync;
    timingSafeEqual: typeof timingSafeEqual;
    randomBytes: typeof randomBytes;
  };
  export default crypto;
}

declare module "node:zlib" {
  export function inflateRaw(
    buf: Uint8Array,
    callback: (err: Error | null, result: Buffer) => void
  ): void;
  export function inflateRawSync(buf: Uint8Array, options?: { maxOutputLength?: number }): Buffer;
  const zlib: {
    inflateRaw: typeof inflateRaw;
    inflateRawSync: typeof inflateRawSync;
  };
  export default zlib;
}

declare module "node:dns/promises" {
  interface LookupAddress {
    address: string;
    family: number;
  }
  const dns: {
    lookup(hostname: string, opts: { all: true }): Promise<LookupAddress[]>;
    resolveCname(hostname: string): Promise<string[]>;
  };
  export default dns;
}

declare module "node:net" {
  namespace net {
    export interface AddressInfo {
      address: string;
      family: string;
      port: number;
    }
    export interface LookupAddress {
      address: string;
      family: number;
    }
    export type LookupCallback = (
      err: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number
    ) => void;
    export type LookupFunction = (
      hostname: string,
      options: { family?: number; hints?: number; all?: boolean },
      callback: LookupCallback
    ) => void;
    export interface TcpSocketConnectOpts {
      host?: string | undefined;
      port: number;
      lookup?: LookupFunction | undefined;
    }
    export class Socket {
      readonly destroyed: boolean;
      on(event: "data", listener: (chunk: Buffer) => void): this;
      on(event: "close", listener: (hadError?: boolean) => void): this;
      on(event: "end", listener: () => void): this;
      on(event: "error", listener: (err: Error) => void): this;
      once(event: "connect" | "secureConnect" | "close" | "end", listener: () => void): this;
      once(event: "data", listener: (chunk: Buffer) => void): this;
      once(event: "error", listener: (err: Error) => void): this;
      off(event: "connect" | "secureConnect" | "close" | "end", listener: () => void): this;
      off(event: "data", listener: (chunk: Buffer) => void): this;
      off(event: "error", listener: (err: Error) => void): this;
      write(data: string | Uint8Array): boolean;
      end(data?: string | Uint8Array): this;
      destroy(err?: Error): this;
      setNoDelay(noDelay?: boolean): this;
      setKeepAlive(enable?: boolean, initialDelay?: number): this;
      pause(): this;
      resume(): this;
      unshift?(chunk: Uint8Array): void;
      setTimeout(timeout: number, callback?: () => void): this;
      pipe<T extends Socket>(destination: T): T;
    }
    export class Server {
      once(event: "error", listener: (err: Error) => void): this;
      listen(port: number, host: string, listeningListener?: () => void): this;
      address(): AddressInfo | string | null;
      close(callback?: () => void): this;
    }
    export function isIP(input: string): number;
    export function isIPv4(input: string): boolean;
    export function isIPv6(input: string): boolean;
    export function connect(port: number, host?: string, connectionListener?: () => void): Socket;
    export function connect(opts: TcpSocketConnectOpts, connectionListener?: () => void): Socket;
    export function createServer(connectionListener?: (socket: Socket) => void): Server;
  }
  export default net;
}

declare module "node:tls" {
  import type net from "node:net";
  interface ConnectionOptions {
    host?: string | undefined;
    port?: number | undefined;
    socket?: net.Socket | undefined;
    servername?: string | undefined;
    rejectUnauthorized?: boolean | undefined;
    lookup?: net.LookupFunction | undefined;
  }
  const tls: {
    connect(options: ConnectionOptions, secureConnectListener?: () => void): net.Socket;
  };
  export default tls;
}

declare module "node:http" {
  namespace http {
    export interface IncomingHttpHeaders {
      [header: string]: string | string[] | undefined;
    }
    export class IncomingMessage {
      readonly method?: string | undefined;
      readonly url?: string | undefined;
      readonly headers: IncomingHttpHeaders;
      on(event: "data", listener: (chunk: Buffer) => void): this;
      on(event: "end", listener: () => void): this;
      on(event: "error", listener: (err: Error) => void): this;
      resume(): this;
      destroy(err?: Error): this;
    }
    export class ServerResponse {
      statusCode: number;
      setHeader(name: string, value: string | number): this;
      writeHead(statusCode: number, headers?: Record<string, string | number>): this;
      end(data?: string | Uint8Array, cb?: () => void): this;
    }
    export class Server {
      once(event: "error", listener: (err: Error) => void): this;
      listen(port: number, host: string, listeningListener?: () => void): this;
      address(): { address: string; family: string; port: number } | string | null;
      close(callback?: (err?: Error) => void): this;
    }
    export function createServer(
      requestListener: (req: IncomingMessage, res: ServerResponse) => void
    ): Server;
  }
  export default http;
}

declare module "node:child_process" {
  export interface ChildStream {
    on(event: "data", listener: (chunk: Buffer) => void): this;
  }
  export interface SpawnOptions {
    env?: Record<string, string | undefined> | undefined;
    cwd?: string | undefined;
    detached?: boolean | undefined;
    stdio?:
      | "ignore"
      | "pipe"
      | "inherit"
      | readonly ("ignore" | "pipe" | "inherit")[]
      | undefined;
    windowsHide?: boolean | undefined;
  }
  export interface ChildWritableStream {
    write(chunk: string | Uint8Array): boolean;
    end(chunk?: string | Uint8Array): void;
  }
  export interface ChildProcess {
    readonly pid?: number | undefined;
    readonly stdin?: ChildWritableStream | null | undefined;
    readonly stdout?: ChildStream | null | undefined;
    readonly stderr?: ChildStream | null | undefined;
    unref(): void;
    kill(signal?: string | number): boolean;
    on(event: "exit" | "close", listener: (code: number | null) => void): this;
    on(event: "error", listener: (err: Error) => void): this;
    once(event: "exit" | "close", listener: (code: number | null) => void): this;
    once(event: "error", listener: (err: Error) => void): this;
  }
  export interface ExecFileOptions {
    cwd?: string | undefined;
    env?: NodeJS.ProcessEnv | undefined;
    timeout?: number | undefined;
    windowsHide?: boolean | undefined;
  }
  export interface ExecFileSyncOptions {
    cwd?: string | undefined;
    env?: NodeJS.ProcessEnv | undefined;
    timeout?: number | undefined;
    windowsHide?: boolean | undefined;
    stdio?: "ignore" | "pipe" | "inherit" | undefined;
    encoding?: "utf8" | undefined;
  }
  export function execFile(
    command: string,
    args: readonly string[],
    options: ExecFileOptions,
    callback: (error: Error | null, stdout: string, stderr: string) => void
  ): void;
  export function execFileSync(
    command: string,
    args: readonly string[],
    options?: ExecFileSyncOptions
  ): Buffer | string;
  export function spawn(
    command: string,
    args: readonly string[],
    options?: SpawnOptions
  ): ChildProcess;
  const child_process: {
    execFile: typeof execFile;
    execFileSync: typeof execFileSync;
    spawn: typeof spawn;
  };
  export default child_process;
}

declare module "node:vm" {
  namespace vm {
    export class Script {
      constructor(code: string);
    }
    export function createContext(sandbox?: Record<string, unknown>): Record<string, unknown>;
    export function runInContext(code: string, contextifiedObject: Record<string, unknown>): unknown;
  }
  export default vm;
}

declare module "@playwright/mcp" {
  export interface PlaywrightMcpTool {
    name: string;
    description?: string | undefined;
    inputSchema?: Record<string, unknown> | undefined;
    annotations?: Record<string, unknown> | undefined;
  }
  export interface PlaywrightMcpConnection {
    _requestHandlers?: Map<
      string,
      (req: { method: string; params?: Record<string, unknown> }, extra: Record<string, unknown>) => Promise<unknown>
    >;
    close(): Promise<void>;
  }
  export function createConnection(opts?: {
    browser?: {
      cdpEndpoint?: string | undefined;
      launchOptions?: Record<string, unknown> | undefined;
    } | undefined;
    capabilities?: string[] | undefined;
  }): Promise<PlaywrightMcpConnection>;
}

declare module "bun:sqlite" {
  export class Statement<ReturnType = unknown, Params extends unknown[] = unknown[]> {
    get(...params: Params): ReturnType | null;
    all(...params: Params): ReturnType[];
    run(...params: Params): { changes: number; lastInsertRowid: number | bigint };
  }
  export class Database {
    constructor(filename: string, options?: { readonly?: boolean; create?: boolean });
    exec(sql: string): void;
    query<ReturnType = unknown, Params extends unknown[] = unknown[]>(
      sql: string
    ): Statement<ReturnType, Params>;
    transaction<Args extends unknown[], Result>(
      fn: (...args: Args) => Result
    ): (...args: Args) => Result;
    close(): void;
  }
}

declare module "bun:test" {
  export function describe(name: string, fn: () => void): void;
  export function test(name: string, fn: () => void | Promise<void>, timeout?: number): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  interface Expectation<T> {
    toBe(expected: T): void;
    toEqual(expected: T): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toBeDefined(): void;
    toBeGreaterThan(expected: number): void;
    toBeLessThan(expected: number): void;
    toContain(expected: unknown): void;
    toMatch(pattern: RegExp | string): void;
    toThrow(expected?: string | RegExp): void;
    not: Expectation<T>;
    rejects: {
      toThrow(expected?: string | RegExp): Promise<void>;
    };
  }
  export function expect<T>(actual: T): Expectation<T>;
}
