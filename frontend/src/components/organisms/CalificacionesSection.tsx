import { useState } from 'react';
import { Chip, Label, ProgressBar } from '@heroui/react';
import { Star } from 'lucide-react';
import { SectionCard } from '../molecules/SectionCard';
import { SelectField } from '../molecules/SelectField';
import { FranjaCifras } from '../molecules/FranjaCifras';
import { EmptyMessage } from '../molecules/EmptyMessage';
import { ErrorAlert } from '../molecules/ErrorAlert';
import { ListSkeleton } from '../molecules/ListSkeleton';
import { useCalificacionesEncargado } from '../../hooks/useCalificaciones';
import { fechaCorta } from '../../lib/formato';

const PERIODOS = [
  { id: '7', label: 'Últimos 7 días' },
  { id: '30', label: 'Últimos 30 días' },
  { id: '90', label: 'Últimos 90 días' },
];

const Estrellas = ({ n }: { n: number }) => (
  <span className="flex shrink-0" aria-label={`${n} de 5 estrellas`}>
    {[1, 2, 3, 4, 5].map((i) => (
      <Star key={i} className={`size-4 ${i <= n ? 'fill-warning text-warning' : 'text-muted'}`} />
    ))}
  </span>
);

/**
 * Calificaciones del almuerzo para el encargado (RF19, ADR 022 y 036). Son anónimas: el servidor
 * nunca manda quién calificó. Lo principal son los comentarios, para saber qué mejorar en cocina.
 */
export const CalificacionesSection = () => {
  const [dias, setDias] = useState('30');
  const { data, isPending, isError, error, refetch } = useCalificacionesEncargado(Number(dias));
  const total = data?.resumen.total ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <SectionCard
        principal
        titulo="Lo que dicen del almuerzo"
        descripcion="Calificaciones de aprendices e instructores después de recibir su almuerzo, sin nombres"
        acciones={
          <SelectField
            label="Período"
            ocultarLabel
            className="w-44"
            value={dias}
            onChange={(v) => setDias(v || '30')}
            opciones={PERIODOS}
          />
        }
      >
        {isPending ? (
          <ListSkeleton label="Cargando calificaciones..." />
        ) : isError ? (
          <ErrorAlert error={error} titulo="No se pudieron cargar las calificaciones" onReintentar={() => refetch()} />
        ) : data.comentarios.length === 0 ? (
          <EmptyMessage>Todavía no hay calificaciones en este período.</EmptyMessage>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {data.comentarios.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Estrellas n={c.estrellas} />
                  <span className="text-muted">
                    {fechaCorta(c.fecha)} · {c.menu}
                  </span>
                  {c.baja && (
                    <Chip size="sm" variant="soft" color="danger">
                      Baja
                    </Chip>
                  )}
                </div>
                <p className={c.comentario ? 'text-sm text-foreground' : 'text-sm text-muted'}>
                  {c.comentario ?? 'Sin comentario'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard titulo="Cuántas estrellas dan">
          {data && total > 0 ? (
            <div className="flex flex-col gap-3">
              {[...data.distribucion].reverse().map((d) => (
                <ProgressBar key={d.estrellas} size="sm" value={d.total} maxValue={Math.max(total, 1)} color={d.estrellas <= 2 ? 'danger' : 'accent'}>
                  <Label className="flex w-full justify-between text-sm">
                    <span>
                      {d.estrellas} {d.estrellas === 1 ? 'estrella' : 'estrellas'}
                    </span>
                    <span className="tabular-nums text-muted">{d.total}</span>
                  </Label>
                  <ProgressBar.Track>
                    <ProgressBar.Fill />
                  </ProgressBar.Track>
                </ProgressBar>
              ))}
            </div>
          ) : (
            <EmptyMessage>Sin calificaciones.</EmptyMessage>
          )}
        </SectionCard>

        <SectionCard titulo="Promedio por día">
          {data && data.por_dia.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border">
              {[...data.por_dia].reverse().map((d) => (
                <li key={d.fecha} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <span>
                    <span className="font-medium text-foreground">{fechaCorta(d.fecha)}</span>
                    <span className="block text-xs text-muted">{d.menu}</span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="font-medium text-foreground">{d.promedio.toFixed(1)} ★</span>
                    <span className="block text-xs text-muted">
                      {d.total} {d.total === 1 ? 'calificación' : 'calificaciones'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyMessage>Sin calificaciones.</EmptyMessage>
          )}
        </SectionCard>
      </div>

      <FranjaCifras
        etiqueta="Resumen de calificaciones"
        titulo="En el período"
        cifras={[
          {
            etiqueta: 'Promedio',
            valor: isPending ? undefined : data?.resumen.promedio != null ? `${data.resumen.promedio.toFixed(1)} de 5` : '—',
          },
          { etiqueta: 'Calificaciones', valor: isPending ? undefined : total },
          {
            etiqueta: 'Bajas (1 o 2 estrellas)',
            valor: isPending ? undefined : (data?.resumen.bajas ?? 0),
            estado: data && data.resumen.bajas > 0 ? { texto: 'Revisar', color: 'warning' } : undefined,
          },
        ]}
      />
    </div>
  );
};
