import { useState, type FormEvent, type ReactNode } from 'react';
import { LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import { Chip, Table, toast } from '@heroui/react';
import { Button } from '../atoms/Button';
import { FieldMessage } from '../atoms/FieldMessage';
import { EmptyMessage } from '../molecules/EmptyMessage';
import { ErrorAlert } from '../molecules/ErrorAlert';
import { FormField } from '../molecules/FormField';
import { FormModal } from '../molecules/FormModal';
import { FranjaCifras } from '../molecules/FranjaCifras';
import { ListSkeleton } from '../molecules/ListSkeleton';
import { SectionCard } from '../molecules/SectionCard';
import { TextAreaField } from '../molecules/TextAreaField';
import { useCerrarCaja, useHistorialCierres, useReabrirCaja, useResumenCierre } from '../../hooks/useCierresCaja';
import { fechaCorta, fechaHora, hoyBogota, pesos } from '../../lib/formato';
import type { CierreCaja, ResumenCierre } from '../../types/api';

/** "Sin diferencia", "Sobran $2.000" o "Faltan $1.500". */
const textoDiferencia = (diferencia: number) =>
  diferencia === 0 ? 'Sin diferencia' : diferencia > 0 ? `Sobran ${pesos(diferencia)}` : `Faltan ${pesos(-diferencia)}`;

const colorDiferencia = (diferencia: number) => (diferencia === 0 ? 'success' : diferencia > 0 ? 'warning' : 'danger');

/** Una fila del desglose: concepto a la izquierda y valor a la derecha. */
const Fila = ({ concepto, detalle, valor, total = false }: { concepto: string; detalle?: ReactNode; valor: number; total?: boolean }) => (
  <li className={`flex items-baseline justify-between gap-4 py-2.5 ${total ? 'font-semibold text-foreground' : ''}`}>
    <div className="min-w-0">
      <p className={total ? '' : 'text-sm text-foreground'}>{concepto}</p>
      {detalle && <p className="text-xs text-muted">{detalle}</p>}
    </div>
    <span className="tabular-nums">{pesos(valor)}</span>
  </li>
);

/** Lo que debe haber en la caja y lo que llega por otros lados, para contar el efectivo. */
const Desglose = ({ resumen }: { resumen: ResumenCierre }) => {
  const { ingresos } = resumen;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div>
        <h3 className="text-sm font-medium text-muted">Debe estar en la caja</h3>
        <ul className="divide-y divide-separator">
          <Fila
            concepto="Aprendices en efectivo"
            detalle={`${pesos(ingresos.aprendices_pagados)} pagados · ${pesos(ingresos.aprendices_pendientes)} por cobrar`}
            valor={ingresos.aprendices}
          />
          <Fila concepto="Instructores de contado" valor={ingresos.instructores_contado} />
          <Fila concepto="Almuerzos invitados" valor={ingresos.invitados} />
          <Fila concepto="Abonos a la cartera de deudas" valor={ingresos.pagos_deuda} />
          <Fila concepto="Esperado en caja" valor={resumen.ingresos_esperados} total />
        </ul>
      </div>
      <div>
        <h3 className="text-sm font-medium text-muted">No entra a la caja</h3>
        <ul className="divide-y divide-separator">
          <Fila concepto="Pagado con QR" detalle="Llega a la cuenta de Bancolombia" valor={ingresos.qr_pagados} />
          <Fila concepto="QR sin confirmar" detalle="Apartados o en revisión" valor={ingresos.qr_pendientes} />
          <Fila concepto="Fiado de instructores" detalle="Se cobra en Cartera de deudas" valor={ingresos.credito_instructores} />
          <Fila
            concepto="Pagados sin recoger"
            detalle={`${resumen.sin_recoger.almuerzos} almuerzos que sobraron`}
            valor={resumen.sin_recoger.valor}
          />
        </ul>
      </div>
    </div>
  );
};

