# Bases y conservación: decisiones de producto para revisión jurídica

Este registro interno separa la regla de producto de la base jurídica que deberá confirmar el abogado para cada jurisdicción y relación. No activa purgas ni cambia por sí solo los avisos publicados. La fecha de cierre de una cuenta no borra automáticamente los apuntes que un docente deba conservar por una finalidad propia.

## Decisiones confirmadas por el titular

- La beta admite menores con autorización del padre o tutor y confirmación del docente para grabaciones. La app debe distinguir la autorización del tutor de la afirmación del docente; una casilla docente sola no acredita la primera.
- El historial pedagógico sin obligación de conservación tendrá una ventana de recuperación de 30 días tras cerrar la cuenta; después se suprimirá o disociará, con excepciones documentadas y bloqueo legal cuando proceda. Una solicitud válida de supresión se tramita por el procedimiento de derechos, no se demora automáticamente por la ventana de recuperación.
- En la beta Classio no cobra suscripciones a los docentes. Los pagos que registra el docente son apuntes de transacciones externas entre docente y alumno; no deben describirse como cobros procesados por Classio.

## Matriz de trabajo por finalidad

| Familia | Finalidad y base candidata, sujeta a revisión | Regla de conservación propuesta | Implementación y pregunta pendiente |
| --- | --- | --- | --- |
| Cuenta y acceso | Prestar el servicio y mantener acceso seguro; contrato o interés legítimo según la operación. | Mientras la cuenta esté activa; cierre y recuperación hasta 30 días para datos sin otra obligación. | Diferenciar desactivación, supresión y constancia mínima de la solicitud. Comprobar tratamiento de usuarios menores por país. |
| Libreta y progreso docente | Gestionar clases y progreso bajo la relación docente-alumno. La función de responsable/encargado de Classio y la base concreta dependen del contrato. | Mientras exista la relación; tras su cierre, plazo específico del docente o disociación, nunca conservación indefinida por defecto. | Separar datos del alumno en la app de apuntes del docente; no borrar pagos/clases indiscriminadamente al cerrar la cuenta del alumno. |
| Respuestas y materiales de práctica | Entregar, corregir y mostrar progreso educativo; prestación del servicio o instrucción del responsable educativo. | Durante la relación; 30 días de recuperación tras cierre de cuenta cuando no haya excepción. | Inventariar sesiones, respuestas, snapshots, recursos y réplicas antes de ejecutar borrado. |
| Grabaciones orales | Evaluación de una tarea oral, con autorización del tutor cuando corresponda y confirmación docente; la base legal exacta se revisará por jurisdicción. | **30 días desde la entrega**; el acceso caduca y el trabajador debe borrar el objeto físico. | Ya existe caducidad y limpieza; comprobar un audio vencido real, copias y qué evidencia mínima de evaluación se conserva sin voz. |
| Ficha pública del docente y contacto visible | Directorio opcional; publicación separada de correo y teléfono con elección granular y retirada. | Hasta retirar la ficha o el consentimiento aplicable; copias en buscadores externos fuera del control inmediato de Classio. | Registrar versión, fecha y alcance de la elección, y retirar la ficha de la respuesta pública. |
| Soporte y capturas | Resolver incidencias y derechos; contrato, interés legítimo u obligación legal según ticket. | Proponer plazo por clase de ticket después del cierre; no fijar todavía uno universal. | Los expedientes de derechos e incidentes requieren tratamiento distinto de feedback ordinario; medir imágenes, respuestas y adjuntos. |
| Pagos externos y clases | Libro operativo del docente, no facturación de suscripciones de Classio. | Plazo según obligación contractual/contable aplicable al docente; pendiente de asesoría y país. | La supresión de una cuenta no debe destruir prueba comercial ajena sin evaluar la obligación. |
| Telemetría, cuota y diagnósticos | Seguridad, prevención de abuso, control de límites y soporte; interés legítimo a documentar mediante balance. | Mantener los plazos técnicos ya implementados solo tras verificar necesidad por familia y que los cron funcionan; no imponer 90 días universalmente. | La matriz de 13 familias está pausada o en revisión manual; registrar por separado agregados, IP seudonimizada y eventos enlazables. |
| Evidencia de eliminación | Demostrar la ejecución de una solicitud sin retener el contenido eliminado. | La regulación turca exige conservar **al menos tres años** los registros de operaciones de eliminación, salvo otra obligación. | Guardar identificador, método, alcance, fecha y resultado minimizados; no texto libre ni copia del dato suprimido. |

## Criterios de implementación antes de activar una política

1. Asociar cada tabla, bucket, backup y tercero a una familia y un responsable de decisión. Los inventarios técnicos de rutas, Storage, HTTP y RPC ayudan a descubrir fronteras, pero no acreditan el dato concreto que circula.
2. Registrar disparador del plazo (por ejemplo, entrega de audio, cierre de ticket o fin de relación), excepción, bloqueo legal, método de destrucción y prueba de ejecución. No inferir un plazo a partir de un competidor.
3. Construir autorización verificable del tutor para menores antes de habilitar grabación, con versión del aviso, identidad/relación y posibilidad de revocación; el docente confirma además que puede ofrecer una alternativa sin grabación.
4. Probar con datos sintéticos supresión, disociación, recuperación y acceso entre roles. Mantener en pausa las políticas cuyo plazo o base no esté aprobado.

## Fuentes y comparación

- [RGPD, artículos 5, 6, 8, 17 y 30](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/): limita conservación a la finalidad; no fija un número universal de días y establece condiciones específicas cuando el servicio se ofrece directamente a menores.
- [EDPB, tratamiento lícito de datos](https://www.edpb.europa.eu/sme/be-compliant/process-personal-data-lawfully_en): la edad de consentimiento digital varía por país de la UE entre 13 y 16 años; el lenguaje dirigido a menores debe adaptarse.
- [KVKK, Reglamento de eliminación](https://www.kvkk.gov.tr/Icerik/5441/KISISEL-VERILERIN-SILINMESI-YOK-EDILMESI-VEYA-ANONIM-HALE-GETIRILMESI-HAKKINDA-YONETMELIK): exige registrar las operaciones de eliminación al menos tres años y define el ciclo periódico y la respuesta a solicitudes.
- [ClassDojo, conservación y eliminación](https://help.classdojo.com/hc/en-us/articles/203730319-Data-Deletion-and-Retention): ejemplo de separación entre cuenta familiar y registros educativos dirigidos por la escuela. Es una referencia de diseño, no una regla que Classio pueda copiar sin analizar sus contratos.
