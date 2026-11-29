import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StockView } from './StockView';
import { apiClient } from '../../../lib/api';
import { renderConProveedores, respuesta } from '../../../test/utils';
import type { AvisoInventario, Material } from '../../../types/api';

const ACEITE: Material = {
  id: 'mat-1',
  code: 'ACE-01',
  name: 'Aceite Vegetal Gourmet 1L',
  category: 'Aceites',
  unit: 'Litros',
  expiry: null,
  expiry_iso: null,
  stock: 11,
  stock_minimo: 2,
  costo: 12000,
  estado: 'Bueno',
};

const simularApi = (avisos: AvisoInventario[] = [], materiales: Material[] = [ACEITE]) =>
  vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
    respuesta(url === '/inventario/avisos' ? avisos : materiales)
  );

describe('Salida de un material', () => {
  it('la cantidad no acepta letras y se envía como número', async () => {
    simularApi();
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(respuesta({ message: 'ok' }));
    renderConProveedores(<StockView />);

    await userEvent.click(await screen.findByRole('button', { name: `Registrar salida de ${ACEITE.name}` }));
    const cantidad = screen.getByLabelText(/Cantidad \(Litros\)/);
    await userEvent.type(cantidad, 'n2,5L');
    expect(cantidad).toHaveValue('2.5');

    await userEvent.click(screen.getByRole('button', { name: 'Registrar Salida' }));

    expect(post).toHaveBeenCalledWith('/inventario/materiales/mat-1/salidas', {
      cantidad: 2.5,
      concepto: 'Preparación de almuerzos',
    });
  });

  it('acepta cantidades con 3 decimales (ADR 034)', async () => {
    simularApi();
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(respuesta({ message: 'ok' }));
    renderConProveedores(<StockView />);

    await userEvent.click(await screen.findByRole('button', { name: `Registrar salida de ${ACEITE.name}` }));
    await userEvent.type(screen.getByLabelText(/Cantidad \(Litros\)/), '0.125');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar Salida' }));
    expect(post).toHaveBeenCalledWith('/inventario/materiales/mat-1/salidas', expect.objectContaining({ cantidad: 0.125 }));
  });
});

describe('Entrada con costo de compra', () => {
  it('muestra el costo promedio que quedará antes de guardar', async () => {
    simularApi();
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(respuesta({ message: 'ok' }));
    renderConProveedores(<StockView />);

    await userEvent.click(await screen.findByRole('button', { name: `Registrar entrada de ${ACEITE.name}` }));
    await userEvent.type(screen.getByLabelText(/Cantidad \(Litros\)/), '9');
    await userEvent.type(screen.getByLabelText(/Costo de esta compra por Litros/), '14000');
    // (11 × 12.000 + 9 × 14.000) ÷ 20 = 12.900
    expect(screen.getByText(/El costo pasará de/)).toHaveTextContent('$12.000 a $12.900 por Litros');

    await userEvent.click(screen.getByRole('button', { name: 'Registrar Entrada' }));
    expect(post).toHaveBeenCalledWith('/inventario/materiales/mat-1/entradas', { cantidad: 9, costo_unitario: 14000 });
  });
});

describe('Avisos del inventario', () => {
  it('sin avisos no muestra la tarjeta', async () => {
    simularApi();
    renderConProveedores(<StockView />);
    await screen.findByText(ACEITE.name);
    expect(screen.queryByText('Necesita atención')).not.toBeInTheDocument();
  });

  it('lista los vencidos, por vencer y bajo el mínimo con lo que queda', async () => {
    simularApi([
      { tipo: 'vencido', material_id: 'm1', material: 'Leche', unidad: 'Litros', stock: 4, stock_minimo: 2, fecha_vencimiento: '2026-11-27', dias: -2 },
      { tipo: 'por_vencer', material_id: 'm2', material: 'Queso', unidad: 'Kg', stock: 1.5, stock_minimo: 1, fecha_vencimiento: '2026-11-30', dias: 1 },
      { tipo: 'bajo_minimo', material_id: 'm3', material: 'Arroz', unidad: 'Kg', stock: 3.25, stock_minimo: 10, fecha_vencimiento: null, dias: null },
    ]);
    renderConProveedores(<StockView />);

    expect(await screen.findByText('Necesita atención')).toBeInTheDocument();
    expect(screen.getByText('3 materiales para revisar')).toBeInTheDocument();
    expect(screen.getByText('Leche').closest('li')).toHaveTextContent('VencidoLecheVenció el 27/11/2026 y quedan 4 Litros');
    expect(screen.getByText('Queso').closest('li')).toHaveTextContent('Vence mañana (30/11/2026). Quedan 1.5 Kg');
    expect(screen.getByText('Arroz').closest('li')).toHaveTextContent('Quedan 3.25 Kg; el mínimo es 10 Kg');
  });
});
