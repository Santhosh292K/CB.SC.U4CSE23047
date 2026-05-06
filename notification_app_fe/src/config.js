// Centralized API config
// React calls our local Express proxy — avoids CORS issues
export const BASE_URL = "http://localhost:4000/api";
export const LOG_URL = `${BASE_URL}/logs`;

// No auth header needed — the proxy adds it server-side
export const authHeader = () => ({});
