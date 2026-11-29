import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VisitasInstitucionalesSection } from './VisitasInstitucionalesSection';
import { apiClient } from '../../lib/api';
import { renderConProveedores, respuesta } from '../../test/utils';
import { nombresVisitaSchema } from '../../schemas/visitas.schema';

const DATOS: Record<string, unknown> = {
  '/visitas': [
    {
      id: 'vis-1',
      institucion_nombre: 'Colegio San José',
      responsable_nombre: 'María Gómez',
      cantidad_personas: 25,
      fecha_visita: '2026-11-20',
      precio_unitario: 11000,
      total_a_cobrar: 275000,
      estado: 'programada',
      metodo_pago: 'efectivo',
      estado_pago: 'pendiente',
      created_at: '2026-11-04T15:00:00.000Z',
    },
  ],
  '/visitas/kpi': { totalVisitasMes: 1, totalPersonasAtendidas: 25, ingresosVisitas: 275000 },
};

const simularApi = () => vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => respuesta(DATOS[url]));

describe('Visitas institucionales (Encargado)', () => {
  it('la tabla muestra la institución y el responsable tal como se escribieron, y la fecha legible', async () => {
    simularApi();
    renderConProveedores(<VisitasInstitucionalesSection />);

    const fila = (await screen.findByText('Colegio San José', { selector: 'td' })).closest('tr');
    expect(fila).toHaveTextContent('María Gómez');
    expect(fila).toHaveTextContent('20/11/2026');
    expect(fila).not.toHaveTextContent('Instructor SENA');
  });

  it('la institución y el responsable se escriben a mano: no hay listas ni botones para elegir', async () => {
    const get = simularApi();
    renderConProveedores(<VisitasInstitucionalesSection />);

    expect(await screen.findByLabelText(/Nombre de la institución/)).toHaveAttribute('placeholder', 'Ej: Colegio San José');
    expect(screen.getByLabelText(/Nombre del responsable/)).toHaveAttribute('placeholder', 'Ej: María Fernanda Gómez');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Instructor SENA' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nombre Externo' })).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith('/instituciones');
    expect(get).not.toHaveBeenCalledWith('/instructores');
  });

  it('registra la visita con los nombres sin espacios sobrantes; la cantidad solo acepta números', async () => {
    simularApi();
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(respuesta({ id: 'vis-2' }));
    renderConProveedores(<VisitasInstitucionalesSection />);

    await userEvent.type(await screen.findByLabelText(/Nombre de la institución/), '  Universidad Surcolombiana ');
    await userEvent.type(screen.getByLabelText(/Nombre del responsable/), ' Pedro Pérez  ');
    const cantidad = screen.getByLabelText(/Cantidad de personas/);
    await userEvent.type(cantidad, '3a0');
    expect(cantidad).toHaveValue('30');
    await userEvent.type(screen.getByLabelText(/Fecha de la visita/), '2026-11-25');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar visita' }));

    expect(post).toHaveBeenCalledWith('/visitas', {
      institucionNombre: 'Universidad Surcolombiana',
      responsableNombre: 'Pedro Pérez',
      cantidad_personas: 30,
      fecha_visita: '2026-11-25',
    });
    expect(await screen.findByText('Visita registrada')).toBeInTheDocument();
    expect(screen.getByLabelText(/Nombre de la institución/)).toHaveValue('');
  });

  it('si faltan la institución o el responsable muestra el error debajo de cada campo y no envía', async () => {
    simularApi();
    const post = vi.spyOn(apiClient, 'post');
    renderConProveedores(<VisitasInstitucionalesSection />);

    await userEvent.type(await screen.findByLabelText(/Nombre del responsable/), '    ');
    await userEvent.type(screen.getByLabelText(/Cantidad de personas/), '10');
    await userEvent.type(screen.getByLabelText(/Fecha de la visita/), '2026-11-25');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar visita' }));

    const institucion = screen.getByLabelText(/Nombre de la institución/);
    const responsable = screen.getByLabelText(/Nombre del responsable/);
    expect(institucion).toHaveAccessibleDescription('El nombre de la institución es obligatorio.');
    expect(responsable).toHaveAccessibleDescription('El nombre del responsable es obligatorio.');
    expect(institucion).toHaveAttribute('aria-invalid', 'true');
    expect(post).not.toHaveBeenCalled();

    // Al escribir, el error de ese campo desaparece
    await userEvent.type(institucion, 'Colegio');
    expect(screen.queryByText('El nombre de la institución es obligatorio.')).not.toBeInTheDocument();
    expect(screen.getByText('El nombre del responsable es obligatorio.')).toBeInTheDocument();
  });

  it('los nombres admiten como máximo 150 caracteres', async () => {
    simularApi();
    renderConProveedores(<VisitasInstitucionalesSection />);

    expect(await screen.findByLabelText(/Nombre de la institución/)).toHaveAttribute('maxLength', '150');
    expect(screen.getByLabelText(/Nombre del responsable/)).toHaveAttribute('maxLength', '150');

    const largo = nombresVisitaSchema.safeParse({ institucionNombre: 'a'.repeat(151), responsableNombre: 'b'.repeat(150) });
    expect(largo.success).toBe(false);
    expect(largo.error?.issues.map((i) => i.message)).toEqual(['El nombre de la institución no puede superar 150 caracteres.']);
  });
});

