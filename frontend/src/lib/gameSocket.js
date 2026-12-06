import { resolveRealtimeUrl } from "../realtimeEndpointModel.js";

let socketPromise;

export function getSocket() {
  if (!socketPromise) {
    socketPromise = import("socket.io-client")
      .then(({ io }) => io(resolveRealtimeUrl(import.meta.env.VITE_REALTIME_URL), { autoConnect: true, transports: ["websocket"] }))
      .catch((error) => {
        socketPromise = null;
        throw error;
      });
  }
  return socketPromise;
}

const storageKey = "word-impostor-session";

export const safeReadSession = () => {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey) || "null");
  } catch {
    return null;
  }
};

export const saveSession = (payload) => sessionStorage.setItem(storageKey, JSON.stringify(payload));
export const clearSession = () => sessionStorage.removeItem(storageKey);

export async function send(event, data = {}) {
  const socket = await getSocket();
  return new Promise((resolve, reject) => socket.emit(event, data, (response) => response?.ok
    ? resolve(response)
    : reject(new Error(response?.error || "Could not complete that action."))));
}
