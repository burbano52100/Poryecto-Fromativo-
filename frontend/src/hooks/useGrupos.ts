import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { EN_VIVO, queryKeys } from './queryKeys';
import type {
  AprendicesDeGrupo,
  EntregaRegistrada,
  Grupo,
  InstructoresContadoHoy,
  InstructoresHoy,
  SinRecoger,
} from '../types/api';

/** GET /api/grupos: fichas con aprendices registrados y reservas de hoy. */
export const useGrupos = () =>
  useQuery({
    queryKey: queryKeys.grupos,
    queryFn: async () => (await apiClient.get<Grupo[]>('/grupos')).data,
    ...EN_VIVO,
  });

/** GET /api/grupos/:id/aprendices: solo se consulta cuando la tarjeta está abierta. */
export const useAprendicesDeGrupo = (grupoId: string, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.aprendicesDeGrupo(grupoId),
    queryFn: async () => (await apiClient.get<AprendicesDeGrupo>(`/grupos/${grupoId}/aprendices`)).data,
    enabled,
    ...EN_VIVO,
  });

/** GET /api/grupos/instructores-contado: instructores que hoy pagan en la ventanilla (ADR 026). */
export const useInstructoresContadoHoy = () =>
  useQuery({
    queryKey: queryKeys.instructoresContado,
    queryFn: async () => (await apiClient.get<InstructoresContadoHoy>('/grupos/instructores-contado')).data,
    ...EN_VIVO,
  });

/** GET /api/grupos/instructores-hoy: todos los instructores que reservaron hoy, con su entrega (ADR 029). */
export const useInstructoresHoy = () =>
  useQuery({
    queryKey: queryKeys.instructoresHoy,
    queryFn: async () => (await apiClient.get<InstructoresHoy>('/grupos/instructores-hoy')).data,
    ...EN_VIVO,
  });

/**
 * POST /api/entregas: el encargado marca a mano que entregó el almuerzo (ADR 029). Cuando llegue
 * el reconocimiento facial, ese módulo llamará al mismo endpoint con metodo 'facial'.
 */
export const useMarcarEntrega = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ventaId }: { ventaId: string }) =>
      (await apiClient.post<EntregaRegistrada>('/entregas', { venta_id: ventaId, metodo: 'manual' })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.grupos });
      queryClient.invalidateQueries({ queryKey: queryKeys.ventas });
    },
  });
};

/** GET /api/entregas/sin-recoger: quienes pagaron hoy y no han recogido el almuerzo (ADR 030). */
export const useSinRecoger = (enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.sinRecoger,
    queryFn: async () => (await apiClient.get<SinRecoger>('/entregas/sin-recoger')).data,
    enabled,
    ...EN_VIVO,
  });

/** DELETE /api/entregas/:ventaId: deshace una entrega marcada por error, el mismo día (ADR 029). */
export const useDeshacerEntrega = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ventaId }: { ventaId: string }) => (await apiClient.delete(`/entregas/${ventaId}`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.grupos });
      queryClient.invalidateQueries({ queryKey: queryKeys.ventas });
    },
  });
};

/** PATCH /api/grupos/ventas/:ventaId/pago: Pagado / No pagado de un almuerzo que se paga en la ventanilla. */
export const useMarcarPagoAprendiz = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ventaId, pagado }: { ventaId: string; pagado: boolean }) =>
      (await apiClient.patch(`/grupos/ventas/${ventaId}/pago`, { pagado })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.grupos });
      queryClient.invalidateQueries({ queryKey: queryKeys.ventas });
      queryClient.invalidateQueries({ queryKey: queryKeys.resumenEncargado });
    },
  });
};
