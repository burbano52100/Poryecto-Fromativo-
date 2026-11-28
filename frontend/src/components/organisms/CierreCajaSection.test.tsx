import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CierreCajaSection } from './CierreCajaSection';
import { apiClient } from '../../lib/api';
import { renderConProveedores, respuesta } from '../../test/utils';
import type { CierreCaja, HistorialCierres, ResumenCierre } from '../../types/api';

const resumen = (cierre: CierreCaja | null = null): ResumenCierre => ({
  fecha: '2026-11-28',
  almuerzos: {
    aprendices: 20,
    beneficiarios: 5,
    instructores: 4,
    invitados_instructores: 1,
    invitados_aprendices: 0,
    invitados_corrientes: 2,
    total: 32,
  },
  ingresos: {
    aprendices: 10000,
    aprendices_pagados: 5000,
    aprendices_pendientes: 5000,
    invitados: 32000,
    pagos_deuda: 8000,
    instructores_contado: 0,
    credito_instructores: 20000,
    qr_pagados: 75000,
    qr_pendientes: 5000,
  },
  ingresos_esperados: 50000,
  sin_recoger: { almuerzos: 3, valor: 15000 },
  cierre,
});

const CERRADO: CierreCaja = {
  id: 'cierre-1',
  fecha: '2026-11-28',
  almuerzos_aprendices: 20,
  almuerzos_beneficiarios: 5,
  almuerzos_instructores: 4,
  almuerzos_invitados_instructores: 1,
  almuerzos_invitados_aprendices: 0,
  almuerzos_invitados_corrientes: 2,
  ingresos_esperados: 50000,
  ingresos_recibidos: 48000,
  diferencia: -2000,
  observaciones: 'Un aprendiz paga mañana',
  estado: 'cerrado',
  fecha_hora_cierre: '2026-11-28T21:00:00.000Z',
  cerrado_por: 'Encargada Comedor',
  fecha_hora_reapertura: null,
  reabierto_por: null,
  motivo_reapertura: null,
};

const HISTORIAL: HistorialCierres = { desde: '2026-10-30', hasta: '2026-11-28', items: [CERRADO] };

const mockGet = (cierre: CierreCaja | null) =>
  vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
    respuesta(url === '/cierres-caja/resumen' ? resumen(cierre) : HISTORIAL)
  );

describe('Cierre de caja del encargado', () => {
  it('espera en la cuenta lo pagado con QR, los invitados y los abonos, y dice lo que sobró', async () => {
    mockGet(null);
    renderConProveedores(<CierreCajaSection />);

    expect(await screen.findByText('Caja de hoy')).toBeInTheDocument();
    expect(await screen.findByText(/^Esperado: \$50\.000\. Míralo en los movimientos de Bancolombia/)).toBeInTheDocument();
    expect(screen.getByText('Esperado en la cuenta').closest('li')).toHaveTextContent('$50.000');
    expect(screen.getByText('Almuerzos pagados con QR').closest('li')).toHaveTextContent('$75.000');
    // Las reservas en efectivo de antes del QR solo salen si las hubo
    expect(screen.getByText('Reservas de antes del QR').closest('li')).toHaveTextContent('$10.000');
    // Avisa del QR sin confirmar antes de cerrar
    expect(screen.getByText(/Hay \$5\.000 en pagos con QR sin confirmar/)).toBeInTheDocument();
    expect(screen.getByText('Pagados sin recoger').closest('li')).toHaveTextContent('3 almuerzos que sobraron');
    expect(screen.getByText('Pagados sin recoger').closest('li')).toHaveTextContent('$15.000');
  });

  it('cierra con lo recibido en la cuenta y avisa la diferencia antes de enviar', async () => {
    mockGet(null);
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(
      respuesta({ message: 'Caja cerrada con un faltante de $2.000.', cierre: CERRADO })
    );
    renderConProveedores(<CierreCajaSection />);

    // Sin efectivo no se envía
    await userEvent.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
    expect(screen.getByText('Escribe lo que llegó a la cuenta ese día.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/Recibido en la cuenta/), '48000');
    expect(screen.getByText('Faltan $2.000')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Observaciones'), 'Un aprendiz paga mañana');
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar caja' }));

    expect(post).toHaveBeenCalledWith('/cierres-caja', {
      fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      ingresos_recibidos: 48000,
      observaciones: 'Un aprendiz paga mañana',
    });
  });

  it('una caja cerrada muestra la diferencia y se reabre con motivo', async () => {
    mockGet(CERRADO);
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(
      respuesta({ message: 'Se reabrió la caja.', cierre: { ...CERRADO, estado: 'reabierto' } })
    );
    renderConProveedores(<CierreCajaSection />);

    expect(await screen.findByText('La caja de este día está cerrada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Faltan $2.000').length).toBeGreaterThan(0);
    expect(screen.getByText(/Cerró Encargada Comedor/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Reabrir caja/ }));
    const dialogo = await screen.findByRole('dialog');
    const reabrir = within(dialogo).getByRole('button', { name: 'Reabrir' });
    expect(reabrir).toBeDisabled();
    await userEvent.type(within(dialogo).getByLabelText(/Motivo/), 'Faltó un almuerzo invitado');
    await userEvent.click(reabrir);

    expect(post).toHaveBeenCalledWith('/cierres-caja/2026-11-28/reabrir', { motivo: 'Faltó un almuerzo invitado' });
  });

  it('lista los cierres de los últimos 30 días', async () => {
    mockGet(null);
    renderConProveedores(<CierreCajaSection />);

    const tabla = await screen.findByRole('grid', { name: 'Cierres de caja' }).catch(() => screen.findByRole('table', { name: 'Cierres de caja' }));
    const fila = within(tabla).getByText('28/11/2026').closest('tr')!;
    expect(fila).toHaveTextContent('$48.000');
    expect(fila).toHaveTextContent('Faltan $2.000');
    expect(fila).toHaveTextContent('Cerrada');
  });
});
