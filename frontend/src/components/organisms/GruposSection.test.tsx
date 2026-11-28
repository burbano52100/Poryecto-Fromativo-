import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GruposSection } from './GruposSection';
import { apiClient } from '../../lib/api';
import { renderConProveedores, respuesta } from '../../test/utils';
import type { AprendicesDeGrupo, Grupo } from '../../types/api';

const GRUPO: Grupo = {
  id: 'grupo-1',
  ficha: '2847251',
  program: 'Análisis y Desarrollo de Software',
  shift: 'Mañana',
  instructor: 'Instructora Paula',
  studentsCount: 30,
  reservasHoy: 2,
  pendientesHoy: 1,
  pagadosHoy: 0,
  gratisHoy: 1,
  entregadosHoy: 0,
};

const APRENDICES: AprendicesDeGrupo = {
  ficha: { id: 'grupo-1', codigo_ficha: '2847251', programa: 'ADSO' },
  aprendices: [
    {
      id: 'a1', name: 'Ana Beneficiaria', document: '1001', email: null, es_beneficiario: true,
      venta_id: 'venta-ana', precio: 0, estado_pago: 'gratis', fecha_hora: '2026-11-02T17:00:00Z',
    },
    {
      id: 'a2', name: 'Carlos Normal', document: '1002', email: null, es_beneficiario: false,
      venta_id: 'venta-carlos', precio: 5000, estado_pago: 'pendiente', fecha_hora: '2026-11-02T17:05:00Z',
    },
  ],
};

describe('Grupos del Encargado: instructores de hoy', () => {
  it('muestra a los instructores que reservaron hoy y permite marcar Pagado', async () => {
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
      respuesta(
        url === '/grupos/instructores-hoy'
          ? {
              instructores: [
                {
                  id: 'i1', name: 'Instructora Contado', document: '2001', email: null, es_beneficiario: false,
                  venta_id: 'venta-instructora', precio: 10000, estado_pago: 'pendiente', fecha_hora: '2026-11-24T17:00:00Z',
                },
              ],
              caja_cerrada: false,
            }
          : [GRUPO]
      )
    );
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(respuesta({ estado_pago: 'pagado' }));
    renderConProveedores(<GruposSection />);

    expect(await screen.findByText('Instructores con almuerzo hoy')).toBeInTheDocument();
    const pago = screen.getByRole('group', { name: 'Pago de Instructora Contado' });
    await userEvent.click(within(pago).getByRole('button', { name: 'Pagado' }));
    expect(patch).toHaveBeenCalledWith('/grupos/ventas/venta-instructora/pago', { pagado: true });
  });

  it('sin instructores hoy, la tarjeta no aparece', async () => {
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
      respuesta(url === '/grupos/instructores-hoy' ? { instructores: [], caja_cerrada: false } : [GRUPO])
    );
    renderConProveedores(<GruposSection />);

    expect(await screen.findByRole('button', { name: /Ficha 2847251/ })).toBeInTheDocument();
    expect(screen.queryByText('Instructores con almuerzo hoy')).not.toBeInTheDocument();
  });
});

