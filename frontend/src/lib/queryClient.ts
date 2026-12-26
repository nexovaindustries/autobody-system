import { QueryClient } from '@tanstack/react-query';

// 'always': sin internet las consultas igual se intentan, porque la copia guardada en el equipo puede responderlas
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
