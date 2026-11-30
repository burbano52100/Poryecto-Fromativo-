import { useState } from 'react';
import { toast } from '@heroui/react';
import { Star } from 'lucide-react';
import { Button } from '../atoms/Button';
import { FieldMessage } from '../atoms/FieldMessage';
import { SectionCard } from '../molecules/SectionCard';
import { TextAreaField } from '../molecules/TextAreaField';
import { ErrorAlert } from '../molecules/ErrorAlert';
import { useCalificacionHoy, useGuardarCalificacion } from '../../hooks/useCalificaciones';

const MAX_COMENTARIO = 300;
const TEXTO_ESTRELLAS = ['', 'Malo', 'Regular', 'Bueno', 'Muy bueno', 'Excelente'];

/**
 * Calificar el almuerzo del día (RF19, ADR 036). Aparece en el inicio del aprendiz y del instructor
 * después de recibir el almuerzo; antes no se muestra nada para no llenar la pantalla.
 */
export const CalificarAlmuerzoCard = () => {
  const { data } = useCalificacionHoy();
  const guardar = useGuardarCalificacion();
  const [estrellas, setEstrellas] = useState(0);
  const [comentario, setComentario] = useState('');
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existente = data?.calificacion ?? null;

  if (!data?.puede_calificar || !data.menu) return null;
  const menu = data.menu;
  const mostrarFormulario = !existente || editando;

  const enviar = () => {
    if (estrellas < 1) {
      setError('Elige de 1 a 5 estrellas');
      return;
    }
    setError(null);
    guardar.mutate(
      { id: existente?.id, menu_id: menu.id, estrellas, comentario },
      {
        onSuccess: () => {
          toast.success(existente ? 'Calificación actualizada' : 'Gracias por calificar el almuerzo');
          setEditando(false);
        },
      }
    );
  };

  return (
    <SectionCard titulo="¿Cómo estuvo el almuerzo?" descripcion={`${menu.nombre}. Tu calificación es anónima para el comedor`}>
      {!mostrarFormulario && existente ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className="flex" aria-label={`Calificaste con ${existente.estrellas} de 5 estrellas`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={`size-5 ${n <= existente.estrellas ? 'fill-warning text-warning' : 'text-muted'}`} />
              ))}
            </span>
            {existente.comentario ? `“${existente.comentario}”` : 'Sin comentario'}
          </p>
          <Button
            variant="tertiary"
            size="sm"
            onPress={() => {
              setEstrellas(existente.estrellas);
              setComentario(existente.comentario ?? '');
              setEditando(true);
            }}
          >
            Cambiar calificación
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {guardar.isError && <ErrorAlert error={guardar.error} titulo="No se pudo guardar la calificación" />}
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Estrellas">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={estrellas === n}
                  aria-label={`${n} ${n === 1 ? 'estrella' : 'estrellas'}: ${TEXTO_ESTRELLAS[n]}`}
                  onClick={() => {
                    setEstrellas(n);
                    setError(null);
                  }}
                  className="rounded-md p-1 outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Star className={`size-8 ${n <= estrellas ? 'fill-warning text-warning' : 'text-muted'}`} />
                </button>
              ))}
              {estrellas > 0 && <span className="ml-2 text-sm text-muted">{TEXTO_ESTRELLAS[estrellas]}</span>}
            </div>
            {error && <FieldMessage>{error}</FieldMessage>}
          </div>
          <TextAreaField
            label="Comentario"
            rows={2}
            maxLength={MAX_COMENTARIO}
            placeholder="Opcional: qué te gustó o qué mejorarías"
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            {existente && (
              <Button variant="tertiary" onPress={() => setEditando(false)} isDisabled={guardar.isPending}>
                Cancelar
              </Button>
            )}
            <Button onPress={enviar} isPending={guardar.isPending}>
              {existente ? 'Guardar cambios' : 'Enviar calificación'}
            </Button>
          </div>
        </div>
      )}
    </SectionCard>
  );
};
