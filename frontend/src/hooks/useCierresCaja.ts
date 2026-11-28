import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { EN_VIVO, queryKeys } from './queryKeys';
import type { CierreCaja, HistorialCierres, ResumenCierre } from '../types/api';

/** GET /api/cierres-caja/resumen?fecha=: lo calculado del día y su cierre, si existe (ADR 021). */
export const useResumenCierre = (fecha: string) =>
  useQuery({
    queryKey: queryKeys.resumenCierre(fecha),
    queryFn: async () => (await apiClient.get<ResumenCierre>('/cierres-caja/resumen', { params: { fecha } })).data,
    ...EN_VIVO,
  });

/** GET /api/cierres-caja: cierres de los últimos 30 días. */
export const useHistorialCierres = () =>
  useQuery({
    queryKey: queryKeys.historialCierres,
    queryFn: async () => (await apiClient.get<HistorialCierres>('/cierres-caja')).data,
  });

const useRefrescarCierres = () => {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.cierres });
    // Con la caja cerrada cambian los controles de pago de Grupos
    queryClient.invalidateQueries({ queryKey: queryKeys.grupos });
  };
};

/** POST /api/cierres-caja: cierra el día con el efectivo contado. */
export const useCerrarCaja = () => {
  const refrescar = useRefrescarCierres();
  return useMutation({
    mutationFn: async (datos: { fecha: string; ingresos_recibidos: number; observaciones?: string }) =>
      (await apiClient.post<{ message: string; cierre: CierreCaja }>('/cierres-caja', datos)).data,
    onSuccess: refrescar,
  });
};

/** POST /api/cierres-caja/:fecha/reabrir: reabre un día cerrado, con motivo. */
export const useReabrirCaja = () => {
  const refrescar = useRefrescarCierres();
  return useMutation({
    mutationFn: async ({ fecha, motivo }: { fecha: string; motivo: string }) =>
      (await apiClient.post<{ message: string; cierre: CierreCaja }>(`/cierres-caja/${fecha}/reabrir`, { motivo })).data,
    onSuccess: refrescar,
  });
};