describe('Almuerzos sin recoger (ADR 030)', () => {
  const SIN_RECOGER = {
    fecha: '2026-11-02',
    cantidad: 1,
    valor: 5000,
    personas: [
      {
        venta_id: 'venta-luis', usuario_id: 'u-luis', nombre: 'Luis No Vino', cedula: '3001', rol: 'aprendiz',
        ficha: '2847251', precio: 5000, estado_pago: 'pagado', fiado: false,
      },
    ],
  };
  const mockGet = () =>
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
      respuesta(url === '/entregas/sin-recoger' ? SIN_RECOGER : url === '/grupos' ? [GRUPO] : { instructores: [], caja_cerrada: false })
    );
  // 12:30 p. m. y 10:00 a. m. en Colombia (UTC-5)
  const fijarHora = (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
  };
  afterEach(() => vi.useRealTimers());

  it('desde las 12 m lista a quien pagó y no ha recogido, y se le entrega desde ahí', async () => {
    fijarHora('2026-11-02T17:30:00Z');
    mockGet();
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(respuesta({ venta_id: 'venta-luis' }));
    renderConProveedores(<GruposSection />);

    expect(await screen.findByText('Aún no recogen su almuerzo')).toBeInTheDocument();
    expect(screen.getByText('1 sin recoger · $5.000')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entregar a Luis No Vino' }));
    expect(post).toHaveBeenCalledWith('/entregas', { venta_id: 'venta-luis', metodo: 'manual' });
  });

  it('antes de las 12 m no aparece ni se consulta', async () => {
    fijarHora('2026-11-02T15:00:00Z');
    const get = mockGet();
    renderConProveedores(<GruposSection />);

    expect(await screen.findByRole('button', { name: /Ficha 2847251/ })).toBeInTheDocument();
    expect(screen.queryByText('Aún no recogen su almuerzo')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith('/entregas/sin-recoger');
  });
});

describe('Grupos del Encargado', () => {
  it('al tocar la tarjeta despliega los aprendices de hoy y permite marcar Pagado', async () => {
    const get = vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
      respuesta(url === '/grupos' ? [GRUPO] : APRENDICES)
    );
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(respuesta({ estado_pago: 'pagado' }));
    renderConProveedores(<GruposSection />);

    const tarjeta = await screen.findByRole('button', { name: /Ficha 2847251/ });
    expect(tarjeta).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(tarjeta);
    expect(tarjeta).toHaveAttribute('aria-expanded', 'true');
    expect(get).toHaveBeenCalledWith('/grupos/grupo-1/aprendices');

    // La beneficiaria aparece como Gratis, sin botones de pago
    expect(await screen.findByText('Ana Beneficiaria')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Pago de Ana Beneficiaria' })).not.toBeInTheDocument();
    expect(screen.getByText('Gratis')).toBeInTheDocument();

    const pagoCarlos = screen.getByRole('group', { name: 'Pago de Carlos Normal' });
    expect(within(pagoCarlos).getByRole('button', { name: 'No pagado' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(within(pagoCarlos).getByRole('button', { name: 'Pagado' }));
    expect(patch).toHaveBeenCalledWith('/grupos/ventas/venta-carlos/pago', { pagado: true });
  });

  it('marca a mano la entrega de lo pagado o gratis y muestra quién ya recibió (ADR 029)', async () => {
    const aprendices: AprendicesDeGrupo = {
      ...APRENDICES,
      aprendices: [
        { ...APRENDICES.aprendices[0] },
        { ...APRENDICES.aprendices[1] },
        {
          id: 'a3', name: 'Diana Entregada', document: '1003', email: null, es_beneficiario: false,
          venta_id: 'venta-diana', precio: 5000, estado_pago: 'pagado', fecha_hora: '2026-11-02T13:00:00Z',
          entregado_en: '2026-11-02T17:05:00Z',
        },
      ],
    };
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
      respuesta(url === '/grupos' ? [{ ...GRUPO, reservasHoy: 3, entregadosHoy: 1 }] : aprendices)
    );
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(respuesta({ venta_id: 'venta-ana' }));
    renderConProveedores(<GruposSection />);

    expect(await screen.findByText('1 entregados')).toBeInTheDocument();
    expect(screen.getByText('2 por entregar')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Ficha 2847251/ }));

    // Diana ya recibió; Carlos aún no paga con el QR, así que no se le entrega
    expect(await screen.findByText(/Entregado 12:05/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Entregar a Diana Entregada' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Entregar a Carlos Normal' })).not.toBeInTheDocument();
    expect(screen.getByText('Entrega al pagar')).toBeInTheDocument();
    // Lo entregado ya no vuelve a "No pagado"
    const pagoDiana = screen.getByRole('group', { name: 'Pago de Diana Entregada' });
    expect(within(pagoDiana).getByRole('button', { name: 'No pagado' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Entregar a Ana Beneficiaria' }));
    expect(post).toHaveBeenCalledWith('/entregas', { venta_id: 'venta-ana', metodo: 'manual' });

    // Una entrega marcada por error se deshace
    const borrar = vi.spyOn(apiClient, 'delete').mockResolvedValue(respuesta({ venta_id: 'venta-diana' }));
    await userEvent.click(screen.getByRole('button', { name: 'Deshacer la entrega a Diana Entregada' }));
    expect(borrar).toHaveBeenCalledWith('/entregas/venta-diana');
  });

  it('ordena las fichas de la que más reservó hoy a la que menos', async () => {
    const ficha = (id: string, reservasHoy: number, pendientesHoy: number): Grupo => ({
      ...GRUPO,
      id,
      ficha: id,
      program: `Programa ${id}`,
      reservasHoy,
      pendientesHoy,
    });
    // La API las devuelve por número de ficha
    vi.spyOn(apiClient, 'get').mockResolvedValue(
      respuesta([ficha('1001', 0, 0), ficha('1002', 7, 0), ficha('1003', 3, 1), ficha('1004', 7, 2)])
    );
    renderConProveedores(<GruposSection />);

    const lista = await screen.findByRole('list', { name: 'Fichas ordenadas por reservas de hoy' });
    const programas = within(lista)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    // 1004 y 1002 empatan en 7: va primero la que tiene más pendientes de pago
    expect(programas).toEqual(['Programa 1004', 'Programa 1002', 'Programa 1003', 'Programa 1001']);
  });
});
