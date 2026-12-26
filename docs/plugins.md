# Plugins

Un plugin añade acciones que envían peticiones HTTP: a un servicio de internet, a una lámpara, a tu propio
servidor… Solo describe las peticiones en un archivo; **no puede ejecutar código** ni leer nada del equipo.

## Instalar uno

1. En OwlDeck, **Ajustes → Abrir la carpeta de plugins**.
2. Copia ahí la carpeta del plugin. Su nombre tiene que ser el `id` del plugin.
3. Pulsa **Volver a leer**, mira a qué equipos se conecta y apruébalo.

Si el archivo cambia, hay que aprobarlo otra vez. Hay un ejemplo en [ejemplos/plugins/ntfy](../ejemplos/plugins/ntfy),
que envía una notificación al móvil.

## Formato de `plugin.json`

| Campo | Qué es |
|---|---|
| `id` | Identificador, igual que la carpeta |
| `name`, `description` | Lo que ve el usuario |
| `hosts` | Equipos a los que se conecta. Cualquier otro se bloquea. Puede ser un ajuste: `"{{servidor}}"` |
| `settings` | Datos que se piden una vez: `key`, `label`, `default` y `secret` |
| `actions` | Acciones: `id`, `name`, `fields` (como `settings`, pero para cada botón) y `request` |

`request` tiene `method`, `url`, `headers` y `body`. El cuerpo puede ser un texto o un JSON.

En cualquiera de ellos, `{{clave}}` se sustituye por el valor de un ajuste o un campo. OwlDeck lo codifica en la
dirección y en el JSON, así que un valor no puede cambiar la forma de la petición.

```json
{
  "id": "lampara",
  "name": "Lámpara",
  "hosts": ["{{servidor}}"],
  "settings": [
    { "key": "servidor", "label": "Dirección, como 192.168.1.20:8080" },
    { "key": "clave", "label": "Clave", "secret": true }
  ],
  "actions": [
    {
      "id": "color",
      "name": "Cambiar el color",
      "fields": [{ "key": "color", "label": "Color", "default": "rojo" }],
      "request": {
        "method": "POST",
        "url": "http://{{servidor}}/color",
        "headers": { "Authorization": "Bearer {{clave}}" },
        "body": { "color": "{{color}}" }
      }
    }
  ]
}
```

- Los ajustes con `"secret": true` se guardan en el almacén de credenciales del sistema, no en la configuración.
- No se siguen redirecciones, para que las claves no acaben en otro equipo.
- Cada petición tiene 10 segundos para responder.
