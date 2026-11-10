# Formularios de Discord sin exponer los webhooks

Los formularios de TRX (Peticiones, Reportes, Sugerencias y Contacto) ya no llaman
a Discord desde el navegador. La web manda el mensaje a esta función de Supabase,
y es la función la que lo reenvía a Discord. Así las URLs de los webhooks solo
existen como **secretos en Supabase** y nadie puede verlas en el código de la web.

La función además:

- Solo acepta envíos de **usuarios con la sesión iniciada**.
- Limita los envíos: **5 por hora y 20 al día por usuario**, y **60 por hora en total**.
- Recorta los textos y desactiva las menciones (`@everyone`, `@here`, menciones a roles).
- Solo responde a la web de TRX (`https://ybanin.github.io`) y a las pruebas en local.

> No pegues nunca un webhook en el código, en un commit ni en un chat. Solo en los
> secretos de Supabase.

## Puesta en marcha (una sola vez)

### 1. Crea webhooks nuevos en Discord

En cada canal: **Editar canal → Integraciones → Webhooks → Nuevo webhook → Copiar URL**.
Los antiguos ya están borrados y no sirven.

### 2. Crea la tabla de envíos

En el panel de Supabase: **SQL Editor → New query**, pega el contenido de
`supabase/migrations/20261110120000_form_sends.sql` y pulsa **Run**.

### 3. Guarda los webhooks como secretos

En el panel de Supabase: **Edge Functions → Secrets** (o **Project Settings → Edge Functions**)
y añade estos cuatro, cada uno con la URL de su canal:

| Nombre del secreto            | Canal        |
| ----------------------------- | ------------ |
| `DISCORD_WEBHOOK_PETICIONES`  | Peticiones   |
| `DISCORD_WEBHOOK_REPORTES`    | Reportes     |
| `DISCORD_WEBHOOK_SUGERENCIAS` | Sugerencias  |
| `DISCORD_WEBHOOK_CONTACTO`    | Contacto     |

Si un canal no tiene secreto, la web avisa de que ese canal no está configurado.

### 4. Instala la función

**Opción A, desde el panel (sin instalar nada):**
**Edge Functions → Deploy a new function → Via Editor**, ponle de nombre
`discord-form`, borra el ejemplo, pega el contenido de `index.ts` y pulsa **Deploy**.
Deja activada la opción **Verify JWT** (viene así por defecto).

**Opción B, desde la terminal:**

```bash
npx supabase login
```

```bash
npx supabase functions deploy discord-form --project-ref hfduuucvknucjhrtodpt
```

### 5. Vuelve a publicar la web

Ya no queda nada secreto en el repositorio (los webhooks antiguos del historial
están borrados en Discord y no funcionan). En GitHub:

1. **Settings → General → Danger Zone → Change visibility → Public**.
2. **Settings → Pages**: en *Source* elige **Deploy from a branch**, rama `main`,
   carpeta `/ (root)`, y guarda.

Si prefieres dejar el repositorio privado, GitHub Pages necesita una cuenta de pago;
la alternativa gratis es publicar la carpeta en Netlify o Cloudflare Pages.

### 6. Prueba

Entra en TRX con tu cuenta, abre un formulario y envíalo. Debe llegar al canal.
Si algo falla, en Supabase: **Edge Functions → discord-form → Logs**.

Si estando conectado la web dice que inicies sesión y en los logs aparece
`Invalid JWT`, entra en **Edge Functions → discord-form → Details** y desactiva
**Verify JWT** (o despliega con `--no-verify-jwt`). Es seguro: la propia función
comprueba la sesión de cada envío con Supabase Auth antes de hacer nada.

## Cambiar límites o dominios

Los límites están al principio de `index.ts` (`PER_USER_HOUR`, `PER_USER_DAY`,
`ALL_USERS_HOUR`). Si publicas la web en otro dominio, añade el secreto
`ALLOWED_ORIGINS` con los dominios separados por comas, por ejemplo
`https://mi-trx.netlify.app,https://ybanin.github.io`.
