import axios, { InternalAxiosRequestConfig } from 'axios';
import { expireSession, refreshSession } from './sessionManager';

// Strip a trailing /api so that request paths like '/api/billing/...' are never doubled.
const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'http://localhost:8000';
const baseURL = rawBase.replace(/\/api\/?$/, '');

export const apiClient = axios.create({
  baseURL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// On 401, renew the login once and retry the request.
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      const result = await refreshSession();

      if (result.status === 'ok') {
        originalRequest.headers.Authorization = `Bearer ${result.token}`;
        return apiClient(originalRequest);
      }
      if (result.status === 'expired') expireSession();
    }

    return Promise.reject(error);
  }
);