/** Formulario para cerrar el día con el efectivo que se contó. */
const FormularioCierre = ({ fecha, esperado }: { fecha: string; esperado: number }) => {
  const cerrar = useCerrarCaja();
  const [efectivo, setEfectivo] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recibido = efectivo.trim() === '' ? null : Number(efectivo);
  const diferencia = recibido === null || Number.isNaN(recibido) ? null : recibido - esperado;

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (recibido === null || Number.isNaN(recibido) || recibido < 0) {
      setError('Escribe el efectivo que contaste en la caja.');
      return;
    }
    setError(null);
    cerrar.mutate(
      { fecha, ingresos_recibidos: recibido, observaciones: observaciones.trim() || undefined },
      { onSuccess: (res) => toast.success(res.message) }
    );
  };

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
      {cerrar.isError && <ErrorAlert error={cerrar.error} titulo="No se pudo cerrar la caja" onCerrar={() => cerrar.reset()} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <FormField
            id="efectivo-recibido"
            label="Efectivo contado"
            type="number"
            inputMode="numeric"
            min={0}
            step={100}
            required
            value={efectivo}
            onChange={(e) => setEfectivo(e.target.value)}
            error={error ?? undefined}
            description={`Esperado: ${pesos(esperado)}`}
          />
          {diferencia !== null && !error && (
            <FieldMessage tipo="ayuda">{textoDiferencia(diferencia)}</FieldMessage>
          )}
        </div>
        <TextAreaField
          id="observaciones-cierre"
          label="Observaciones"
          rows={2}
          maxLength={500}
          value={observaciones}
          onChange={(e) => setObservaciones(e.target.value)}
          placeholder="Ej: faltan $2.000 de un aprendiz que paga mañana"
        />
      </div>
      <p className="text-xs text-muted">
        Con la caja cerrada no se pueden registrar ni cambiar reservas, invitados ni pagos de ese día.
      </p>
      <div className="flex justify-end">
        <Button type="submit" isPending={cerrar.isPending}>
          {!cerrar.isPending && <LockKeyhole />}
          Cerrar caja
        </Button>
      </div>
    </form>
  );
};

