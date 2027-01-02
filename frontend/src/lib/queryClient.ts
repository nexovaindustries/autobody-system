import { QueryClient } from '@tanstack/react-query';

// 'always': sin internet las consultas igual se intentan, porque la copia guardada en el equipo puede responderlas
export const queryClient = new QueryClient({
  defaultOptions: {
    // Lo ya visto se conserva media hora en memoria: al volver se muestra al instante y se renueva por detrás
    queries: { retry: 1, staleTime: 30_000, gcTime: 30 * 60_000, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
