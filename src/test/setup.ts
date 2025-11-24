// Minimal fetch polyfill for Jest/node environment
// eslint-disable-next-line @typescript-eslint/no-var-requires
require("cross-fetch/polyfill");

// Ensure Web Streams and related globals are available for undici polyfills used by supabase-js
// eslint-disable-next-line @typescript-eslint/no-var-requires
const streams = require("web-streams-polyfill");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const bufferModule = require("buffer");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const workerThreads = require("worker_threads");

if (typeof globalThis.ReadableStream === "undefined") {
  globalThis.ReadableStream = streams.ReadableStream;
}
if (typeof globalThis.WritableStream === "undefined") {
  globalThis.WritableStream = streams.WritableStream;
}
if (typeof globalThis.TransformStream === "undefined") {
  globalThis.TransformStream = streams.TransformStream;
}
if (typeof globalThis.Blob === "undefined") {
  globalThis.Blob = bufferModule.Blob;
}
if (typeof globalThis.File === "undefined") {
  class NodeFile extends bufferModule.Blob {
    name: string;
    lastModified: number;

    constructor(chunks: any[], filename: string, options?: BlobPropertyBag & { lastModified?: number }) {
      super(chunks, options);
      this.name = filename;
      this.lastModified = options?.lastModified ?? Date.now();
    }
  }
  globalThis.File = NodeFile as unknown as typeof File;
}
if (typeof globalThis.MessageChannel === "undefined") {
  globalThis.MessageChannel = workerThreads.MessageChannel;
}
if (typeof globalThis.MessagePort === "undefined") {
  globalThis.MessagePort = workerThreads.MessagePort;
}
if (typeof globalThis.DOMException === "undefined") {
  class NodeDOMException extends Error {
    constructor(message?: string, name = "Error") {
      super(message);
      this.name = name;
    }
  }
  globalThis.DOMException = NodeDOMException as unknown as typeof DOMException;
}
