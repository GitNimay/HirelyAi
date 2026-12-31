"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};
/** A value only the browser knows (time zone, storage): `server` during SSR and hydration, then `get()`. */
export function useClientValue<T>(get: () => T, server: T) {
  return useSyncExternalStore(noSubscribe, get, () => server);
}
