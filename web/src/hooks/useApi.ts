import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { ApiError, toApiError } from '@/api';

export interface UseApiResult<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  /** 重新请求；保留当前 data，避免整页闪回骨架 */
  reload: () => void;
  setData: Dispatch<SetStateAction<T | undefined>>;
}

interface UseApiOptions {
  enabled?: boolean;
  /** 依赖变化（筛选/翻页）时保留旧数据，避免整块闪回骨架；首次加载仍会显示骨架 */
  keepPreviousData?: boolean;
}

/**
 * 极简数据请求 hook：
 * - loader 每次渲染可重新创建，不要求 useCallback；
 * - deps 签名变化时清空旧数据并显示骨架（避免新筛选下闪旧数据）；
 * - 手动 reload 保留旧数据，便于按钮刷新；
 * - 自动忽略过期请求结果。
 */
export function useApi<T>(loader: () => Promise<T>, deps: unknown[], options: UseApiOptions = {}): UseApiResult<T> {
  const enabled = options.enabled ?? true;
  const keepPreviousData = options.keepPreviousData ?? false;
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const keepPreviousRef = useRef(keepPreviousData);
  keepPreviousRef.current = keepPreviousData;

  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [version, setVersion] = useState(0);
  const lastKeyRef = useRef<string | null>(null);
  const depsKey = JSON.stringify(deps);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let alive = true;
    if (lastKeyRef.current !== depsKey) {
      lastKeyRef.current = depsKey;
      if (!keepPreviousRef.current) setData(undefined);
    }
    setLoading(true);
    setError(null);
    loaderRef
      .current()
      .then((result) => {
        if (!alive) return;
        setData(result);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(toApiError(err));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [depsKey, enabled, version]);

  useEffect(() => {
    if (!enabled) setLoading(false);
  }, [enabled]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  return { data, error, loading, reload, setData };
}

/** 搜索框输入防抖；用于筛选条件写入 URL 之前。 */
export function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