const visita = (extra: Record<string, unknown>) => ({ ...(DATOS['/visitas'] as object[])[0], ...extra });

const conVisitas = (visitas: unknown[]) =>
  vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) =>
    respuesta(url === '/visitas' ? visitas : DATOS[url])
  );

describe('Marcar realizada y cancelar (ADR 032)', () => {
  it('muestra el estado de cada visita y el motivo de las canceladas; solo las programadas tienen acciones', async () => {
    conVisitas([
      visita({ id: 'v1', institucion_nombre: 'Colegio A', estado: 'programada' }),
      visita({ id: 'v2', institucion_nombre: 'Colegio B', estado: 'realizada' }),
      visita({ id: 'v3', institucion_nombre: 'Colegio C', estado: 'cancelada', motivo_cancelacion: 'Paro de transporte' }),
    ]);
    renderConProveedores(<VisitasInstitucionalesSection />);

    const filaC = (await screen.findByText('Colegio C', { selector: 'td' })).closest('tr');
    expect(filaC).toHaveTextContent('Cancelada');
    expect(filaC).toHaveTextContent('Paro de transporte');
    expect(screen.getByText('Colegio B', { selector: 'td' }).closest('tr')).toHaveTextContent('Realizada');
    expect(screen.getByRole('button', { name: 'Cancelar la visita de Colegio A' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar la visita de Colegio B' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar la visita de Colegio C' })).not.toBeInTheDocument();
  });

  it('una visita futura todavía no se puede marcar como realizada', async () => {
    conVisitas([visita({ id: 'v1', institucion_nombre: 'Colegio Futuro', fecha_visita: '2999-01-01' })]);
    renderConProveedores(<VisitasInstitucionalesSection />);
    expect(await screen.findByRole('button', { name: 'Marcar realizada la visita de Colegio Futuro' })).toBeDisabled();
  });

  it('marca la visita como realizada después de confirmar', async () => {
    simularApi();
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(respuesta(visita({ estado: 'realizada' })));
    renderConProveedores(<VisitasInstitucionalesSection />);

    await userEvent.click(await screen.findByRole('button', { name: 'Marcar realizada la visita de Colegio San José' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sí, se realizó' }));
    expect(patch).toHaveBeenCalledWith('/visitas/vis-1/realizada');
    expect(await screen.findByText('Visita de Colegio San José marcada como realizada')).toBeInTheDocument();
  });

  it('cancelar exige el motivo y lo envía sin espacios sobrantes', async () => {
    simularApi();
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue(respuesta(visita({ estado: 'cancelada' })));
    renderConProveedores(<VisitasInstitucionalesSection />);

    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar la visita de Colegio San José' }));
    const dialogo = within(screen.getByRole('dialog'));
    await userEvent.click(dialogo.getByRole('button', { name: 'Cancelar visita' }));
    expect(dialogo.getByLabelText(/Motivo de la cancelación/)).toHaveAccessibleDescription(
      'Escribe el motivo de la cancelación (mínimo 3 caracteres)'
    );
    expect(patch).not.toHaveBeenCalled();

    await userEvent.type(dialogo.getByLabelText(/Motivo de la cancelación/), '  El colegio cambió la fecha ');
    await userEvent.click(dialogo.getByRole('button', { name: 'Cancelar visita' }));
    expect(patch).toHaveBeenCalledWith('/visitas/vis-1/cancelar', { motivo: 'El colegio cambió la fecha' });
    expect(await screen.findByText('Visita de Colegio San José cancelada')).toBeInTheDocument();
  });
});
