import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { EN_VIVO } from './queryKeys';

/** Calificación del almuerzo (ADR 022 y 036). */
export interface CalificacionHoy {
  puede_calificar: boolean;
  /** Por qué todavía no puede calificar (no reservó o no ha recibido el almuerzo). */
  motivo?: string;
  menu: { id: string; nombre: string; fecha: string } | null;
  calificacion: { id: string; estrellas: number; comentario: string | null } | null;
}

export interface ResumenCalificaciones {
  desde: string;
  hasta: string;
  resumen: { total: number; promedio: number | null; bajas: number };
  distribucion: { estrellas: number; total: number }[];
  por_dia: { fecha: string; menu: string; promedio: number; total: number; bajas: number }[];
  comentarios: { id: string; fecha: string; menu: string; estrellas: number; comentario: string | null; baja: boolean }[];
}

const CLAVE = ['calificaciones'] as const;

/** GET /api/calificaciones/hoy: si el aprendiz o el instructor ya puede calificar el almuerzo de hoy. */
export const useCalificacionHoy = () =>
  useQuery({
    queryKey: [...CLAVE, 'hoy'],
    queryFn: async () => (await apiClient.get<CalificacionHoy>('/calificaciones/hoy')).data,
    ...EN_VIVO,
  });

/** Crea la calificación o, si ya existe, la edita (solo el mismo día). */
export const useGuardarCalificacion = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (datos: { id?: string; menu_id: string; estrellas: number; comentario: string }) => {
      const cuerpo = { estrellas: datos.estrellas, comentario: datos.comentario.trim() || null };
      return datos.id
        ? (await apiClient.put(`/calificaciones/${datos.id}`, cuerpo)).data
        : (await apiClient.post('/calificaciones', { ...cuerpo, menu_id: datos.menu_id })).data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CLAVE }),
  });
};

/** GET /api/calificaciones (encargado): promedio, distribución y comentarios sin nombres. */
export const useCalificacionesEncargado = (dias: number) =>
  useQuery({
    queryKey: [...CLAVE, 'encargado', dias],
    queryFn: async () => {
      const hasta = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      const inicio = new Date(`${hasta}T12:00:00Z`);
      inicio.setUTCDate(inicio.getUTCDate() - (dias - 1));
      const desde = inicio.toISOString().slice(0, 10);
      return (await apiClient.get<ResumenCalificaciones>('/calificaciones', { params: { desde, hasta } })).data;
    },
  });
