import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CalificarAlmuerzoCard } from './CalificarAlmuerzoCard';
import { CalificacionesSection } from './CalificacionesSection';
import { apiClient } from '../../lib/api';
import { renderConProveedores, respuesta } from '../../test/utils';

const MENU = { id: 'menu-1', nombre: 'Bandeja del día', fecha: '2026-11-30' };

const conHoy = (hoy: object) => vi.spyOn(apiClient, 'get').mockResolvedValue(respuesta(hoy));

describe('Calificar el almuerzo (aprendiz e instructor)', () => {
  it('no aparece antes de recibir el almuerzo', async () => {
    const get = conHoy({ puede_calificar: false, motivo: 'Podrás calificar el almuerzo cuando lo recibas.', menu: MENU, calificacion: null });
    const { container } = renderConProveedores(<CalificarAlmuerzoCard />);
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/calificaciones/hoy'));
    expect(container).toBeEmptyDOMElement();
  });

  it('exige elegir estrellas y envía la calificación con el comentario', async () => {
    conHoy({ puede_calificar: true, menu: MENU, calificacion: null });
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue(respuesta({ message: 'ok' }));
    renderConProveedores(<CalificarAlmuerzoCard />);

    await userEvent.click(await screen.findByRole('button', { name: 'Enviar calificación' }));
    expect(screen.getByText('Elige de 1 a 5 estrellas')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('radio', { name: /4 estrellas/ }));
    await userEvent.type(screen.getByLabelText('Comentario'), '  Muy rica la sopa ');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar calificación' }));
    expect(post).toHaveBeenCalledWith('/calificaciones', { estrellas: 4, comentario: 'Muy rica la sopa', menu_id: 'menu-1' });
    expect(await screen.findByText('Gracias por calificar el almuerzo')).toBeInTheDocument();
  });

  it('si ya calificó muestra su calificación y la puede cambiar el mismo día', async () => {
    conHoy({ puede_calificar: true, menu: MENU, calificacion: { id: 'cal-1', estrellas: 2, comentario: 'Fría' } });
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue(respuesta({ message: 'ok' }));
    renderConProveedores(<CalificarAlmuerzoCard />);

    expect(await screen.findByLabelText('Calificaste con 2 de 5 estrellas')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar calificación' }));
    expect(screen.getByLabelText('Comentario')).toHaveValue('Fría');
    await userEvent.click(screen.getByRole('radio', { name: /5 estrellas/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(put).toHaveBeenCalledWith('/calificaciones/cal-1', { estrellas: 5, comentario: 'Fría' });
  });
});

describe('Calificaciones (encargado)', () => {
  it('muestra los comentarios sin nombres, la distribución y el promedio', async () => {
    vi.spyOn(apiClient, 'get').mockResolvedValue(
      respuesta({
        desde: '2026-11-01',
        hasta: '2026-11-30',
        resumen: { total: 2, promedio: 3.5, bajas: 1 },
        distribucion: [1, 2, 3, 4, 5].map((n) => ({ estrellas: n, total: n === 2 || n === 5 ? 1 : 0 })),
        por_dia: [{ fecha: '2026-11-30', menu: 'Bandeja del día', promedio: 3.5, total: 2, bajas: 1 }],
        comentarios: [
          { id: 'c1', fecha: '2026-11-30', menu: 'Bandeja del día', estrellas: 2, comentario: 'La sopa llegó fría', baja: true },
          { id: 'c2', fecha: '2026-11-30', menu: 'Bandeja del día', estrellas: 5, comentario: null, baja: false },
        ],
      })
    );
    renderConProveedores(<CalificacionesSection />);

    const fria = (await screen.findByText('La sopa llegó fría')).closest('li');
    expect(fria).toHaveTextContent('Baja');
    expect(screen.getByText('Sin comentario')).toBeInTheDocument();
    expect(screen.getByText('3.5 de 5')).toBeInTheDocument();
  });
});
