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
  readonly platform?: string | undefined;
  kill(pid: number, signal?: string | number): boolean;
};

declare const Bun: {
  sleep(ms: number): Promise<void>;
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
  writeUInt32BE(value: number, offset?: number): number;
  readUInt16BE(offset?: number): number;
  readUInt32BE(offset?: number): number;
  writeUInt8(value: number, offset?: number): number;
  equals(otherBuffer: Uint8Array): boolean;
  subarray(start?: number, end?: number): Buffer;
  indexOf(value: string | Uint8Array | number, byteOffset?: number): number;
}

declare module "node:path" {
  const path: {
    resolve(...paths: string[]): string;
    join(...paths: string[]): string;
    dirname(p: string): string;
    relative(from: string, to: string): string;
    isAbsolute(p: string): boolean;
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
  const fs: {
    existsSync(p: string): boolean;
    statSync(p: string): { isFile(): boolean; isDirectory(): boolean; mtimeMs: number; size: number };
    accessSync(p: string, mode?: number): void;
    mkdirSync(p: string, opts?: { recursive?: boolean }): string | undefined;
    mkdtempSync(prefix: string): string;
    rmSync(p: string, opts?: { recursive?: boolean; force?: boolean }): void;
    renameSync(oldPath: string, newPath: string): void;
    statSync(p: string): { isFile(): boolean; isDirectory(): boolean; mtimeMs: number; size: number };
    readdirSync(p: string, opts: { withFileTypes: true }): Dirent[];
    readdirSync(p: string): string[];
    openSync(p: string, flags: string): number;
    writeSync(fd: number, data: Uint8Array): number;
    closeSync(fd: number): void;
    readFileSync(p: string, encoding: "utf8"): string;
    readFileSync(p: string): Buffer;
    writeFileSync(p: string, data: string | Uint8Array, encoding?: string): void;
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
  interface CipherGCM {
    update(data: Uint8Array): Buffer;
    final(): Buffer;
    getAuthTag(): Buffer;
  }
  interface DecipherGCM {
    setAuthTag(tag: Uint8Array): this;
    update(data: Uint8Array): Buffer;
    final(): Buffer;
  }
  const crypto: {
    createHash(algorithm: string): Hash;
    createCipheriv(
      algorithm: "aes-256-gcm",
      key: Uint8Array,
      iv: Uint8Array,
      options?: { authTagLength?: number | undefined }
    ): CipherGCM;
    createDecipheriv(
      algorithm: "aes-256-gcm",
      key: Uint8Array,
      iv: Uint8Array,
      options?: { authTagLength?: number | undefined }
    ): DecipherGCM;
    pbkdf2Sync(
      password: string | Uint8Array,
      salt: Uint8Array,
      iterations: number,
      keylen: number,
      digest: string
    ): Buffer;
    timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
    randomBytes(size: number): Buffer;
  };
  export default crypto;
}

declare module "node:dns/promises" {
  interface LookupAddress {
    address: string;
    family: number;
  }
  const dns: {
    lookup(hostname: string, opts: { all: true }): Promise<LookupAddress[]>;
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
      on(event: "close", listener: () => void): this;
      on(event: "error", listener: (err: Error) => void): this;
      once(event: "connect" | "secureConnect" | "close", listener: () => void): this;
      once(event: "data", listener: (chunk: Buffer) => void): this;
      once(event: "error", listener: (err: Error) => void): this;
      off(event: "data", listener: (chunk: Buffer) => void): this;
      off(event: "close", listener: () => void): this;
      off(event: "error", listener: (err: Error) => void): this;
      write(data: string | Uint8Array): boolean;
      end(data?: string | Uint8Array): this;
      destroy(err?: Error): this;
      setNoDelay(noDelay?: boolean): this;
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
  namespace child_process {
    export interface SpawnOptions {
      env?: Record<string, string> | undefined;
      cwd?: string | undefined;
      detached?: boolean | undefined;
      stdio?: "ignore" | "pipe" | "inherit" | undefined;
      windowsHide?: boolean | undefined;
    }
    export interface ChildProcess {
      readonly pid?: number | undefined;
      unref(): void;
      kill(signal?: string | number): boolean;
      on(event: "exit", listener: (code: number | null) => void): this;
      on(event: "error", listener: (err: Error) => void): this;
    }
    export interface ExecFileOptions {
      env?: NodeJS.ProcessEnv | undefined;
      timeout?: number | undefined;
      windowsHide?: boolean | undefined;
    }
    export interface ExecFileSyncOptions {
      env?: NodeJS.ProcessEnv | undefined;
      timeout?: number | undefined;
      windowsHide?: boolean | undefined;
      stdio?: "ignore" | "pipe" | "inherit" | undefined;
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
    ): Buffer;
    export function spawn(
      command: string,
      args: readonly string[],
      options?: SpawnOptions
    ): ChildProcess;
  }
  export default child_process;
}

declare module "node:vm" {
  namespace vm {
    export class Script {
      constructor(code: string);
    }
  }
  export default vm;
}

declare module "bun:sqlite" {
  export class Statement<ReturnType = unknown, Params extends unknown[] = unknown[]> {
    get(...params: Params): ReturnType | null;
    all(...params: Params): ReturnType[];
    run(...params: Params): { changes: number; lastInsertRowid: number | bigint };
  }
  export class Database {
    constructor(filename: string);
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
  export function test(name: string, fn: () => void | Promise<void>): void;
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
