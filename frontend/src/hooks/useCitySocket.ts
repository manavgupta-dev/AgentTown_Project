import { useCallback, useEffect, useRef, useState } from 'react';
import { getCityWebSocketUrl } from '../api/client';
import type { ConnectionState, LegacyWebSocketPayload } from '../types/city';

const BASE_RECONNECT_MS = 2500;
const MAX_RECONNECT_MS = 10000;

interface UseCitySocketResult {
  data: LegacyWebSocketPayload | null;
  status: ConnectionState;
  lastUpdated: Date | null;
  error: string | null;
  reconnect: () => void;
}

/**
 * Connects to the legacy 4-junction WebSocket stream (WS /ws).
 * Uses exponential backoff and detaches socket handlers before closing
 * to prevent duplicate reconnect storms (including under React StrictMode).
 */
export function useCitySocket(enabled = true): UseCitySocketResult {
  const [data, setData] = useState<LegacyWebSocketPayload | null>(null);
  const [status, setStatus] = useState<ConnectionState>('connecting');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const unmountedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const closeSocket = useCallback(() => {
    const ws = wsRef.current;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close();
    }
    wsRef.current = null;
  }, []);

  const reconnect = useCallback(() => {
    clearTimer();
    closeSocket();
    retryCountRef.current = 0;
    setAttempt((prev) => prev + 1);
  }, [clearTimer, closeSocket]);

  useEffect(() => {
    if (!enabled) {
      clearTimer();
      closeSocket();
      setStatus('disconnected');
      return;
    }

    unmountedRef.current = false;
    setStatus('connecting');
    setError(null);

    const ws = new WebSocket(getCityWebSocketUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      if (unmountedRef.current) return;
      retryCountRef.current = 0;
      setStatus('connected');
      setError(null);
    };

    ws.onmessage = (event) => {
      if (unmountedRef.current) return;
      try {
        const parsed = JSON.parse(event.data) as LegacyWebSocketPayload;
        setData(parsed);
        setLastUpdated(new Date());
        setStatus('connected');
        setError(null);
      } catch {
        setError('Received malformed JSON from /ws stream.');
      }
    };

    ws.onerror = () => {
      if (unmountedRef.current) return;
      setStatus('error');
      setError('WebSocket connection to /ws failed.');
    };

    ws.onclose = () => {
      if (unmountedRef.current) return;
      wsRef.current = null;
      setStatus((prev) => (prev === 'error' ? 'error' : 'disconnected'));
      const delay = Math.min(
        BASE_RECONNECT_MS * 2 ** retryCountRef.current,
        MAX_RECONNECT_MS,
      );
      retryCountRef.current += 1;
      clearTimer();
      reconnectTimerRef.current = window.setTimeout(() => {
        if (!unmountedRef.current) {
          setAttempt((prev) => prev + 1);
        }
      }, delay);
    };

    return () => {
      unmountedRef.current = true;
      clearTimer();
      closeSocket();
    };
  }, [enabled, attempt, clearTimer, closeSocket]);

  return { data, status, lastUpdated, error, reconnect };
}
