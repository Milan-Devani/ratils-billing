import axios from 'axios';

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  withCredentials: true,
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
  },
});

let authTokenMemory = localStorage.getItem('vyapardesk_token') || '';
let onUnauthorizedCallback = null;

export function setAuthToken(token) {
  authTokenMemory = token || '';
  if (token) {
    localStorage.setItem('vyapardesk_token', token);
  } else {
    localStorage.removeItem('vyapardesk_token');
  }
}

export function getAuthToken() {
  return authTokenMemory;
}

export function registerUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

apiClient.interceptors.request.use((config) => {
  if (authTokenMemory && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${authTokenMemory}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const apiErr = error.response?.data?.error;
    const isLoginCall = error.config?.url?.includes('/auth/login');

    if ((status === 401 || apiErr?.code === 'ACCOUNT_DISABLED') && !isLoginCall) {
      setAuthToken('');
      if (typeof onUnauthorizedCallback === 'function') {
        onUnauthorizedCallback();
      }
    }

    const normalized = new Error(
      apiErr?.message ||
        error.response?.data?.message ||
        (error.code === 'ECONNABORTED'
          ? 'Request timed out. Check your network connection and retry.'
          : 'Could not reach the shop server. Your entered data is safe — please retry.')
    );
    normalized.status = status || 0;
    normalized.code = apiErr?.code || 'NETWORK_ERROR';
    normalized.details = apiErr?.details || null;
    return Promise.reject(normalized);
  }
);

export async function apiRequest(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const res = await apiClient.request({
    url,
    method,
    data: options.body,
    params: options.params,
    headers: options.headers,
  });
  return res.data;
}

export function createIdempotencyKey(prefix = 'req') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}:${crypto.randomUUID()}`;
  }
  return `${prefix}:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
