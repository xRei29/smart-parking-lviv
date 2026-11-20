declare namespace NodeJS {
  interface ProcessEnv {
    /** Server address without "/api": http://10.0.2.2:3000 for the emulator. */
    EXPO_PUBLIC_API_URL?: string;
  }
}
