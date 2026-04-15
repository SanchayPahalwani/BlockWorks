/// <reference types="vite/client" />

declare global {
  interface Window {
    blockwork: import('@blockwork/sdk').BlockworkIPC
  }
}

export {}