/** La caja ya cerrada: lo contado, la diferencia y el botón para reabrir con motivo. */
const CajaCerrada = ({ cierre }: { cierre: CierreCaja }) => {
  const reabrir = useReabrirCaja();
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const motivoValido = motivo.trim().length >= 5;

  const confirmar = (e: FormEvent) => {
    e.preventDefault();
    if (!motivoValido) return;
    reabrir.mutate(
      { fecha: cierre.fecha, motivo: motivo.trim() },
      {
        onSuccess: (res) => {
          setAbierto(false);
          toast.success(res.message);
        },
      }
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid gap-4 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted">Esperado</dt>
          <dd className="text-lg font-semibold tabular-nums text-foreground">{pesos(cierre.ingresos_esperados)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Contado</dt>
          <dd className="text-lg font-semibold tabular-nums text-foreground">{pesos(cierre.ingresos_recibidos)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Diferencia</dt>
          <dd className="mt-1">
            <Chip size="sm" variant="soft" color={colorDiferencia(cierre.diferencia)}>
              {textoDiferencia(cierre.diferencia)}
            </Chip>
          </dd>
        </div>
      </dl>
      <p className="text-xs text-muted">
        Cerró {cierre.cerrado_por ?? 'el encargado'}
        {cierre.fecha_hora_cierre ? ` el ${fechaHora(cierre.fecha_hora_cierre)}` : ''}
        {cierre.observaciones ? ` · ${cierre.observaciones}` : ''}
      </p>
      <div className="flex justify-end">
        <Button
          variant="secondary"
          onPress={() => {
            reabrir.reset();
            setMotivo('');
            setAbierto(true);
          }}
        >
          <LockKeyholeOpen />
          Reabrir caja
        </Button>
      </div>

      <FormModal abierto={abierto} titulo="Reabrir caja" onCerrar={() => setAbierto(false)}>
        <form onSubmit={confirmar} className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Se podrán volver a cambiar las ventas del {fechaCorta(cierre.fecha)}. Al terminar, ciérrala de nuevo con el
            efectivo contado. El motivo queda en la auditoría.
          </p>
          {reabrir.isError && <ErrorAlert error={reabrir.error} titulo="No se pudo reabrir la caja" />}
          <TextAreaField
            id="motivo-reapertura"
            label="Motivo"
            rows={3}
            maxLength={300}
            required
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej: faltó registrar un almuerzo invitado"
            description="Mínimo 5 caracteres"
          />
          <div className="flex justify-end gap-2">
            <Button variant="tertiary" onPress={() => setAbierto(false)}>
              Cancelar
            </Button>
            <Button type="submit" isDisabled={!motivoValido} isPending={reabrir.isPending}>
              Reabrir
            </Button>
          </div>
        </form>
      </FormModal>
    </div>
  );
};

/** Cierres de los últimos 30 días. */
const HistorialDeCierres = () => {
  const { data, isPending, isError, error, refetch } = useHistorialCierres();
  return (
    <SectionCard titulo="Cierres de los últimos 30 días">
      {isPending ? (
        <ListSkeleton label="Cargando cierres..." filas={3} />
      ) : isError ? (
        <ErrorAlert error={error} titulo="No se pudieron cargar los cierres" onReintentar={() => refetch()} />
      ) : (
        <Table>
          <Table.ScrollContainer>
            <Table.Content aria-label="Cierres de caja" className="min-w-[560px]">
              <Table.Header>
                <Table.Column isRowHeader>Fecha</Table.Column>
                <Table.Column className="text-right">Esperado</Table.Column>
                <Table.Column className="text-right">Contado</Table.Column>
                <Table.Column>Diferencia</Table.Column>
                <Table.Column>Estado</Table.Column>
              </Table.Header>
              <Table.Body renderEmptyState={() => <EmptyMessage>Todavía no hay cierres de caja.</EmptyMessage>}>
                {data.items.map((c) => (
                  <Table.Row key={c.id} id={c.id}>
                    <Table.Cell>{fechaCorta(c.fecha)}</Table.Cell>
                    <Table.Cell className="text-right tabular-nums">{pesos(c.ingresos_esperados)}</Table.Cell>
                    <Table.Cell className="text-right tabular-nums">{pesos(c.ingresos_recibidos)}</Table.Cell>
                    <Table.Cell>
                      <Chip size="sm" variant="soft" color={colorDiferencia(c.diferencia)}>
                        {textoDiferencia(c.diferencia)}
                      </Chip>
                    </Table.Cell>
                    <Table.Cell>
                      <Chip size="sm" variant="soft" color={c.estado === 'cerrado' ? 'default' : 'warning'}>
                        {c.estado === 'cerrado' ? 'Cerrada' : 'Reabierta'}
                      </Chip>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </SectionCard>
  );
};

/**
 * Cierre de caja del encargado (ADR 021): lo que debe haber en la caja, el efectivo contado y la
 * diferencia. Cerrar bloquea las ventas del día; reabrir pide motivo. También dice cuántos
 * almuerzos pagados nadie recogió (ADR 030).
 */
export const CierreCajaSection = () => {
  const hoy = hoyBogota();
  const [fecha, setFecha] = useState(hoy);
  const { data: resumen, isPending, isError, error, refetch } = useResumenCierre(fecha);
  const cerrada = resumen?.cierre?.estado === 'cerrado';
  const reabierta = resumen?.cierre?.estado === 'reabierto';

  return (
    <div className="flex flex-col gap-6">
      <SectionCard
        principal
        titulo={fecha === hoy ? 'Caja de hoy' : `Caja del ${fechaCorta(fecha)}`}
        descripcion={cerrada ? 'La caja de este día está cerrada' : 'Cuenta el efectivo y cierra la caja del día'}
        acciones={
          <div className="flex items-end gap-2">
            <FormField
              id="fecha-cierre"
              label="Día"
              type="date"
              max={hoy}
              value={fecha}
              onChange={(e) => e.target.value && setFecha(e.target.value)}
              className="w-44"
            />
          </div>
        }
      >
        {isPending ? (
          <ListSkeleton label="Calculando la caja del día..." filas={3} />
        ) : isError ? (
          <ErrorAlert error={error} titulo="No se pudo calcular la caja" onReintentar={() => refetch()} />
        ) : cerrada && resumen.cierre ? (
          <CajaCerrada cierre={resumen.cierre} />
        ) : (
          <>
            {reabierta && resumen.cierre && (
              <p className="text-sm text-warning">
                Reabierta por {resumen.cierre.reabierto_por ?? 'el encargado'}: {resumen.cierre.motivo_reapertura}
              </p>
            )}
            {/* key: al cambiar de día se limpia lo escrito */}
            <FormularioCierre key={fecha} fecha={fecha} esperado={resumen.ingresos_esperados} />
          </>
        )}
      </SectionCard>

      {resumen && (
        <>
          <FranjaCifras
            etiqueta="Almuerzos del día"
            cifras={[
              {
                etiqueta: 'Almuerzos del día',
                valor: resumen.almuerzos.total,
                detalle: `${resumen.almuerzos.aprendices} aprendices · ${resumen.almuerzos.instructores} instructores`,
              },
              { etiqueta: 'Beneficiarios', valor: resumen.almuerzos.beneficiarios },
              {
                etiqueta: 'Invitados',
                valor:
                  resumen.almuerzos.invitados_instructores +
                  resumen.almuerzos.invitados_aprendices +
                  resumen.almuerzos.invitados_corrientes,
              },
              {
                etiqueta: 'Sin recoger',
                valor: resumen.sin_recoger.almuerzos,
                detalle: `${pesos(resumen.sin_recoger.valor)} que se pagaron o fiaron`,
              },
            ]}
          />
          <SectionCard titulo="Desglose del día">
            <Desglose resumen={resumen} />
          </SectionCard>
        </>
      )}

      <HistorialDeCierres />
    </div>
  );
};
