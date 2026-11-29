import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Chip, Table, toast } from '@heroui/react';
import { CalendarX2, CheckCircle2 } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { filtrarNumero } from '../../lib/numeros';
import { fechaCorta, hoyBogota } from '../../lib/formato';
import {
  MAX_NOMBRE_VISITA,
  nombresVisitaSchema,
  type ErroresNombresVisita,
  type NombresVisita,
} from '../../schemas/visitas.schema';
import { Button } from '../atoms/Button';
import { FranjaCifras } from '../molecules/FranjaCifras';
import { EmptyMessage } from '../molecules/EmptyMessage';
import { FormField } from '../molecules/FormField';
import { FormModal } from '../molecules/FormModal';
import { TextAreaField } from '../molecules/TextAreaField';
import { ConfirmDialog } from '../molecules/ConfirmDialog';
import { ListSkeleton } from '../molecules/ListSkeleton';
import { SectionCard } from '../molecules/SectionCard';

interface Visita {
  id: string;
  /** Institución y responsable tal como los escribió el encargado. */
  institucion_nombre: string;
  responsable_nombre: string;
  cantidad_personas: number;
  fecha_visita: string;
  precio_unitario: number;
  total_a_cobrar: number;
  estado: EstadoVisita;
  metodo_pago: string;
  estado_pago: string;
  created_at: string;
  /** Cancelación (ADR 032): solo en las canceladas. */
  motivo_cancelacion?: string | null;
}

type EstadoVisita = 'programada' | 'realizada' | 'cancelada';

const ESTADO_VISITA: Record<EstadoVisita, { texto: string; color: 'warning' | 'success' | 'default' }> = {
  programada: { texto: 'Programada', color: 'warning' },
  realizada: { texto: 'Realizada', color: 'success' },
  cancelada: { texto: 'Cancelada', color: 'default' },
};

/** Máximo del motivo de cancelación (igual al backend y a la migración 022). */
const MAX_MOTIVO_CANCELACION = 300;

/** Mensaje del backend (400/409) o uno genérico. */
const mensajeApi = (error: unknown, porDefecto: string): string => {
  const respuesta = (error as { response?: { data?: { message?: string } } })?.response;
  return respuesta?.data?.message ?? porDefecto;
};

interface VisitasKpi {
  totalVisitasMes: number;
  totalPersonasAtendidas: number;
  ingresosVisitas: number;
}

const currencyFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

/**
 * Visitas institucionales (Encargado): colegios, universidades y empresas que almuerzan en el
 * comedor. Antes era una página suelta sin ruta; ahora es una sección del panel.
 */
export function VisitasInstitucionalesSection() {
  const queryClient = useQueryClient();

  const [institucionNombre, setInstitucionNombre] = useState('');
  const [responsableNombre, setResponsableNombre] = useState('');
  const [erroresNombres, setErroresNombres] = useState<ErroresNombresVisita>({});
  const [cantidadPersonas, setCantidadPersonas] = useState('');
  const [fechaVisita, setFechaVisita] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const visitasQuery = useQuery({
    queryKey: ['visitas'],
    queryFn: async () => (await apiClient.get<Visita[]>('/visitas')).data,
  });

  const [aRealizar, setARealizar] = useState<Visita | null>(null);
  const [aCancelar, setACancelar] = useState<Visita | null>(null);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);

  const refrescar = () => queryClient.invalidateQueries({ queryKey: ['visitas'] });

  const cerrarCancelacion = () => {
    setACancelar(null);
    setMotivo('');
    setErrorMotivo(null);
  };

  const realizarMutation = useMutation({
    mutationFn: async (id: string) => (await apiClient.patch<Visita>(`/visitas/${id}/realizada`)).data,
    onSuccess: (visita) => {
      refrescar();
      toast.success(`Visita de ${visita.institucion_nombre} marcada como realizada`);
    },
    onError: (error) => toast.danger(mensajeApi(error, 'No se pudo marcar la visita')),
    onSettled: () => setARealizar(null),
  });

  const cancelarMutation = useMutation({
    mutationFn: async ({ id, motivo }: { id: string; motivo: string }) =>
      (await apiClient.patch<Visita>(`/visitas/${id}/cancelar`, { motivo })).data,
    onSuccess: (visita) => {
      refrescar();
      toast.success(`Visita de ${visita.institucion_nombre} cancelada`);
      cerrarCancelacion();
    },
    onError: (error) => setErrorMotivo(mensajeApi(error, 'No se pudo cancelar la visita')),
  });

  const confirmarCancelacion = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const texto = motivo.trim();
    if (texto.length < 3) {
      setErrorMotivo('Escribe el motivo de la cancelación (mínimo 3 caracteres)');
      return;
    }
    if (aCancelar) cancelarMutation.mutate({ id: aCancelar.id, motivo: texto });
  };

  const kpiQuery = useQuery({
    queryKey: ['visitas', 'kpi'],
    queryFn: async () => (await apiClient.get<VisitasKpi>('/visitas/kpi')).data,
  });

  const crearVisitaMutation = useMutation({
    mutationFn: async (payload: NombresVisita & { cantidad_personas: number; fecha_visita: string }) =>
      (await apiClient.post<Visita>('/visitas', payload)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['visitas'] });
      queryClient.invalidateQueries({ queryKey: ['visitas', 'kpi'] });
      toast.success('Visita registrada');
      setInstitucionNombre('');
      setResponsableNombre('');
      setErroresNombres({});
      setCantidadPersonas('');
      setFechaVisita('');
    },
    onError: () => {
      setFormError('No fue posible registrar la visita. Intenta nuevamente.');
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    // Institución y responsable: cada error se muestra debajo de su campo
    const nombres = nombresVisitaSchema.safeParse({ institucionNombre, responsableNombre });
    const errores: ErroresNombresVisita = {};
    if (!nombres.success) {
      for (const issue of nombres.error.issues) {
        const campo = issue.path[0] as keyof NombresVisita;
        errores[campo] ??= issue.message;
      }
    }
    setErroresNombres(errores);

    const cantidad = Number(cantidadPersonas);
    if (!cantidad || cantidad <= 0) {
      setFormError('La cantidad de personas debe ser un número mayor a cero.');
      return;
    }

    if (!fechaVisita) {
      setFormError('Selecciona la fecha de la visita.');
      return;
    }

    if (!nombres.success) return;

    crearVisitaMutation.mutate({
      ...nombres.data,
      cantidad_personas: cantidad,
      fecha_visita: fechaVisita,
    });
  };

  const kpi = kpiQuery.data;
  const visitas = visitasQuery.data ?? [];

  return (
    // Registrar la visita es la tarea de esta sección: va primero y resaltada; las cifras del mes, al final
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-5">
        <SectionCard
          principal
          className="h-fit lg:col-span-2"
          titulo="Registrar nueva visita"
          descripcion="Colegios, universidades y empresas que almuerzan en el comedor"
        >
          {formError && (
            <Alert status="danger">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>{formError}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}


          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <FormField
              label="Nombre de la institución"
              placeholder="Ej: Colegio San José"
              required
              maxLength={MAX_NOMBRE_VISITA}
              value={institucionNombre}
              error={erroresNombres.institucionNombre}
              onChange={(e) => {
                setInstitucionNombre(e.target.value);
                setErroresNombres((errores) => ({ ...errores, institucionNombre: undefined }));
              }}
            />

            <FormField
              label="Nombre del responsable"
              placeholder="Ej: María Fernanda Gómez"
              required
              maxLength={MAX_NOMBRE_VISITA}
              value={responsableNombre}
              error={erroresNombres.responsableNombre}
              onChange={(e) => {
                setResponsableNombre(e.target.value);
                setErroresNombres((errores) => ({ ...errores, responsableNombre: undefined }));
              }}
            />

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <FormField
                label="Cantidad de personas"
                inputMode="numeric"
                placeholder="Ej: 25"
                required
                value={cantidadPersonas}
                onChange={(e) => {
                  filtrarNumero(e, 'entero');
                  setCantidadPersonas(e.target.value);
                }}
              />

              <FormField
                label="Fecha de la visita"
                type="date"
                required
                value={fechaVisita}
                onChange={(e) => setFechaVisita(e.target.value)}
              />
            </div>

            <Button type="submit" size="lg" fullWidth isPending={crearVisitaMutation.isPending}>
              Registrar visita
            </Button>
          </form>
        </SectionCard>

        <SectionCard className="lg:col-span-3" titulo="Visitas registradas">
          {visitasQuery.isLoading ? (
            <ListSkeleton label="Cargando visitas..." forma="tabla" />
          ) : (
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Visitas registradas" className="min-w-[760px]">
                  <Table.Header>
                    <Table.Column isRowHeader>Institución</Table.Column>
                    <Table.Column>Responsable</Table.Column>
                    <Table.Column>Personas</Table.Column>
                    <Table.Column>Fecha</Table.Column>
                    <Table.Column>Total</Table.Column>
                    <Table.Column>Estado</Table.Column>
                    <Table.Column className="text-right">Acciones</Table.Column>
                  </Table.Header>
                  <Table.Body
                    renderEmptyState={() => <EmptyMessage>Aún no hay visitas institucionales registradas.</EmptyMessage>}
                  >
                    {visitas.map((visita) => (
                      <Table.Row key={visita.id} id={visita.id}>
                        <Table.Cell className="font-medium text-foreground">{visita.institucion_nombre}</Table.Cell>
                        <Table.Cell>{visita.responsable_nombre}</Table.Cell>
                        <Table.Cell className="tabular-nums">{visita.cantidad_personas}</Table.Cell>
                        <Table.Cell>{fechaCorta(visita.fecha_visita)}</Table.Cell>
                        <Table.Cell className="tabular-nums">{currencyFormatter.format(visita.total_a_cobrar)}</Table.Cell>
                        <Table.Cell>
                          <Chip size="sm" variant="soft" color={ESTADO_VISITA[visita.estado]?.color ?? 'default'}>
                            {ESTADO_VISITA[visita.estado]?.texto ?? visita.estado}
                          </Chip>
                          {visita.estado === 'cancelada' && visita.motivo_cancelacion && (
                            <span className="mt-1 block max-w-[220px] text-xs text-muted">{visita.motivo_cancelacion}</span>
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          {visita.estado === 'programada' ? (
                            <div className="flex justify-end gap-1">
                              <Button
                                size="sm"
                                variant="secondary"
                                aria-label={`Marcar realizada la visita de ${visita.institucion_nombre}`}
                                // Solo el día de la visita o después (el backend también lo valida)
                                isDisabled={visita.fecha_visita > hoyBogota()}
                                onPress={() => setARealizar(visita)}
                              >
                                <CheckCircle2 />
                                Realizada
                              </Button>
                              <Button
                                size="sm"
                                variant="danger-soft"
                                aria-label={`Cancelar la visita de ${visita.institucion_nombre}`}
                                onPress={() => setACancelar(visita)}
                              >
                                <CalendarX2 />
                                Cancelar
                              </Button>
                            </div>
                          ) : (
                            <span className="block text-right text-xs text-muted">—</span>
                          )}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          )}
        </SectionCard>
      </div>

      <ConfirmDialog
        abierto={aRealizar !== null}
        titulo="Marcar visita como realizada"
        icono={<CheckCircle2 className="size-5" />}
        textoConfirmar="Sí, se realizó"
        cargando={realizarMutation.isPending}
        onCancelar={() => setARealizar(null)}
        onConfirmar={() => aRealizar && realizarMutation.mutate(aRealizar.id)}
      >
        <p>
          ¿<span className="font-medium text-foreground">{aRealizar?.institucion_nombre}</span> ya almorzó en el comedor? La
          visita pasa a las cifras del mes.
        </p>
      </ConfirmDialog>

      <FormModal
        abierto={aCancelar !== null}
        titulo="Cancelar visita"
        descripcion={aCancelar ? `${aCancelar.institucion_nombre} · ${fechaCorta(aCancelar.fecha_visita)}` : undefined}
        onCerrar={() => {
          if (!cancelarMutation.isPending) cerrarCancelacion();
        }}
      >
        <form onSubmit={confirmarCancelacion} noValidate className="flex flex-col gap-4">
          <TextAreaField
            label="Motivo de la cancelación"
            required
            rows={3}
            maxLength={MAX_MOTIVO_CANCELACION}
            placeholder="Ej: el colegio cambió la fecha de la salida"
            description="Queda guardado en la visita y en la auditoría"
            value={motivo}
            error={errorMotivo ?? undefined}
            onChange={(e) => {
              setMotivo(e.target.value);
              setErrorMotivo(null);
            }}
          />
          <div className="flex justify-end gap-2">
            <Button variant="tertiary" onPress={cerrarCancelacion} isDisabled={cancelarMutation.isPending}>
              Volver
            </Button>
            <Button type="submit" variant="danger" isPending={cancelarMutation.isPending}>
              Cancelar visita
            </Button>
          </div>
        </form>
      </FormModal>

      <FranjaCifras
        etiqueta="Visitas de este mes"
        titulo="Este mes"
        cifras={[
          { etiqueta: 'Visitas', valor: kpiQuery.isLoading ? undefined : (kpi?.totalVisitasMes ?? 0) },
          { etiqueta: 'Personas atendidas', valor: kpiQuery.isLoading ? undefined : (kpi?.totalPersonasAtendidas ?? 0) },
          {
            etiqueta: 'Cobrado por visitas',
            valor: kpiQuery.isLoading ? undefined : currencyFormatter.format(kpi?.ingresosVisitas ?? 0),
          },
        ]}
      />
    </div>
  );
}
